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

import { readDocx, docxMime } from "../shared/docx.js";

const LIMIT = 8 * 1024 * 1024;
const COLUMNS = "id,label,content,filename,bytes,created,kind,CASE WHEN storage_key LIKE 'docx/%' THEN 'docx' ELSE 'pdf' END AS format";

async function addApplicationUsage(ctx, versions, previewLimit = null) {
  if (!versions.length) return;
  const byId = new Map(versions.map((version) => [version.id, version]));
  for (const version of versions) version.usage = { total: 0, applications: [] };
  // A single application can attach, select and confirm the same version.
  const references = await rows(ctx, `WITH requested(id) AS (SELECT value FROM json_each(?)),
    links(version_id, application_id, draft, submitted, attachment) AS (
      SELECT draft_resume, id, 1, 0, 0 FROM applications
        WHERE owner=? AND draft_resume IN (SELECT id FROM requested)
      UNION ALL
      SELECT json_extract(packet,'$.resume.id'), id, 0, 1, 0 FROM applications
        WHERE owner=? AND json_extract(packet,'$.resume.id') IN (SELECT id FROM requested)
      UNION ALL
      SELECT resume_id, application_id, 0, 0, 1 FROM application_files
        WHERE owner=? AND resume_id IN (SELECT id FROM requested)
    ), grouped AS (
      SELECT version_id, application_id, max(draft) AS draft, max(submitted) AS submitted,
        max(attachment) AS attachment FROM links GROUP BY version_id, application_id
    ), ranked AS (
      SELECT g.*, a.company, a.role, a.code, count(*) OVER (PARTITION BY version_id) AS total,
        row_number() OVER (PARTITION BY version_id ORDER BY a.updated DESC, a.id) AS position
      FROM grouped g JOIN applications a ON a.owner=? AND a.id=g.application_id
    )
    SELECT * FROM ranked WHERE ? IS NULL OR position<=? ORDER BY version_id, position`,
    JSON.stringify([...byId.keys()]), ctx.owner, ctx.owner, ctx.owner, ctx.owner, previewLimit, previewLimit);
  for (const row of references) {
    const usage = byId.get(row.version_id).usage;
    usage.total = row.total;
    usage.applications.push({
      id: row.application_id, company: row.company, role: row.role, code: row.code,
      draft: Boolean(row.draft), submitted: Boolean(row.submitted), attachment: Boolean(row.attachment),
    });
  }
}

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
  await addApplicationUsage(ctx, items, 3);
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
  await addApplicationUsage(ctx, [v]);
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
export async function readDocumentFile(file) {
  if (!file || typeof file.arrayBuffer !== "function" || !file.size)
    return null;
  if (file.size > LIMIT) reject(413, "Choose a PDF or DOCX of 8 MB or less.");
  const buffer = new Uint8Array(await file.arrayBuffer());

  const filename =
    String(file.name || "resume.pdf")
      .split(/[\\/]/)
      .at(-1)
      .replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, 160) || "resume.pdf";
  if (new TextDecoder().decode(buffer.subarray(0, 5)) === "%PDF-")
    return {buffer, filename, format:"pdf", mime:"application/pdf"};
  if (/\.docx$/i.test(filename)) {
    try { await readDocx(buffer); } catch { reject(400,"Choose a readable, unencrypted DOCX document."); }
    return {buffer, filename, format:"docx", mime:docxMime};
  }
  reject(400, "The file must be a PDF or DOCX.");
}
export async function uploadResume(ctx, req) {
  const form = await readResumeForm(req);
  const label = field(form.get("label"), "a version name", 120, true);
  const content = field(form.get("content"), "résumé text", 24000);
  const pdf = await readDocumentFile(form.get("file"));
  if (!pdf && !content) reject(400, "Attach a PDF or DOCX, or enter the résumé text.");
  const id = newId();
  const key = pdf ? (pdf.format === "docx" ? "docx/" : "resumes/") + newId() : "";
  const bytes = pdf?.buffer.byteLength ?? 0;
  const filename = pdf?.filename ?? "";
  if (pdf) {
    await ctx.bucket.put(key, pdf.buffer, {
      httpMetadata: { contentType: pdf.mime },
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
  const word = v.storage_key.startsWith("docx/");
  return new Response(obj.body, {
    headers: {
      "content-type": word ? docxMime : "application/pdf",
      "content-disposition": `${preview && !word ? "inline" : "attachment"}; filename="document.${word ? "docx" : "pdf"}"; filename*=UTF-8''${encodeURIComponent(v.filename).replace(/'/g, "%27")}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
export async function renameDocument(ctx, id, data) {
  const label = field(data.label, "a version name", 120, true);
  const saved = await run(ctx, "UPDATE resume_versions SET label=? WHERE owner=? AND id=? AND label=?",
    label,ctx.owner,id,field(data.previousLabel,"the previous name",120,true));
  if (!saved.meta.changes) {
    const current = await first(ctx, "SELECT label FROM resume_versions WHERE owner=? AND id=?",ctx.owner,id);
    if (!current) missing();
    if (current.label !== label) reject(409,"This version was renamed elsewhere. Reopen it to see the new name.");
  }
  return json({id,label});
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
