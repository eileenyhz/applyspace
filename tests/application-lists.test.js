import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { createApp, listApps } from "../server/applications.js";
import { listFilter, listHash } from "../src/list-state.js";

test("application list filters round-trip in a shareable URL", () => {
  const state = {
    q: "Acme & Studio / #A",
    stage: "screening",
    sort: "company",
    due: true,
    page: 3,
  };
  const hash = listHash("applications", state);
  assert.deepEqual(listFilter("applications", hash.split("?")[1]), state);
  assert.equal(
    listHash("applications", listFilter("applications")),
    "#applications",
  );
  assert.deepEqual(
    listFilter("recall", "stage=screening&due=1&page=bad"),
    listFilter("recall"),
  );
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
