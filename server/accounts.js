import { scrypt } from "@noble/hashes/scrypt.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { field, json, readJson, reject, sameOriginWrite } from "./common.js";

const SESSION_SECONDS = 30 * 24 * 60 * 60;
const ATTEMPT_WINDOW = 15 * 60 * 1000;
const utf8 = new TextEncoder();
const passwordPrefix = "scrypt-v1";
const passwordCost = { N: 32768, r: 8, p: 3, dkLen: 32 };
const dummySalt = new Uint8Array(16);
const emptyHash = new Uint8Array(32);
const randomHex = (length) =>
  bytesToHex(crypto.getRandomValues(new Uint8Array(length)));
const digest = async (value) =>
  bytesToHex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(value))),
  );

function cookieSettings(req, auth) {
  const { protocol, hostname } = new URL(req.url);
  const loopback =
    auth?.local === true &&
    protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  return {
    name: loopback ? "applyspace_account_local" : "__Host-applyspace_account",
    attributes: "Path=/; HttpOnly; SameSite=Lax" + (loopback ? "" : "; Secure"),
  };
}

async function sessionHash(req, auth) {
  const prefix = cookieSettings(req, auth).name + "=";
  const cookie = (req.headers.get("Cookie") || "")
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(prefix));
  const token = cookie?.slice(prefix.length);
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : null;
}

function sessionResponse(req, auth, token) {
  const { name, attributes } = cookieSettings(req, auth);
  const response = json({ signedIn: !!token });
  const age = token ? SESSION_SECONDS : 0;
  response.headers.set(
    "Set-Cookie",
    `${name}=${token}; ${attributes}; Max-Age=${age}`,
  );
  return response;
}

export async function accountIdentity(req, env, auth) {
  const hash = await sessionHash(req, auth);
  if (!hash || !env.DB) return null;
  return env.DB.prepare(
    "SELECT a.owner AS id,a.name,a.email,CASE WHEN a.google_sub IS NULL THEN 'password' ELSE 'google' END AS provider " +
      "FROM account_sessions s JOIN product_accounts a ON a.owner=s.owner WHERE s.token_hash=? AND s.expires_at>?",
  )
    .bind(hash, Date.now())
    .first();
}

function accountWrite(req, env) {
  sameOriginWrite(req);
  if (!env.DB) reject(503, "Accounts are temporarily unavailable.");
}

function usernameValue(value) {
  const username = field(value, "a username", 40, true);
  if (!/^[a-z0-9._-]{3,40}$/i.test(username))
    reject(
      400,
      "Use 3–40 letters, numbers, dots, hyphens or underscores for your username.",
    );
  return username;
}

function passwordValue(value, register) {
  if (typeof value !== "string" || value.length > 256)
    reject(400, "Use a password of 15–128 characters.");
  const length = Array.from(value).length;
  if (length > 128 || length < (register ? 15 : 1))
    reject(
      400,
      register
        ? "Use a password of 15–128 characters."
        : "Enter your password.",
    );
  return value;
}

function passwordHash(password) {
  const salt = randomHex(16);
  const hash = scrypt(utf8.encode(password), hexToBytes(salt), passwordCost);
  return [passwordPrefix, salt, bytesToHex(hash)].join("$");
}

function matchesPassword(password, stored) {
  const parts = (stored || "").split("$");
  const valid =
    parts.length === 3 &&
    parts[0] === passwordPrefix &&
    /^[a-f0-9]{32}$/.test(parts[1]) &&
    /^[a-f0-9]{64}$/.test(parts[2]);
  const salt = valid ? hexToBytes(parts[1]) : dummySalt;
  const expected = valid ? hexToBytes(parts[2]) : emptyHash;
  // Unknown usernames incur the same KDF and fixed-length comparison.
  const actual = scrypt(utf8.encode(password), salt, passwordCost);
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
  return valid && difference === 0;
}

async function takeAttempt(db, key, limit, now) {
  const result = await db
    .prepare(
      "INSERT INTO account_attempts(bucket_key,expires_at,attempts) VALUES(?,?,1) " +
        "ON CONFLICT(bucket_key) DO UPDATE SET attempts=attempts+1 WHERE attempts<?",
    )
    .bind(key, now + ATTEMPT_WINDOW, limit)
    .run();
  if (!result.meta.changes)
    reject(429, "Too many attempts. Try again in 15 minutes.");
}

async function rateLimit(req, db, operation, username, auth) {
  const now = Date.now();
  await db
    .prepare("DELETE FROM account_attempts WHERE expires_at<=?")
    .bind(now)
    .run();
  // Only the edge's client address is trusted. Other deployments share a fallback bucket.
  const address = auth?.local ? "" : req.headers.get("cf-connecting-ip");
  const ipKey =
    operation + ":ip:" + (address ? await digest(address) : "shared");
  const register = operation === "register";
  const limit = address ? (register ? 8 : 60) : register ? 40 : 240;
  await takeAttempt(db, ipKey, limit, now);
  if (username) {
    const key = operation + ":user:" + (await digest(username));
    await takeAttempt(db, key, 12, now);
    return key;
  }
}

async function issueSession(req, env, auth, setup, column, value) {
  const token = randomHex(32),
    hash = await digest(token);
  const oldHash = await sessionHash(req, auth);
  const now = Date.now(),
    db = env.DB;
  // The lookup column is selected by the caller from these two internal identifiers.
  const selectOwner = column === "google_sub" ? "google_sub=?" : "owner=?";
  const insert = db
    .prepare(
      "INSERT INTO account_sessions(token_hash,owner,expires_at) SELECT ?,owner,? FROM product_accounts WHERE " +
        selectOwner,
    )
    .bind(hash, now + SESSION_SECONDS * 1000, value);
  const statements = [
    ...setup,
    insert,
    db.prepare("DELETE FROM account_sessions WHERE expires_at<=?").bind(now),
  ];
  if (oldHash) {
    statements.push(
      db
        .prepare(
          "DELETE FROM account_sessions WHERE token_hash=? AND EXISTS (SELECT 1 FROM account_sessions WHERE token_hash=?)",
        )
        .bind(oldHash, hash),
    );
  }
  const result = await db.batch(statements);
  if (!result[setup.length].meta.changes)
    reject(409, "That username is taken. Try another or sign in.");
  return sessionResponse(req, auth, token);
}

export async function registerAccount(req, env, auth) {
  accountWrite(req, env);
  const body = await readJson(req, 4096);
  const displayUsername = usernameValue(body.username);
  const username = displayUsername.toLowerCase();
  const name = field(body.displayName, "display name", 80) || displayUsername;
  const password = passwordValue(body.password, true);
  await rateLimit(req, env.DB, "register", null, auth);
  const owner = "account:" + crypto.randomUUID();
  const insert = env.DB.prepare(
    "INSERT INTO product_accounts(owner,username,password_hash,name,created_at) VALUES(?,?,?,?,?) " +
      "ON CONFLICT(username) DO NOTHING",
  ).bind(owner, username, passwordHash(password), name, Date.now());
  return issueSession(req, env, auth, [insert], "owner", owner);
}

export async function loginAccount(req, env, auth) {
  accountWrite(req, env);
  const body = await readJson(req, 4096);
  const username = usernameValue(body.username).toLowerCase();
  const password = passwordValue(body.password, false);
  const attemptKey = await rateLimit(req, env.DB, "login", username, auth);
  const row = await env.DB.prepare(
    "SELECT owner,password_hash FROM product_accounts WHERE username=?",
  )
    .bind(username)
    .first();
  if (!matchesPassword(password, row?.password_hash))
    reject(401, "Incorrect username or password.");
  const resetAttempts = env.DB.prepare(
    "DELETE FROM account_attempts WHERE bucket_key=?",
  ).bind(attemptKey);
  return issueSession(req, env, auth, [resetAttempts], "owner", row.owner);
}

// Only the Google verifier calls this with validated ID-token claims.
export async function signInGoogleAccount(
  req,
  env,
  auth,
  { sub, name, email },
) {
  accountWrite(req, env);
  const subject = field(sub, "Google account", 255, true);
  const address = field(email, "email", 320);
  const displayName = (name || address || "Google account").trim().slice(0, 80);
  const upsert = env.DB.prepare(
    "INSERT INTO product_accounts(owner,google_sub,name,email,created_at) VALUES(?,?,?,?,?) " +
      "ON CONFLICT(google_sub) DO UPDATE SET name=excluded.name,email=excluded.email",
  ).bind(
    "account:" + crypto.randomUUID(),
    subject,
    displayName,
    address,
    Date.now(),
  );
  return issueSession(req, env, auth, [upsert], "google_sub", subject);
}

export async function logoutAccount(req, env, auth) {
  accountWrite(req, env);
  const hash = await sessionHash(req, auth);
  if (hash)
    await env.DB.prepare("DELETE FROM account_sessions WHERE token_hash=?")
      .bind(hash)
      .run();
  return sessionResponse(req, auth, "");
}
