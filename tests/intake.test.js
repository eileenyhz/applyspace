import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import {
  appliedDate,
  findCaptureMatches,
  supplementPosting,
} from "../server/intake.js";
import {
  createApp,
  lockSubmission,
  saveDraft,
  changeStage,
} from "../server/applications.js";
import { uploadResume } from "../server/resumes.js";
import { readIntake, writeIntake } from "../src/intake.js";

function workspace(t) {
  const temp = realpathSync(tmpdir()),
    dir = mkdtempSync(join(temp, "applyspace-intake-"));
  const storage = openLocalStorage(dir);
  t.after(() => {
    storage.close();
    if (dirname(realpathSync(dir)) === temp)
      rmSync(dir, { recursive: true, force: true });
  });
  return {
    ctx: { db: storage.DB, bucket: storage.BUCKET, owner: "alex" },
    sql: storage.sql,
  };
}
const report = {
  company: "Example",
  role: "Product manager",
  alreadyApplied: true,
  applied: "2025-06-01",
  stage: "interviewing",
};
async function lockKnownResume(ctx, app) {
  const form = new FormData();
  form.set("label", "Original PM");
  form.set("content", "Research and design.");
  const resume = await (
    await uploadResume(
      ctx,
      new Request("https://example.test", { method: "POST", body: form }),
    )
  ).json();
  const draft = await (
    await saveDraft(ctx, app.id, {
      revision: app.revision,
      resumeId: resume.id,
      note: "Research angle",
    })
  ).json();
  return (
    await lockSubmission(ctx, app.id, {
      confirm: true,
      applied: "2025-06-12",
      revision: draft.revision,
    })
  ).json();
}
test("already-applied records can track a stage without documents, then lock the known résumé against the original date", async (t) => {
  const { ctx } = workspace(t);
  const app = await (await createApp(ctx, report)).json();
  assert.equal(app.packet, null);
  assert.equal(app.posting, "");
  assert.equal(app.submitted, report.applied);
  assert.equal(app.stage, "interviewing");
  assert.equal(app.draft_resume, null);
  const decision = await (
    await changeStage(ctx, app.id, {
      revision: app.revision,
      stage: "decision",
    })
  ).json();
  const locked = await lockKnownResume(ctx, decision);
  assert.equal(locked.stage, "decision");
  assert.equal(locked.packet.applied, report.applied);
  assert.equal(locked.packet.resume.label, "Original PM");
  assert.equal(locked.packet.posting, "");
  const later = await (
    await supplementPosting(ctx, app.id, {
      posting: "Original company job description",
      source: "https://jobs.example/42",
      revision: locked.revision,
    })
  ).json();
  assert.equal(later.packet.posting, "");
  assert.equal(later.posting, "Original company job description");
  await assert.rejects(
    supplementPosting(ctx, app.id, {
      posting: "Replace copy",
      revision: later.revision,
    }),
    (err) => err.status === 409,
  );
  await assert.rejects(
    createApp(ctx, { company: "Example", role: "New role" }),
    (err) => err.status === 400,
  );
  assert.throws(
    () => appliedDate("2025-02-31"),
    (err) => err.status === 400,
  );
});
test("same-source captures flag existing records, respect tracking variations, explicit separate capture, idempotent retries, legacy sources and account isolation", async (t) => {
  const { ctx, sql } = workspace(t);
  const source = "https://careers.example/role?id=24&utm_medium=mail";
  const input = { ...report, source, requestId: crypto.randomUUID() };
  const old = await (await createApp(ctx, input)).json();
  sql.prepare("UPDATE applications SET source_key=NULL WHERE id=?").run(old.id);
  const params = new URLSearchParams({
    source: "https://CAREERS.example/role/?gclid=x&id=24#apply",
  });
  assert.equal(
    (await (await findCaptureMatches(ctx, params)).json()).matches[0].id,
    old.id,
  );
  const duplicate = await (
    await createApp(ctx, {
      ...input,
      source: params.get("source"),
      requestId: crypto.randomUUID(),
    })
  ).json();
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.matches[0].id, old.id);
  assert.equal((await (await createApp(ctx, input)).json()).id, old.id);
  const separate = await (
    await createApp(ctx, {
      ...input,
      requestId: crypto.randomUUID(),
      allowDuplicate: true,
    })
  ).json();
  assert.notEqual(separate.id, old.id);
  const other = { ...ctx, owner: "someone-else" };
  assert.deepEqual(
    (await (await findCaptureMatches(other, params)).json()).matches,
    [],
  );
  assert.ok((await (await createApp(other, input)).json()).id);
  const differentJob = await (
    await createApp(ctx, {
      ...report,
      source: "https://careers.example/role?id=25",
    })
  ).json();
  assert.ok(differentJob.id);
});
test("recoverable capture drafts are isolated by account and capture flow", () => {
  writeIntake("one", "capture", { company: "A" });
  writeIntake("one", "log-applied", { company: "B" });
  assert.deepEqual(readIntake("one", "capture-review"), { company: "A" });
  assert.deepEqual(readIntake("one", "log-applied"), { company: "B" });
  assert.equal(readIntake("two", "capture-review"), null);
  writeIntake("one", "capture", null);
  assert.equal(readIntake("one", "capture-review"), null);
  assert.deepEqual(readIntake("one", "log-applied"), { company: "B" });
});
