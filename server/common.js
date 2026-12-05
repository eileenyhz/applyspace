export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function reject(status, message) {
  throw new ApiError(status, message);
}
export function field(value, name, max, required = false) {
  if (value == null) value = "";
  if (typeof value !== "string" || value.length > max)
    reject(400, `Check ${name} (up to ${max} characters).`);
  if (required && !value.trim()) reject(400, `Enter ${name}.`);
  return value.trim();
}
export function choice(value, options, name) {
  if (!options.includes(value)) reject(400, `Choose a valid ${name}.`);
  return value;
}
export function positiveRevision(value) {
  if (!Number.isInteger(value) || value < 1)
    reject(400, "A revision is required. Reload the record.");
  return value;
}
export const timestamp = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();
export const missing = () =>
  reject(404, "This record could not be found in this workspace.");
export const conflict = () =>
  reject(409, "This record has changed. Reload it before saving again.");
export const requireChange = (result) => {
  if (!result.meta.changes) conflict();
};
export const statement = (ctx, sql, ...values) =>
  ctx.db.prepare(sql).bind(...values);
export const rows = async (ctx, sql, ...values) =>
  (await statement(ctx, sql, ...values).all()).results;
export const first = (ctx, sql, ...values) =>
  statement(ctx, sql, ...values).first();
export const run = (ctx, sql, ...values) =>
  statement(ctx, sql, ...values).run();
export function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
    },
  });
}
export async function limitedBytes(req, limit) {
  if (Number(req.headers.get("content-length")) > limit)
    reject(413, "File or request is too large.");
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      reject(413, "File or request is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
export async function readJson(req, limit = 120000) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    reject(415, "Use a JSON request.");
  const bytes = await limitedBytes(req, limit);
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    reject(400, "Invalid JSON.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    reject(400, "An object is required.");
  return data;
}
export function publicIdentity(request) {
  const id = request.headers.get("oai-authenticated-user-id");
  if (!id) return null;
  const email = request.headers.get("oai-authenticated-user-email") || "";
  let name = request.headers.get("oai-authenticated-user-full-name") || "";
  if (
    request.headers.get("oai-authenticated-user-full-name-encoding") ===
    "percent-encoded-utf-8"
  ) {
    try {
      name = decodeURIComponent(name);
    } catch {
      name = "";
    }
  }
  return { id, name: name || email.split("@")[0] || "My account", email };
}
export function sameOriginWrite(req) {
  const origin = req.headers.get("origin");
  if (
    (origin && origin !== new URL(req.url).origin) ||
    req.headers.get("sec-fetch-site") === "cross-site" ||
    req.headers.get("x-applyspace-request") !== "1"
  )
    reject(403, "Open this workspace directly and try again.");
}
export function plainPacket(row) {
  if (!row) missing();
  const { owner, ...item } = row;
  return { ...item, packet: item.packet ? JSON.parse(item.packet) : null };
}
export async function getApp(ctx, id) {
  return plainPacket(
    await first(
      ctx,
      "SELECT * FROM applications WHERE owner=? AND id=?",
      ctx.owner,
      id,
    ),
  );
}
export function requirePacket(app) {
  if (!app.packet) reject(409, "Confirm the résumé you sent for this application first.");
  return app.packet;
}
