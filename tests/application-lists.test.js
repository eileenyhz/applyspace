import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { createApp, listApps } from "../server/applications.js";
import { listFilter, listHash } from "../src/list-state.js";
import { applications, shell } from "../src/workspace.js";
import { appliedForm } from "../src/intake.js";
import { capture } from "../src/record.js";

test("an empty Applications list opens directly on both intake paths", () => {
  const result = { items: [], counts: {}, total: 0 };
  const page = applications(result, listFilter("applications"));
  assert.match(page, /<h1>Applications<\/h1>/);
  assert.match(page, /href="#capture">[^]*?Save a job for later<\/a>/);
  assert.match(page, /href="#log-applied">Log a submitted application<\/a>/);
  assert.doesNotMatch(page, /id="workspace-search"|id="sort"|data-act="filter-stage"/);
  assert.equal(page.match(/href="#(?:capture|log-applied)"/g).length, 2);

  const nav = shell("", "applications", { profile: { name: "Alex" }, guest: true });
  assert.match(nav, /href="#applications" class="nav-item active"[^>]*>[^]*?<\/svg>Applications<\/a>/);
  for (const [html, title] of [
    [capture(), "Save a job for later"],
    [appliedForm(), "Log a submitted application"],
  ]) {
    assert.ok(html.includes(`<h1>${title}</h1>`));
    assert.match(html, /class="back" href="#applications">[^]*?<\/svg>Applications<\/a>/);
  }
});

test("existing applications and filtered empty lists keep search, sorting and stage selection", () => {
  const row = { id: "one", code: "A1", company: "Atlas", role: "Designer", stage: "draft", updated: "2026-10-01" };
  const result = { items: [row], counts: { draft: 1 }, total: 1, limit: 10, page: 1, pages: 1 };
  const page = applications(result, listFilter("applications"));
  assert.match(page, /href="#application\/one"/);
  for (const query of ["", "q=unmatched", "stage=interviewing", "due=1"]) {
    const html = query ? applications({
      ...result, items: [], total: 0, counts: query.startsWith("stage=") ? result.counts : {},
    }, listFilter("applications", query)) : page;
    assert.match(html, /id="workspace-search"/);
    assert.match(html, /id="sort"/);
    assert.match(html, /data-act="filter-stage"/);
    if (query) {
      assert.match(html, /No matching applications/);
      assert.match(html, /data-act="clear"/);
      assert.doesNotMatch(html, /Start your application list/);
    }
  }
});

test("submitted rows offer a labelled stage action without replacing the application link", () => {
  const submitted = {
    id: "sent", code: "A-1", company: "Atlas & Co", role: "Designer",
    stage: "submitted", submitted: "2026-01-12", updated: "2026-01-12",
  };
  const draft = { ...submitted, id: "draft-id", stage: "draft", submitted: null };
  const result = { items: [submitted, draft], counts: { draft: 1, submitted: 1 }, page: 1, total: 2, pages: 1 };
  const html = applications(result, listFilter("applications"));
  assert.match(html, /id="edit-stage-sent" data-act="change-stage"/);
  assert.match(html, /aria-label="Submitted: update hiring stage for Atlas &amp; Co, Designer \(#A-1\)"/);
  assert.match(html, /href="#application\/sent"/);
  assert.doesNotMatch(html, /id="edit-stage-draft-id"/);
  assert.doesNotMatch(applications(result, listFilter("recall"), true), /data-act="change-stage"/);
});

test("application list filters round-trip in a shareable URL", () => {
  const state = {
    q: "Acme & Studio / #A",
    stage: "screening",
    sort: "company",
    due: true,
    sent: "missing",
    page: 3,
  };
  const hash = listHash("applications", state);
  assert.deepEqual(listFilter("applications", hash.split("?")[1]), state);
  assert.equal(
    listHash("applications", listFilter("applications")),
    "#applications",
  );
  assert.deepEqual(
    listFilter("recall", "stage=screening&due=1&sent=missing&page=bad"),
    listFilter("recall"),
  );
});

test("Applications offers a document action appropriate to each submission", () => {
  const base = { company: "Studio", role: "Designer", stage: "submitted", submitted: "2026-11-20" };
  const result = {
    items: [
      { ...base, id: "sent", code: "ONE", version: "Design v3" },
      { ...base, id: "missing", code: "TWO", version: null },
      { ...base, id: "draft", code: "THREE", submitted: null, stage: "draft", version: null },
    ],
    counts: { submitted: 2, draft: 1 }, total: 3, limit: 10, page: 1, pages: 1,
  };
  const html = applications(result, listFilter("applications"));
  const row = id => html.match(new RegExp('<tr[^>]*data-route="application/' + id + '"[^>]*>([\\s\\S]*?)</tr>'))?.[1] || "";
  assert.match(row("sent"), /data-act="submitted-resume"/);
  assert.match(row("sent"), /Design v3/);
  assert.match(row("missing"), /data-act="record-sent-version"/);
  assert.match(row("draft"), /Not sent/);
  assert.doesNotMatch(row("draft"), /data-act="(?:submitted-resume|record-sent-version)"/);
});

test("stage counts follow search; active selection excludes closed jobs before pagination", async (t) => {
  const temporary = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temporary, "applyspace-list-"));
  const storage = openLocalStorage(dir);
  t.after(() => {
    storage.close();
    if (dirname(realpathSync(dir)) === temporary)
      rmSync(dir, { recursive: true, force: true });
  });
  const ctx = { owner: "list-test", db: storage.DB };
  async function add(company, stage, minutes) {
    const app = await (
      await createApp(ctx, {
        company,
        role: "Senior Product Designer",
        posting: "Audit",
      })
    ).json();
    storage.sql
      .prepare(
        "UPDATE applications SET stage=?,submitted=?,updated=? WHERE owner=? AND id=?",
      )
      .run(
        stage,
        stage === "draft" ? null : "2026-11-01",
        new Date(1762000000000 + minutes * 60000).toISOString(),
        ctx.owner,
        app.id,
      );
    return app.id;
  }
  const active = await add("Acme Studio", "screening", 1);
  await add("Acme Studio", "draft", 2);
  for (let i = 0; i < 13; i++) await add("Birch Collective", "result", i + 3);
  async function list(query) {
    return (await listApps(ctx, new URLSearchParams(query))).json();
  }
  const scoped = await list("q=product+ACME&stage=screening");
  assert.equal(scoped.total, 1);
  assert.deepEqual(scoped.counts, { draft: 1, screening: 1 });
  assert.equal((await list("q=product+ACME&stage=result")).total, 0);
  const picked = await list("active=1&limit=10");
  assert.deepEqual(
    picked.items.map((x) => x.id),
    [active],
  );
  assert.equal((await list("submitted=1")).total, 14);
  assert.equal((await list("locked=1")).total, 0);
});
