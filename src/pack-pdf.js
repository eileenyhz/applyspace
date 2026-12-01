import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString, StandardFonts, rgb } from "pdf-lib";
import { createUnicodeWriter } from "./pack-unicode.js";

const width = 612, height = 792, margin = 48;
const textWidth = width - 2 * margin;
const ink = rgb(0.09, 0.17, 0.22);
const secondary = rgb(0.25, 0.35, 0.41);
const blue = rgb(0.0, 0.35, 0.48);
const border = rgb(0.77, 0.84, 0.87);
const graphemes = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

// Keep long listing URLs and uninterrupted CJK text inside the page margins.
function* wrapLine(line, measure) {
  let current = "";
  for (const word of line.match(/\s+|\S+/gu) || []) {
    if (current && measure(current + word) > textWidth) {
      yield current.trimEnd();
      current = "";
      if (!word.trim()) continue;
    }
    if (measure(word) <= textWidth) {
      current += word;
      continue;
    }
    for (const segment of graphemes ? graphemes.segment(word) : word) {
      const char = segment.segment ?? segment;
      if (current && measure(current + char) > textWidth) {
        yield current;
        current = "";
      }
      current += char;
    }
  }
  if (current.trimEnd()) yield current.trimEnd();
}

function sourceLink(text) {
  const match = text.trim().match(/^(?:[^:\s][^:]{0,55}:\s+)?(https?:\/\/\S+)$/iu);
  try {
    return match && new URL(match[1]).href;
  } catch {
    return null;
  }
}

function addLink(doc, page, href, x, y, length, size) {
  const annotation = doc.context.obj({
    Type: "Annot", Subtype: "Link", Rect: [x, y - 2, x + length, y + size],
    Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(href) },
  });
  page.node.addAnnot(doc.context.register(annotation));
}

async function resumeDocument(bytes) {
  try {
    const original = await PDFDocument.load(bytes, { updateMetadata: false });
    if (!original.getPageCount()) throw new Error("Empty PDF");
    const form = original.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
    if (original.catalog.has(PDFName.of("Perms")) || form?.has(PDFName.of("XFA")) ||
        form?.lookupMaybe(PDFName.of("Fields"), PDFArray)?.size())
      throw new Error("Interactive or signed PDF");
    for (const page of original.getPages()) {
      page.node.delete(PDFName.of("AA"));
      const annotations = page.node.Annots();
      // Preserve the appearance of ordinary text links without copying their
      // actions. Visible stamps/redaction overlays require the original viewer.
      for (let i = 0; annotations && i < annotations.size(); i++) {
        const annotation = annotations.lookup(i, PDFDict);
        if (annotation.get(PDFName.of("Subtype")) !== PDFName.of("Link") ||
            annotation.has(PDFName.of("AP"))) throw new Error("Annotated PDF");
        const inert = original.context.obj({ Type: "Annot", Subtype: "Link" });
        for (const key of ["Rect", "Border", "BS", "C", "F", "H", "QuadPoints"]) {
          const name = PDFName.of(key);
          if (annotation.has(name)) inert.set(name, annotation.get(name));
        }
        annotations.set(i, original.context.register(inert));
      }
    }
    return original;
  } catch {
    throw new Error("The saved résumé PDF could not be included. Deselect the original PDF to download the written evidence, or download the résumé separately.");
  }
}

/** Render in the browser. All text, original documents and fonts stay local. */
export async function renderInterviewPack(pack, resumeBytes) {
  const original = resumeBytes == null ? null : await resumeDocument(resumeBytes);
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${pack.company} — ${pack.role} | ApplySpace interview prep`);
  pdf.setCreator("ApplySpace");
  const body = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const charset = new Set(body.getCharacterSet());
  const unicode = createUnicodeWriter(pdf);
  const native = (value) => {
    for (const c of value) if (!charset.has(c.codePointAt(0))) return false;
    return true;
  };
  let page, y;
  const pageStart = () => {
    page = pdf.addPage([width, height]);
    page.drawText("ApplySpace", { x: margin, y: height - 43, font: bold, size: 13, color: ink });
    page.drawText("INTERVIEW PREPARATION", { x: margin + 87, y: height - 42, font: body, size: 8, color: blue });
    page.drawLine({ start: { x: margin, y: height - 55 }, end: { x: width - margin, y: height - 55 }, thickness: 0.7, color: border });
    page.drawText("ApplySpace  /  Interview prep pack", { x: margin, y: 29, font: body, size: 8, color: secondary });
    page.drawText(String(pdf.getPageCount()), { x: width - margin - 8, y: 29, font: body, size: 8, color: secondary });
    y = height - 81;
  };
  const reserve = (space) => {
    if (y - space < 47) pageStart();
  };
  async function paragraph(value, { font = body, size = 10.5, leading = 15, color = ink, link = false } = {}) {
    const measure = (s) => native(s) ? font.widthOfTextAtSize(s, size) : unicode.measure(s, size);
    for (const line of String(value).replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n")) {
      if (!line.trim()) { y -= leading / 2; continue; }
      const href = link && sourceLink(line);
      for (const text of wrapLine(line, measure)) {
        reserve(leading);
        const style = { x: margin, y, size, color: href ? blue : color };
        if (native(text)) page.drawText(text, { ...style, font });
        else await unicode.draw(page, text, style);
        if (href) addLink(pdf, page, href, margin, y, measure(text), size);
        y -= leading;
      }
    }
  }
  async function section(label, title, content, link = false) {
    y -= 10;
    reserve(70);
    page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.6, color: border });
    y -= 17;
    await paragraph(label, { font: bold, size: 8, leading: 17, color: blue });
    await paragraph(title, { font: bold, size: 14, leading: 21 });
    await paragraph(content, { link });
  }
  pageStart();
  await paragraph("Interview prep pack", { font: serif, size: 29, leading: 37 });
  await paragraph(`${pack.role}  ·  ${pack.company}`, { font: bold, size: 14, leading: 21 });
  await paragraph(`Application ${pack.code}`, { size: 10, leading: 16, color: secondary });
  if (original || pack.resumeFile) {
    await paragraph(original
      ? `Original résumé PDF included at the end (${original.getPageCount()} ${original.getPageCount() === 1 ? "page" : "pages"}).`
      : "Original résumé PDF omitted from this export.", { size: 10, leading: 16, color: secondary });
  }
  await section("PROMPT", "Instructions for the AI assistant", pack.prompt);
  for (const item of pack.sections)
    await section(`[${item.id}]`, item.title, item.text, item.id === "LINK");
  await unicode.finish();
  if (original) {
    try {
      const pages = await pdf.copyPages(original, original.getPageIndices());
      for (const copy of pages) pdf.addPage(copy);
    } catch {
      throw new Error("The saved résumé pages could not be copied. Deselect the original PDF to download the written evidence, or download the résumé separately.");
    }
  }
  return pdf.save();
}
