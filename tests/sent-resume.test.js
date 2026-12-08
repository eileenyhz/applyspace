import assert from "node:assert/strict";
import test from "node:test";
import { recallRecord } from "../src/record.js";
import { sentDocument, recordSentForm } from "../src/sent-resume.js";

const application = {
  id: "sample", company: "Sample", role: "Designer", code: "S1", stage: "submitted",
  submitted: "2026-02-02", events: [], files: [], draft_resume: "working-version",
  packet: { note: "Original note", posting: "Original posting", applied: "2026-02-02" },
};

test("submitted reader opens the recorded file and keeps existing legacy Word documents readable", () => {
  const html = sentDocument({ ...application, packet: { resume: {
    id: "sent-version", label: "Portfolio v1", filename: "portfolio.docx", content: "Submitted wording",
  } } });
  assert.match(html, /Portfolio v1/);
  assert.match(html, /Submitted wording/);
  assert.match(html, /resumes\/sent-version\/file/);
  assert.match(html, /Word text preview/);
  assert.doesNotMatch(html, /working-version|data-doc-rename/);
});

test("legacy submission without a résumé keeps its archive and can record a version", () => {
  const html = recallRecord(application);
  assert.match(html, /Original note/);
  assert.match(html, /Original posting/);
  assert.match(html, /data-act="record-sent-version"/);
  assert.doesNotMatch(html, /data-act="submitted-resume"/);
});

test("empty résumé library offers an upload, and a saved choice still needs explicit confirmation", () => {
  const empty = recordSentForm(application, { items: [], total: 0, pages: 1 });
  assert.match(empty, /data-act="add-sent-version"/);
  assert.doesNotMatch(empty, /type="submit"/);
  const selected = { id: "v1", label: "Sent version" };
  const form = recordSentForm(application, { items: [], total: 1, pages: 1 }, selected);
  assert.match(form, /value="v1" selected/);
  assert.match(form, /Confirm version/);
});
