import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { listResumes, downloadResume } from "../server/resumes.js";
import { attachRoleFile } from "../server/role-files.js";
import { createApp, lockSubmission } from "../server/applications.js";
import {
  extractDocumentText,
  confirmTranscript,
  changeDocumentKind,
  supplementalTranscript,
} from "../server/documents.js";
import { addPoint } from "../server/briefs.js";

function pdf(text) {
  const stream = `BT /F1 12 Tf 50 740 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let output = "%PDF-1.4\n";
  const offsets = [];
  for (const [i, body] of objects.entries()) {
    offsets.push(output.length);
    output += i + 1 + " 0 obj\n" + body + "\nendobj\n";
  }
  const start = output.length;
  return (
    output +
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  );
}
async function setup(t) {
  const root = realpathSync(tmpdir()),
    dir = mkdtempSync(join(root, "applyspace-documents-"));
  const storage = openLocalStorage(dir);
  t.after(() => {
    storage.close();
    if (dirname(realpathSync(dir)) === root)
      rmSync(dir, { recursive: true, force: true });
  });
  const ctx = { db: storage.DB, bucket: storage.BUCKET, owner: "a" };
  const app = await (
    await createApp(ctx, {
      company: "Pine",
      role: "Research",
      posting: "Improve maps",
    })
  ).json();
  const attach = async (text, kind, selected = false) => {
    const body = new FormData();
    body.set(
      "file",
      new Blob([pdf(text)], { type: "application/pdf" }),
      text + ".pdf",
    );
    body.set("kind", kind);
    if (selected) {
      body.set("selectDraft", "1");
      body.set("revision", String(app.revision));
    }
    return (
      await attachRoleFile(
        ctx,
        app.id,
        new Request("https://unit.test", { method: "POST", body }),
      )
    ).json();
  };
  return { ctx, app, attach };
}
test("role files are searchable independently of résumé candidates and selected résumés cannot change type", async (t) => {
  const { ctx, attach } = await setup(t);
  const resume = await attach("Transit study", "resume", true),
    cover = await attach("Cover letter", "support");
  const list = async (q) =>
    (await listResumes(ctx, new URLSearchParams(q))).json();
  assert.deepEqual(
    (await list({})).items.map((v) => v.id),
    [resume.id],
  );
  assert.deepEqual(
    (await list({ kind: "support", q: "Cover" })).items.map((v) => v.id),
    [cover.id],
  );
  assert.equal((await list({ kind: "all" })).total, 2);
  await assert.rejects(
    changeDocumentKind(ctx, resume.id, { kind: "support" }),
    { status: 409 },
  );
  await assert.rejects(
    changeDocumentKind({ ...ctx, owner: "b" }, cover.id, { kind: "resume" }),
    { status: 404 },
  );
  await changeDocumentKind(ctx, cover.id, { kind: "resume" });
  assert.equal((await list({})).total, 2);
});
test("PDF text requires human confirmation and can be cited after lock without changing the submitted packet", async (t) => {
  const { ctx, app, attach } = await setup(t);
  const file = await attach("Tracked transit usability", "resume", true);
  const locked = await (
    await lockSubmission(ctx, app.id, {
      revision: app.revision + 1,
      confirm: true,
    })
  ).json();
  const result = await (await extractDocumentText(ctx, file.id)).json();
  assert.equal(result.content, "Tracked transit usability");
  assert.equal(result.truncated, false);
  assert.equal(await supplementalTranscript(ctx, locked.packet), "");
  await assert.rejects(extractDocumentText({ ...ctx, owner: "b" }, file.id), {
    status: 404,
  });
  await assert.rejects(
    confirmTranscript(ctx, file.id, { content: result.content }),
    { status: 400 },
  );
  await confirmTranscript(ctx, file.id, {
    confirmed: true,
    content: result.content,
  });
  assert.equal(locked.packet.resume.content, "");
  assert.equal(
    await supplementalTranscript(ctx, locked.packet),
    result.content,
  );
  await assert.rejects(
    confirmTranscript(ctx, file.id, { confirmed: true, content: "Unknown" }),
    { status: 409 },
  );
  assert.equal(
    (
      await addPoint(ctx, app.id, {
        source: "transcript",
        text: "Discuss the study",
        quote: "transit usability",
      })
    ).status,
    201,
  );
  await assert.rejects(
    addPoint(ctx, app.id, {
      source: "resume",
      text: "mislabel",
      quote: "transit usability",
    }),
    { status: 400 },
  );
  assert.match(
    (await downloadResume(ctx, file.id, true)).headers.get(
      "content-disposition",
    ),
    /^inline;/,
  );
  assert.match(
    (await downloadResume(ctx, file.id)).headers.get("content-disposition"),
    /^attachment;/,
  );
});
