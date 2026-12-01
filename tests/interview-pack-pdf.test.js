import assert from "node:assert/strict";
import test from "node:test";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { getDocumentProxy } from "unpdf";
import { renderInterviewPack } from "../src/pack-pdf.js";

const pack = {
  company: "Lime Studio", role: "Research intern", code: "AP-18",
  prompt: "Use only the sources in this document.",
  sections: [
    { id: "LINK", title: "Saved posting link", text: "https://jobs.example.org/research" },
    { id: "JD", title: "Posting at submission", text: "Panel interviews and usability studies.\n".repeat(71) + "Final preserved requirement." },
  ],
  resumeFile: { id: "fixed", filename: "submitted.pdf" },
};

test("export paginates searchable evidence, labels citations and appends the actual résumé page", async () => {
  const source = await PDFDocument.create();
  source.addPage().drawText("Original submitted evidence");
  const bytes = await renderInterviewPack(pack, await source.save());
  const doc = await getDocumentProxy(bytes, { verbosity: 0 });
  try {
    assert.ok(doc.numPages >= 3);
    const pages = [];
    const links = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      pages.push((await page.getTextContent()).items.map(o => o.str).join(" "));
      links.push(...await page.getAnnotations());
    }
    const text = pages.join("\n");
    for (const phrase of ["Use only the sources", "[LINK]", "[JD]", "Final preserved requirement."])
      assert.ok(text.includes(phrase), phrase);
    assert.match(pages.at(-1), /Original submitted evidence/);
    assert.ok(links.some(a => a.url === "https://jobs.example.org/research"));
  } finally {
    await doc.destroy();
  }
});

test("invalid documents, form fields and redaction annotations require explicit text-only export", async () => {
  const marked = await PDFDocument.create();
  const page = marked.addPage();
  page.node.addAnnot(marked.context.register(marked.context.obj({ Type: "Annot", Subtype: "Redact", Rect: [10,10,20,20] })));
  const form = await PDFDocument.create();
  form.getForm().createTextField("Name").addToPage(form.addPage());
  for (const bytes of [new Uint8Array([10]), await marked.save(), await form.save()])
    await assert.rejects(renderInterviewPack(pack, bytes), /Deselect the original PDF/);
  assert.ok((await renderInterviewPack(pack)).length > 100);
});

test("copied résumé links keep their visible geometry without executing their original actions", async () => {
  const source = await PDFDocument.create();
  const page = source.addPage();
  page.node.addAnnot(source.context.register(source.context.obj({
    Type: "Annot", Subtype: "Link", Rect: [1,2,30,12], Border: [0,0,1],
    A: { S: "URI", URI: "ignored" },
  })));
  const result = await PDFDocument.load(await renderInterviewPack(pack, await source.save()));
  const link = result.getPages().at(-1).node.Annots().lookup(0, PDFDict);
  assert.equal(link.has(PDFName.of("A")), false);
  assert.equal(String(link.get(PDFName.of("Rect"))), "[ 1 2 30 12 ]");
});
