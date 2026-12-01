import { first, json, reject, sameOriginWrite } from "./common.js";

const DAY = 24 * 60 * 60 * 1000;
const ACTIVE_LIMIT = 160;
const STARTS_PER_HOUR = 80;
const RATE_OWNER = "@applyspace/guest-starts";
const guestOwner = /^guest:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
const ctxFor = (env) => ({ db: env.DB, bucket: env.BUCKET });
const hex = (bytes) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

function cookieSettings(req, local = false) {
  const url = new URL(req.url);
  const loopback =
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const insecure = local && loopback;
  return {
    name: insecure ? "applyspace_guest_local" : "__Host-applyspace_guest",
    attributes: "Path=/; HttpOnly; SameSite=Lax" + (insecure ? "" : "; Secure"),
  };
}

async function tokenHash(req) {
  const { name } = cookieSettings(req, true);
  const value = (req.headers.get("cookie") || "")
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(name + "="))
    ?.slice(name.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? hash(value) : null;
}

async function hash(token) {
  return hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
    ),
  );
}

function sessionResponse(req, auth, token, expiresAt) {
  const response = json(token ? { guest: true, expiresAt } : { guest: false });
  const { name, attributes } = cookieSettings(req, auth?.local);
  const maxAge = token
    ? Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
    : 0;
  response.headers.append(
    "Set-Cookie",
    name + "=" + token + "; " + attributes + "; Max-Age=" + maxAge,
  );
  return response;
}

async function removeExpired(env, owner) {
  if (!guestOwner.test(owner)) return;
  const db = env.DB;
  const revoked = await db
    .prepare(
      "UPDATE guest_sessions SET expires_at=0 WHERE owner=? AND expires_at<=?",
    )
    .bind(owner, Date.now())
    .run();
  if (!revoked.meta.changes) return;
  // The migration rejects inserts by revoked guests, including a PDF upload
  // that started before the expiry was written. Keep the rows until all private
  // blobs have been deleted, so the next cleanup can retry an interrupted purge.
  const { results: files } = await db
    .prepare(
      "SELECT storage_key FROM resume_versions WHERE owner=? AND storage_key<>''",
    )
    .bind(owner)
    .all();
  await Promise.all(files.map((file) => env.BUCKET.delete(file.storage_key)));
  await db.batch([
    db.prepare("DELETE FROM invitations WHERE owner=?").bind(owner),
    db.prepare("DELETE FROM applications WHERE owner=?").bind(owner),
    db.prepare("DELETE FROM resume_versions WHERE owner=?").bind(owner),
    db.prepare("DELETE FROM generation_usage WHERE owner=?").bind(owner),
    db
      .prepare("DELETE FROM guest_sessions WHERE owner=? AND expires_at<=?")
      .bind(owner, Date.now()),
  ]);
}

export async function cleanupExpiredGuests(env) {
  const { results } = await env.DB.prepare(
    "SELECT owner FROM guest_sessions WHERE expires_at<=? ORDER BY expires_at LIMIT 2",
  )
    .bind(Date.now())
    .all();
  for (const item of results) {
    try {
      await removeExpired(env, item.owner);
    } catch {
      console.warn("ApplySpace guest cleanup will retry.");
    }
  }
}

export async function guestIdentity(req, env) {
  const digest = await tokenHash(req);
  if (!digest || !env.DB) return null;
  const session = await first(
    ctxFor(env),
    "SELECT owner,expires_at FROM guest_sessions WHERE token_hash=?",
    digest,
  );
  if (!session || !guestOwner.test(session.owner)) return null;
  if (session.expires_at <= Date.now()) {
    // Access expires independently of physical cleanup.
    return null;
  }
  return {
    id: session.owner,
    name: "Guest",
    email: "",
    guest: true,
    expiresAt: session.expires_at,
  };
}

export async function startGuest(req, env, auth, realActor) {
  sameOriginWrite(req);
  if (realActor?.id)
    reject(409, "You are already signed in to your personal workspace.");
  if (!env.DB || !env.BUCKET)
    reject(503, "Workspace storage is temporarily unavailable.");
  const current = await guestIdentity(req, env);
  if (current) return json({ guest: true, expiresAt: current.expiresAt });

  await cleanupExpiredGuests(env);
  const now = Date.now();
  const hour = new Date(now).toISOString().slice(0, 13);
  const limited = await env.DB.batch([
    env.DB.prepare("DELETE FROM generation_usage WHERE owner=? AND day<?").bind(
      RATE_OWNER,
      hour,
    ),
    env.DB.prepare(
      "INSERT INTO generation_usage(owner,day,amount) VALUES(?,?,1) " +
        "ON CONFLICT(owner,day) DO UPDATE SET amount=amount+1 WHERE amount<?",
    ).bind(RATE_OWNER, hour, STARTS_PER_HOUR),
  ]);
  if (!limited[1].meta.changes)
    reject(
      429,
      "Guest sign-in is busy. Try again later or sign in to your account.",
    );
  const expiresAt = now + 7 * DAY;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await hash(token);
  const inserted = await env.DB.prepare(
    "INSERT INTO guest_sessions(token_hash,owner,created_at,expires_at) " +
      "SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM guest_sessions)<?",
  )
    .bind(digest, "guest:" + crypto.randomUUID(), now, expiresAt, ACTIVE_LIMIT)
    .run();
  if (!inserted.meta.changes)
    reject(
      429,
      "Guest workspaces are full. Try again later or sign in to your account.",
    );
  return sessionResponse(req, auth, token, expiresAt);
}

export async function endGuest(req, env, auth) {
  sameOriginWrite(req);
  const digest = await tokenHash(req);
  if (digest) {
    const session = await first(
      ctxFor(env),
      "SELECT owner FROM guest_sessions WHERE token_hash=?",
      digest,
    );
    if (session && guestOwner.test(session.owner)) {
      await env.DB.prepare(
        "UPDATE guest_sessions SET expires_at=0 WHERE token_hash=?",
      )
        .bind(digest)
        .run();
      await removeExpired(env, session.owner);
    }
  }
  return sessionResponse(req, auth, "", 0);
}

export async function guardGuestWrite(ctx, resource, op, method) {
  if (
    !guestOwner.test(ctx.owner) ||
    method === "GET" ||
    method === "HEAD" ||
    method === "DELETE"
  )
    return;
  if (op === "generate")
    reject(403, "Sign in to your account to use AI drafting.");
  const file =
    method === "POST" && ((resource === "resumes" && !op) || op === "files");
  const limit = file ? 8 : 400;
  const result = await ctx.db
    .prepare(
      "INSERT INTO generation_usage(owner,day,amount) SELECT ?,?,1 " +
        "WHERE EXISTS (SELECT 1 FROM guest_sessions WHERE owner=? AND expires_at>?) " +
        "ON CONFLICT(owner,day) DO UPDATE SET amount=amount+1 WHERE amount<?",
    )
    .bind(
      ctx.owner,
      file ? "guest-file-writes" : "guest-writes",
      ctx.owner,
      Date.now(),
      limit,
    )
    .run();
  if (!result.meta.changes)
    reject(
      429,
      file
        ? "This guest workspace has reached its eight-upload allowance."
        : "The guest session has expired or reached its activity limit.",
    );
}
