import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { createApp, details, lockSubmission } from "../server/applications.js";
import { attachRoleFile, removeRoleFile } from "../server/role-files.js";
import { downloadResume, deleteResume } from "../server/resumes.js";
import { materials, overview, review } from "../src/record.js";
import { library } from "../src/workspace.js";

test("résumé confirmation explains what is kept and distinguishes later working drafts", () => {
  const app = {
    id: "role", code: "A101", role: "Designer", company: "Atlas",
    submitted: "2026-01-15", draft_resume: "v1", events: [],
  };
  const original = { id: "v1", label: "Portfolio v1" };
  const newer = { id: "v2", label: "Portfolio v2" };
  const versions = [original, newer];
  const firstReview = review(app, versions);
  assert.match(overview(app), /Confirm résumé sent<\/a>/);
  assert.match(firstReview, /type="submit">Confirm résumé sent<\/button>/);
  assert.match(firstReview, /keeps this version even if you upload a newer one/);
  assert.match(firstReview, /name="confirm" required/);

  const saved = { ...app, packet: { resume: original }, draft_resume: "v2" };
  const draft = review(saved, versions);
  assert.match(draft, /Review working draft/);
  assert.match(draft, /Working résumé[\s\S]*?Portfolio v2/);
  assert.match(draft, /Résumé sent<\/h2><p>Portfolio v1 was submitted/);
  assert.doesNotMatch(draft, /data-form="lock"|Confirm résumé sent/);
});

test("the résumé library action and the application folder make selection explicit", () => {
  const app = { id: "a", code: "A101", role: "Designer", company: "Atlas" };
  const version = { id: "r", label: "Portfolio v1" };
  const add = (html) => html.match(/data-act="upload"[^>]*>([^<]+)<\/button>/)?.[1];
  const emptyList = { total: 0, pages: 1, page: 1 };
  const list = { ...emptyList, total: 1 };
  const unselected = materials(app, [version], list);
  const libraryPicker = materials(app, [version], list, "", true);
  const selected = materials({ ...app, draft_resume: version.id }, [version], list);
  const locked = materials({ ...app, packet: { resume: version }, draft_resume: version.id }, [version], list);

  assert.equal(add(library([], emptyList, "", "resume")), "Add to résumé library");
  assert.equal(add(library([version], list, "", "resume")), add(unselected));
  assert.match(unselected, /Select a version or drop it here/);
  assert.match(libraryPicker, /Portfolio v1/);
  assert.match(libraryPicker, /data-act="choose-resume"/);
  assert.doesNotMatch(libraryPicker, /data-role-file=|data-act="upload"/);
  assert.match(selected, /Portfolio v1<\/h2><p class="muted">Selected for this application\./);
  assert.match(locked, /Selected for this working draft/);
  assert.doesNotMatch(selected + locked, /Select a version or drop it here/);
});

test("review lets a user exit an unconfirmed draft with the saved date", () => {
  const version = { id: "r1", label: "Portfolio" };
  const app = { id: "a", code: "A101", company: "Atlas", role: "Designer",
    draft_resume: version.id, draft_review_date: "2025-02-17" };
  const html = review(app, [version]);
  const exit = html.match(/<button\b[^>]*data-act="save-exit-review"[^>]*>[^<]*<\/button>/)?.[0];
  assert.ok(exit, "Review should have an explicit exit button");
  assert.match(exit, /type="button"/);
  assert.match(exit, /Save &amp; exit/i);
  assert.match(html, /name="applied"[^>]*value="2025-02-17"/);
  assert.match(html, /type="checkbox" name="confirm" required>/);
  assert.match(html, /type="submit">Confirm résumé sent/);
});

test("materials and library cards identify each version's own application links", () => {
  const app = { id: "a", code: "A101", company: "Atlas", role: "Designer" };
  const used = { id: "r1", label: "Portfolio", usage: { total: 1, applications: [
    { id: "atlas-role", code: "P101", company: "Atlas", role: "Designer",
      submitted: true, draft: false, attachment: false },
  ] } };
  const idle = { id: "r2", label: "Portfolio", usage: { total: 0, applications: [] } };
  const versions = [used, idle], page = { total: 2, pages: 1, page: 1 };
  for (const html of [library(versions, page, ""), materials(app, versions, page), materials(app, versions, page, "", true)]) {
    const links = [...html.matchAll(/<a\b[^>]*href="#application\/atlas-role"[^>]*>([\s\S]*?)<\/a>/g)];
    assert.equal(links.length, 1);
    assert.match(links[0][1], /Atlas/);
    assert.match(links[0][1], /Designer/);
  }
  const external = library(versions, page, "");
  assert.doesNotMatch(external, /data-act="delete-resume"[^>]*data-id="r1"/);
  assert.match(external, /data-act="delete-resume"[^>]*data-id="r2"/);
});

test("the résumé and supporting-document panels keep their upload controls and files separate", () => {
  const record = {
    id: "role-one", code: "A101", company: "Atlas", role: "PM",
    created: "2026-01-15", stage: "draft", events: [],
    files: [
      { id: "first", filename: "Original-CV.pdf", bytes: 420, created: "2026-01-15" },
      { id: "other", filename: "Writing-sample.pdf", kind: "support", bytes: 900, created: "2026-01-16" },
    ],
  };
  const html = overview(record);
  assert.equal(html.match(/data-role-file="resume"/g)?.length, 1);
  assert.equal(html.match(/href="#materials\/role-one\?pick=library"/g)?.length, 1);
  assert.doesNotMatch(html, /Choose materials|>Choose résumé<|href="#(?:angle|review)\/role-one"/);
  const panel = (kind) => {
    const start = html.indexOf('data-file-kind="' + kind + '"');
    assert.ok(start >= 0);
    return html.slice(start, html.indexOf("</section>", start));
  };
  assert.match(panel("resume"), /data-role-file="resume"/);
  assert.match(panel("resume"), /name="select-draft-file" checked/);
  assert.match(panel("resume"), /Original-CV.pdf/);
  assert.doesNotMatch(panel("resume"), /Writing-sample.pdf|type="file"[^>]*multiple/);
  assert.match(panel("support"), /type="file"[^>]*multiple[^>]*data-role-file="support"/);
  assert.match(panel("support"), /Writing-sample.pdf/);
  assert.doesNotMatch(panel("support"), /select-draft-file|choose-resume|Original-CV.pdf/);
  assert.doesNotMatch(overview({ ...record, draft_resume: "first" }), /name="select-draft-file"/);
});

async function setup(t) {
  const temp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temp, "applyspace-files-"));
  const storage = openLocalStorage(dir);
  t.after(() => {
    storage.close();
    if (dirname(realpathSync(dir)) === temp)
      rmSync(dir, { recursive: true, force: true });
  });
  const ctx = { owner: "a", db: storage.DB, bucket: storage.BUCKET };
  const app = await (
    await createApp(ctx, {
      company: "Atlas",
      role: "PM",
      posting: "Test editors",
    })
  ).json();
  return { ctx, app, dir };
}

function upload(text, rev, name = "Accessibility.pdf") {
  const data = new FormData();
  data.set("file", new Blob([text], { type: "application/pdf" }), name);
  if (rev !== undefined) {
    data.set("selectDraft", "1");
    data.set("revision", String(rev));
  }
  return new Request("https://office.example", { method: "POST", body: data });
}

test("concurrent file drops and a lost-response retry select one durable version", async (t) => {
  const { ctx, app, dir } = await setup(t);
  const bytes = "%PDF-1.6\noriginal bytes";
  const responses = await Promise.all(
    Array.from({ length: 2 }, () =>
      attachRoleFile(ctx, app.id, upload(bytes, app.revision)),
    ),
  );
  const [one, two] = await Promise.all(responses.map((r) => r.json()));
  assert.equal(one.id, two.id);
  assert.equal(one.label, "Accessibility");
  const saved = await (await details(ctx, app.id)).json();
  assert.deepEqual(saved.files, [one]);
  assert.equal(saved.draft_resume, one.id);
  assert.equal(saved.draftResumeLabel, one.label);
  const reopened = overview(saved);
  assert.match(reopened, /Saved to this draft/);
  assert.equal(reopened.split(`href="#angle/${app.id}"`).length - 1, 1);
  assert.doesNotMatch(reopened, /Choose materials|>Choose résumé</);
  assert.equal(saved.revision, app.revision + 1);
  assert.equal(await (await downloadResume(ctx, one.id)).text(), bytes);
  const retry = await attachRoleFile(
    ctx,
    app.id,
    upload(bytes, app.revision, "renamed.pdf"),
  );
  assert.equal((await retry.json()).id, one.id);
  await assert.rejects(
    attachRoleFile(ctx, app.id, upload("%PDF-1.6\nother", app.revision)),
    { status: 409 },
  );
  await assert.rejects(attachRoleFile(ctx, app.id, upload("fake pdf")), {
    status: 400,
  });
  assert.equal(readdirSync(join(dir, "files")).length, 1);
});

test("role-specific supplemental files preserve the locked packet, owner and library", async (t) => {
  const { ctx, app } = await setup(t);
  await attachRoleFile(ctx, app.id, upload("%PDF-1.5\noriginal", app.revision));
  const draft = await (await details(ctx, app.id)).json();
  const locked = await (
    await lockSubmission(ctx, app.id, {
      revision: draft.revision,
      confirm: true,
    })
  ).json();
  const additional = await (
    await attachRoleFile(ctx, app.id, upload("%PDF-1.5\nlater"))
  ).json();
  const after = await (await details(ctx, app.id)).json();
  assert.equal(after.files.length, 2);
  assert.deepEqual(after.packet, locked.packet);
  assert.equal(after.draft_resume, locked.draft_resume);
  const confirmed = overview(after);
  assert.match(confirmed, /Confirmed submission/);
  assert.doesNotMatch(confirmed, /Saved to this draft|Continue to your angle/);
  const stranger = { ...ctx, owner: "b" };
  await assert.rejects(
    attachRoleFile(stranger, app.id, upload("%PDF-1.5\ntest")),
    { status: 404 },
  );
  await assert.rejects(downloadResume(stranger, additional.id), {
    status: 404,
  });
  await assert.rejects(removeRoleFile(stranger, app.id, additional.id), {
    status: 404,
  });
  await assert.rejects(deleteResume(ctx, additional.id), { status: 409 });
  await assert.rejects(
    attachRoleFile(ctx, app.id, upload("%PDF-1.5\nlate", after.revision)),
    { status: 409 },
  );
  await removeRoleFile(ctx, app.id, additional.id);
  assert.equal((await (await details(ctx, app.id)).json()).files.length, 1);
  assert.equal((await downloadResume(ctx, additional.id)).status, 200);
  assert.equal((await deleteResume(ctx, additional.id)).status, 200);
});

test("failed database batches reclaim private bytes while lost commit responses preserve them", async (t) => {
  const { ctx, app, dir } = await setup(t);
  const bytes = "%PDF-1.5\noriginal";
  const fails = (commit) => ({
    ...ctx,
    db: {
      ...ctx.db,
      batch: async (statements) => {
        if (commit) await ctx.db.batch(statements);
        throw new Error("Lost response");
      },
    },
  });
  await assert.rejects(
    attachRoleFile(fails(false), app.id, upload(bytes)),
    /Lost response/,
  );
  assert.equal(readdirSync(join(dir, "files")).length, 0);
  await assert.rejects(
    attachRoleFile(fails(true), app.id, upload(bytes)),
    /Lost response/,
  );
  const response = await attachRoleFile(ctx, app.id, upload(bytes));
  assert.equal(response.status, 200);
  assert.equal(readdirSync(join(dir, "files")).length, 1);
  assert.equal(
    await (await downloadResume(ctx, (await response.json()).id)).text(),
    bytes,
  );
});
