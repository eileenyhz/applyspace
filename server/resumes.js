import {
  first,
  rows,
  run,
  field,
  json,
  limitedBytes,
  timestamp,
  newId,
  missing,
  reject,
  choice,
} from "./common.js";

const LIMIT = 8 * 1024 * 1024;
const COLUMNS = "id,label,content,filename,bytes,created,kind";
export async function listResumes(ctx, params) {
  const q = field(params.get("q"), "résumé search", 180).toLowerCase();
  const limit = Math.min(
    36,
    Math.max(1, Math.trunc(Number(params.get("limit")) || 12)),
  );
  const kind = choice(
    params.get("kind") || "resume",
    ["resume", "support", "all"],
    "file type",
  );
  const where =
    "owner=? AND instr(lower(label||' '||filename),?)>0 AND (?='all' OR kind=?)";
  const filters = [ctx.owner, q, kind, kind];
  const count = await first(
    ctx,
    `SELECT count(*) AS n FROM resume_versions WHERE ${where}`,
    ...filters,
  );
  const pages = Math.max(1, Math.ceil(count.n / limit));
  const page = Math.min(
    pages,
    Math.max(1, Math.trunc(Number(params.get("page")) || 1)),
  );
  const items = await rows(
    ctx,
    `SELECT ${COLUMNS} FROM resume_versions WHERE ${where} ORDER BY created DESC,id LIMIT ? OFFSET ?`,
    ...filters,
    limit,
    (page - 1) * limit,
  );
  return json({ items, total: count.n, page, pages, limit });
}
export async function oneResume(ctx, id) {
  const v = await first(
    ctx,
    `SELECT ${COLUMNS} FROM resume_versions WHERE owner=? AND id=?`,
    ctx.owner,
    id,
  );
  if (!v) missing();
  return json(v);
}
export async function readResumeForm(req) {
  const ct = req.headers.get("content-type") || "";
  if (!ct.startsWith("multipart/form-data;"))
    reject(415, "Use the résumé upload form.");
  const body = await limitedBytes(req, LIMIT + 110000);
  let form;
  try {
    form = await new Response(body, {
      headers: { "content-type": ct },
    }).formData();
  } catch {
    reject(400, "The upload could not be read.");
  }
  return form;
}
export async function readResumePdf(file) {
  if (!file || typeof file.arrayBuffer !== "function" || !file.size)
    return null;
  if (file.size > LIMIT) reject(413, "Choose a PDF of 8 MB or less.");
  const buffer = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(buffer.subarray(0, 5)) !== "%PDF-")
    reject(400, "The file must be a PDF.");
  const filename =
    String(file.name || "resume.pdf")
      .split(/[\\/]/)
      .at(-1)
      .replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, 160) || "resume.pdf";
  return { buffer, filename };
}
export async function uploadResume(ctx, req) {
  const form = await readResumeForm(req);
  const label = field(form.get("label"), "a version name", 120, true);
  const content = field(form.get("content"), "résumé text", 24000);
  const pdf = await readResumePdf(form.get("file"));
  if (!pdf && !content) reject(400, "Attach a PDF or enter the résumé text.");
  const id = newId();
  const key = pdf ? "resumes/" + newId() : "";
  const bytes = pdf?.buffer.byteLength ?? 0;
  const filename = pdf?.filename ?? "";
  if (pdf) {
    await ctx.bucket.put(key, pdf.buffer, {
      httpMetadata: { contentType: "application/pdf" },
    });
  }
  try {
    await run(
      ctx,
      `INSERT INTO resume_versions(owner,id,label,content,filename,storage_key,bytes,created) VALUES(?,?,?,?,?,?,?,?)`,
      ctx.owner,
      id,
      label,
      content,
      filename,
      key,
      bytes,
      timestamp(),
    );
  } catch (error) {
    // A timed-out D1 response can follow a successful insert. Keep referenced files.
    if (
      key &&
      !(await first(
        ctx,
        "SELECT id FROM resume_versions WHERE owner=? AND id=?",
        ctx.owner,
        id,
      ))
    )
      await ctx.bucket.delete(key);
    throw error;
  }
  return json({ id, label, content, filename, bytes }, 201);
}
export async function downloadResume(ctx, id, preview = false) {
  const v = await first(
    ctx,
    "SELECT filename,storage_key FROM resume_versions WHERE owner=? AND id=?",
    ctx.owner,
    id,
  );
  if (!v?.storage_key) missing();
  const obj = await ctx.bucket.get(v.storage_key);
  if (!obj) missing();
  return new Response(obj.body, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${preview ? "inline" : "attachment"}; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(v.filename).replace(/'/g, "%27")}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
export async function deleteResume(ctx, id) {
  const file = await first(
    ctx,
    "SELECT storage_key FROM resume_versions WHERE owner=? AND id=?",
    ctx.owner,
    id,
  );
  if (!file) missing();
  const result = await run(
    ctx,
    `DELETE FROM resume_versions WHERE owner=? AND id=? AND NOT EXISTS (
    SELECT 1 FROM applications WHERE owner=? AND (draft_resume=? OR json_extract(packet,'$.resume.id')=?))
    AND NOT EXISTS (SELECT 1 FROM application_files WHERE owner=? AND resume_id=?)`,
    ctx.owner,
    id,
    ctx.owner,
    id,
    id,
    ctx.owner,
    id,
  );
  if (!result.meta.changes)
    reject(409, "This version is referenced by an application.");
  if (file.storage_key) await ctx.bucket.delete(file.storage_key);
  return json({ deleted: true });
}
