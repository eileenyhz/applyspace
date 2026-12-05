import { getDocumentProxy } from "unpdf";
import { choice, field, first, json, missing, reject, run } from "./common.js";

import { readDocx } from "../shared/docx.js";

const MAX_TEXT = 24000;
const MAX_PAGES = 30;

export async function supplementalTranscript(ctx, packet) {
  if (!packet?.resume?.id || packet.resume.content) return "";
  const version = await first(
    ctx,
    "SELECT content FROM resume_versions WHERE owner=? AND id=? AND filename<>''",
    ctx.owner,
    packet.resume.id,
  );
  return version?.content || "";
}

export async function confirmTranscript(ctx, id, data) {
  if (data.confirmed !== true)
    reject(400, "Check the text against the original file before confirming it.");
  const content = field(data.content, "the verified document text", MAX_TEXT, true);
  const result = await run(
    ctx,
    "UPDATE resume_versions SET content=? WHERE owner=? AND id=? AND content='' AND filename<>'' AND kind='resume'",
    content,
    ctx.owner,
    id,
  );
  if (!result.meta.changes) {
    const row = await first(
      ctx,
      "SELECT content,kind,filename FROM resume_versions WHERE owner=? AND id=?",
      ctx.owner,
      id,
    );
    if (!row) missing();
    if (row.kind !== "resume" || !row.filename)
      reject(400, "Choose a résumé document.");
    if (row.content !== content)
      reject(
        409,
        "This version already has verified text. Save a new version for different wording.",
      );
  }
  return json({ content });
}

export async function changeDocumentKind(ctx, id, data) {
  const kind = choice(data.kind, ["resume", "support"], "file type");
  const result = await run(
    ctx,
    `UPDATE resume_versions SET kind=? WHERE owner=? AND id=? AND filename<>'' AND
    (?='resume' OR NOT EXISTS(SELECT 1 FROM applications a WHERE a.owner=resume_versions.owner
     AND (a.draft_resume=resume_versions.id OR json_extract(a.packet,'$.resume.id')=resume_versions.id)))`,
    kind,
    ctx.owner,
    id,
    kind,
  );
  if (!result.meta.changes) {
    const row = await first(
      ctx,
      "SELECT id,filename FROM resume_versions WHERE owner=? AND id=?",
      ctx.owner,
      id,
    );
    if (!row) missing();
    if (!row.filename) reject(400, "Only uploaded files have a document type.");
    reject(
      409,
      "This résumé is selected in a draft or locked submission. Keep it as a résumé.",
    );
  }
  return json({ kind });
}

// Text only. No page rendering, embedded scripts, external fonts or model calls.
export async function extractDocumentText(ctx, id, { wordPreview = false } = {}) {
  const row = await first(
    ctx,
    "SELECT storage_key,kind FROM resume_versions WHERE owner=? AND id=? AND filename<>''",
    ctx.owner,
    id,
  );
  if (!row?.storage_key) missing();
  const word = row.storage_key.startsWith("docx/");
  if (wordPreview ? !word : row.kind !== "resume") missing();
  const object = await ctx.bucket.get(row.storage_key);
  if (!object) missing();
  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  if (word) {
    try {
      const text = await readDocx(bytes);
      return json({content:text.slice(0,MAX_TEXT),truncated:text.length>MAX_TEXT});
    } catch { reject(422,"Could not read this Word document. Paste text from your original file."); }
  }
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes, {
      isEvalSupported: false,
      disableFontFace: true,
      maxImageSize: 0,
      useSystemFonts: false,
      verbosity: 0,
    });
    let text = "",
      truncated = pdf.numPages > MAX_PAGES;
    for (
      let number = 1;
      number <= Math.min(pdf.numPages, MAX_PAGES);
      number++
    ) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const pageText = items
        .filter((item) => typeof item.str === "string")
        .map((item) => item.str + (item.hasEOL ? "\n" : " "))
        .join("")
        .trim();
      text += (text && pageText ? "\n\n" : "") + pageText;
      if (text.length > MAX_TEXT) {
        text = text.slice(0, MAX_TEXT);
        truncated = true;
        break;
      }
    }
    return json({ content: text, truncated });
  } catch {
    reject(
      422,
      "Text could not be read from this PDF. You can paste the wording from your original file.",
    );
  } finally {
    if (pdf) await pdf.destroy();
  }
}
