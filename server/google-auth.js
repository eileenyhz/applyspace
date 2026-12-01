import { base64url, createRemoteJWKSet, errors, jwtVerify } from "jose";
import { json, readJson, reject, sameOriginWrite } from "./common.js";

const lifetime = 10 * 60 * 1000;
const expiredChallenge = () =>
  reject(401, "Google sign-in expired. Open the sign-in page again.");
const invalidCredential = () =>
  reject(401, "Google could not confirm this sign-in. Try again.");
const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);

export function googleClientId(env) {
  const value = env.GOOGLE_CLIENT_ID?.trim() || "";
  return /^\d+(?:-[\w-]+)?\.apps\.googleusercontent\.com$/.test(value)
    ? value
    : "";
}

function requireProvider(env) {
  const id = googleClientId(env);
  if (!id || !env.DB)
    reject(503, "Google sign-in is unavailable. Use your ApplySpace account.");
  return id;
}

function cookieSettings(req) {
  const { hostname, protocol } = new URL(req.url);
  const loopback =
    protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  return {
    name: loopback ? "applyspace_google_local" : "__Host-applyspace_google",
    attributes: "Path=/; HttpOnly; SameSite=Lax" + (loopback ? "" : "; Secure"),
  };
}

function setChallengeCookie(req, response, token, maxAge) {
  const { name, attributes } = cookieSettings(req);
  response.headers.append(
    "Set-Cookie",
    `${name}=${token}; ${attributes}; Max-Age=${maxAge}`,
  );
  return response;
}

export function clearGoogleChallenge(req, response) {
  return setChallengeCookie(req, response, "", 0);
}

async function nonceFor(secret) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return base64url.encode(new Uint8Array(digest));
}

export async function startGoogleChallenge(req, env) {
  sameOriginWrite(req);
  const clientId = requireProvider(env);
  const random = base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const secret = `${Date.now()}.${random}`;
  // Only the digest is shared with Google. The browser keeps the secret HttpOnly.
  const response = json({ clientId, nonce: await nonceFor(secret) });
  return setChallengeCookie(req, response, secret, lifetime / 1000);
}

function readChallenge(req) {
  const prefix = cookieSettings(req).name + "=";
  const cookies = (req.headers.get("cookie") || "")
    .split(";")
    .map((v) => v.trim());
  const secret = cookies
    .find((item) => item.startsWith(prefix))
    ?.slice(prefix.length);
  if (!secret || !/^\d{13}\.[\w-]{43}$/.test(secret)) expiredChallenge();
  const createdAt = Number(secret.slice(0, 13));
  const now = Date.now();
  if (createdAt > now || createdAt + lifetime <= now) expiredChallenge();
  return { secret, expiresAt: createdAt + lifetime };
}

export async function verifyGoogleCredential(req, env) {
  sameOriginWrite(req);
  const clientId = requireProvider(env);
  const { secret, expiresAt } = readChallenge(req);
  const { credential } = await readJson(req, 16 * 1024);
  if (typeof credential !== "string" || !credential) invalidCredential();

  let payload;
  try {
    ({ payload } = await jwtVerify(credential, googleKeys, {
      algorithms: ["RS256"],
      audience: clientId,
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      requiredClaims: ["sub", "iat", "exp", "nonce"],
    }));
  } catch (error) {
    if (
      error instanceof errors.JWKSTimeout ||
      error.code === "ERR_JOSE_GENERIC" ||
      error instanceof TypeError
    )
      reject(
        503,
        "Google sign-in is temporarily unavailable. Try again shortly.",
      );
    invalidCredential();
  }
  const nonce = await nonceFor(secret);
  if (
    payload.nonce !== nonce ||
    payload.aud !== clientId ||
    (payload.azp !== undefined && payload.azp !== clientId) ||
    !Number.isFinite(payload.iat) ||
    payload.iat > Date.now() / 1000 + 60 ||
    typeof payload.sub !== "string" ||
    !/^[\x21-\x7e]{1,255}$/.test(payload.sub)
  )
    invalidCredential();

  const now = Date.now();
  if (expiresAt <= now) expiredChallenge();
  const [, consumed] = await env.DB.batch([
    env.DB.prepare("DELETE FROM google_nonce_uses WHERE expires_at<=?").bind(
      now,
    ),
    env.DB.prepare(
      "INSERT INTO google_nonce_uses(digest,expires_at) VALUES(?,?) ON CONFLICT(digest) DO NOTHING",
    ).bind(nonce, expiresAt),
  ]);
  if (!consumed.meta.changes) expiredChallenge();
  return {
    sub: payload.sub,
    name:
      typeof payload.name === "string" ? payload.name.trim().slice(0, 120) : "",
    email:
      payload.email_verified === true && typeof payload.email === "string"
        ? payload.email.trim().slice(0, 254)
        : "",
  };
}
