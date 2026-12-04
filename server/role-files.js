import {
  conflict,
  choice,
  field,
  first,
  getApp,
  json,
  newId,
  positiveRevision,
  reject,
  rows,
  run,
  statement,
  timestamp,
} from "./common.js";
import { readResumeForm, readDocumentFile } from "./resumes.js";

const linkedVersions = `SELECT r.id,r.label,r.filename,r.bytes,r.created,r.kind,CASE WHEN r.storage_key LIKE 'docx/%' THEN 'docx' ELSE 'pdf' END AS format
  FROM application_files f JOIN resume_versions r
    ON r.owner=f.owner AND r.id=f.resume_id
  WHERE f.owner=? AND f.application_id=?`;

export function listRoleFiles(ctx, appId) {
  return rows(
    ctx,
    linkedVersions + " ORDER BY r.created DESC,r.id",
    ctx.owner,
    appId,
  );
}

async function acceptExisting(ctx, appId, file, revision, kind) {
  if (file.kind !== kind)
    reject(
      409,
      "This file is already attached with a different type. Open the existing attachment to change its type.",
    );
  if (revision !== null) {
    if (file.kind !== "resume")
      reject(409, "Change this document to a résumé before selecting it.");
    await run(
      ctx,
      `UPDATE applications SET draft_resume=?,updated=?,revision=revision+1
      WHERE owner=? AND id=? AND packet IS NULL AND revision=? AND draft_resume IS NOT ?
      AND EXISTS (SELECT 1 FROM resume_versions WHERE owner=applications.owner AND id=? AND kind='resume')
      AND EXISTS (SELECT 1 FROM application_files WHERE owner=? AND application_id=? AND resume_id=?)`,
      file.id,
      timestamp(),
      ctx.owner,
      appId,
      revision,
      file.id,
      file.id,
      ctx.owner,
      appId,
      file.id,
    );
    const app = await getApp(ctx, appId);
    if (app.draft_resume !== file.id || app.packet) conflict();
  }
  return json(file);
}

export async function attachRoleFile(ctx, appId, req) {
  const app = await getApp(ctx, appId);
  const form = await readResumeForm(req);
  const select = form.get("selectDraft") === "1";
  const kind = choice(
    form.get("kind") || "resume",
    ["resume", "support"],
    "file type",
  );
  if (select && kind !== "resume")
    reject(400, "Choose a résumé to use in the draft.");
  const revision = select
    ? positiveRevision(Number(form.get("revision")))
    : null;
  const pdf = await readDocumentFile(form.get("file"));
  if (!pdf) reject(400, "Choose a PDF or DOCX file.");
  const label =
    field(form.get("label"), "a version name", 120) ||
    pdf.filename
      .replace(/\.(pdf|docx)$/i, "")
      .trim()
      .slice(0, 120) ||
    "Résumé";
  const hash = await crypto.subtle.digest("SHA-256", pdf.buffer);
  const digest = Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const findFile = () =>
    first(ctx, linkedVersions + " AND f.digest=?", ctx.owner, appId, digest);
  const existing = await findFile();
  if (existing) return acceptExisting(ctx, appId, existing, revision, kind);
  if (select && (app.packet || app.revision !== revision)) conflict();

  const id = newId();
  const key = (pdf.format === "docx" ? "docx/" : "resumes/") + id;
  const created = timestamp();
  const bytes = pdf.buffer.byteLength;
  try {
    await ctx.bucket.put(key, pdf.buffer, {
      httpMetadata: { contentType: pdf.mime },
    });
    // The version, its role link and optional draft selection commit in one batch.
    const result = await ctx.db.batch([
      statement(
        ctx,
        `INSERT INTO resume_versions(owner,id,label,content,filename,storage_key,bytes,created,kind)
        SELECT ?,?,?,'',?,?,?,?,? FROM applications
        WHERE owner=? AND id=? AND (?=0 OR (packet IS NULL AND revision=?))
        AND NOT EXISTS (SELECT 1 FROM application_files WHERE owner=? AND application_id=? AND digest=?)`,
        ctx.owner,
        id,
        label,
        pdf.filename,
        key,
        bytes,
        created,
        kind,
        ctx.owner,
        appId,
        Number(select),
        revision,
        ctx.owner,
        appId,
        digest,
      ),
      statement(
        ctx,
        `INSERT INTO application_files(owner,application_id,resume_id,digest)
        SELECT owner,?,id,? FROM resume_versions WHERE owner=? AND id=?`,
        appId,
        digest,
        ctx.owner,
        id,
      ),
      statement(
        ctx,
        `UPDATE applications SET updated=?,revision=revision+1,
        draft_resume=CASE WHEN ?=1 THEN ? ELSE draft_resume END
        WHERE owner=? AND id=? AND EXISTS (SELECT 1 FROM application_files
          WHERE owner=? AND application_id=? AND resume_id=?)`,
        created,
        Number(select),
        id,
        ctx.owner,
        appId,
        ctx.owner,
        appId,
        id,
      ),
    ]);
    if (result[0].meta.changes)
      return json(
        { id, label, filename: pdf.filename, bytes, created, kind, format:pdf.format },
        201,
      );
  } catch (error) {
    // On ambiguous writes, never discard bytes that a committed version still needs.
    const committed = await first(
      ctx,
      "SELECT id FROM resume_versions WHERE owner=? AND id=?",
      ctx.owner,
      id,
    );
    if (!committed) await ctx.bucket.delete(key);
    throw error;
  }
  await ctx.bucket.delete(key);
  const winner = await findFile();
  if (winner) return acceptExisting(ctx, appId, winner, revision, kind);
  await getApp(ctx, appId);
  conflict();
}

export async function removeRoleFile(ctx, appId, resumeId) {
  await getApp(ctx, appId);
  await ctx.db.batch([
    statement(
      ctx,
      `UPDATE applications SET updated=?,revision=revision+1
      WHERE owner=? AND id=? AND EXISTS (SELECT 1 FROM application_files
        WHERE owner=? AND application_id=? AND resume_id=?)`,
      timestamp(),
      ctx.owner,
      appId,
      ctx.owner,
      appId,
      resumeId,
    ),
    statement(
      ctx,
      "DELETE FROM application_files WHERE owner=? AND application_id=? AND resume_id=?",
      ctx.owner,
      appId,
      resumeId,
    ),
  ]);
  return json({ unlinked: true });
}
