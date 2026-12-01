import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { handleApi } from "../server/api.js";
import { cleanupExpiredGuests, endGuest } from "../server/guest.js";

function fixture(t) {
  const temp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temp, "applyspace-guest-"));
  const store = openLocalStorage(dir);
  t.after(() => {
    store.close();
    const path = realpathSync(dir);
    if (dirname(path) === temp) rmSync(path, { recursive: true, force: true });
  });
  const env = { ...store, OPENAI_API_KEY: "test-disabled-for-guests" };
  const origin = "https://applyspace.example";
  const request = (path, method, cookie, data, headers = {}) => {
    const h = { origin, "x-applyspace-request": "1", ...headers };
    if (cookie) h.cookie = cookie;
    let body;
    if (data instanceof FormData) body = data;
    else if (data !== undefined) {
      h["content-type"] = "application/json";
      body = JSON.stringify(data);
    }
    return new Request(origin + "/api/" + path, { method, headers: h, body });
  };
  const call = (path, method = "GET", cookie = "", data, account, headers) =>
    handleApi(request(path, method, cookie, data, headers), env, account || null);
  const guest = async () => {
    const response = await call("guest", "POST");
    assert.equal(response.status, 200);
    const full = response.headers.get("set-cookie");
    assert.match(full, /^__Host-applyspace_guest=[a-f0-9]{64};/);
    assert.match(full, /; Secure/);
    assert.match(full, /; HttpOnly/);
    assert.match(full, /; SameSite=Lax/);
    return full.split(";")[0];
  };
  return { store, env, call, guest, request };
}

function pdf() {
  const form = new FormData();
  form.set("label", "Interview résumé");
  form.set("file", new Blob(["%PDF-1.5\nSynthetic guest fixture\n%%EOF"], { type: "application/pdf" }), "test.pdf");
  return form;
}

test("a stale tab cannot read, write or exit a different workspace after an account switch", async (t) => {
  const { call, guest } = fixture(t);
  const firstCookie = await guest();
  const firstSession = await (await call("session", "GET", firstCookie)).json();
  const secondCookie = await guest();
  const stale = { "x-applyspace-workspace": firstSession.workspaceKey };
  const data = { company: "Test studio", role: "Designer", posting: "Design tools" };
  for (const response of [
    await call("applications", "GET", secondCookie, undefined, null, stale),
    await call("applications", "POST", secondCookie, data, null, stale),
    await call("guest", "DELETE", secondCookie, undefined, null, stale),
  ]) {
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "workspace_changed");
  }
  const secondSession = await (await call("session", "GET", secondCookie)).json();
  assert.equal(secondSession.signedIn, true);
  const current = { "x-applyspace-workspace": secondSession.workspaceKey };
  assert.equal((await call("applications", "POST", secondCookie, data, null, current)).status, 201);
});

test("temporary workspaces require same-origin enrollment, isolate browsers and defer to real identities", async (t) => {
  const { call, guest, store } = fixture(t);
  const badOrigin = await call("guest", "POST", "", {}, null, { origin: "https://unrelated.example" });
  assert.equal(badOrigin.status, 403);
  const one = await guest(), two = await guest();
  assert.notEqual(one, two);
  const session = await (await call("session", "GET", one)).json();
  assert.equal(session.guest, true);
  assert.equal(session.aiEnabled, false);
  assert.match(session.workspaceKey, /^guest:/);
  const row = store.sql.prepare("SELECT * FROM guest_sessions WHERE owner=?").get(session.workspaceKey);
  assert.notEqual(row.token_hash, one.split("=")[1]);
  assert.equal(row.expires_at - row.created_at, 7 * 86400 * 1000);
  const reused = await call("guest", "POST", one);
  assert.equal((await reused.json()).expiresAt, row.expires_at);
  assert.equal(store.sql.prepare("SELECT COUNT(*) AS n FROM guest_sessions").get().n, 2);

  const app = await (await call("applications", "POST", one, { company: "Atlas", role: "Researcher", posting: "Conduct usability studies" })).json();
  assert.ok(app.id);
  assert.equal((await call("applications/" + app.id, "GET", two)).status, 404);
  assert.equal((await call("applications/" + app.id, "GET", "", undefined, { id: "real-account", name: "Alex" })).status, 404);
  const signedIn = await (await call("session", "GET", one, undefined, { id: "real-account", name: "Alex" })).json();
  assert.equal(signedIn.workspaceKey, "real-account");
  assert.equal(signedIn.guest, false);
  assert.equal((await call("guest", "POST", one, undefined, { id: "real-account" })).status, 409);
  assert.equal((await call("applications/" + app.id + "/generate", "POST", one, { consent: true })).status, 403);
});

test("ending a guest session revokes the cookie, reclaims its PDF and preserves every other owner", async (t) => {
  const { call, guest, store } = fixture(t);
  const one = await guest();
  const mine = await (await call("resumes", "POST", one, pdf())).json();
  const real = await (await call("resumes", "POST", "", pdf(), { id: "real" })).json();
  const key = store.sql.prepare("SELECT storage_key FROM resume_versions WHERE id=?").get(mine.id).storage_key;
  assert.ok(await store.BUCKET.get(key));
  const result = await call("guest", "DELETE", one);
  assert.equal(result.status, 200);
  assert.match(result.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await call("applications", "GET", one)).status, 401);
  assert.equal(await store.BUCKET.get(key), null);
  assert.equal((await call("resumes/" + real.id + "/file", "GET", "", undefined, { id: "real" })).status, 200);
  assert.equal((await call("guest", "DELETE", one)).status, 200);
});

test("expiry blocks access immediately; interrupted blob cleanup resumes and late inserts are fenced", async (t) => {
  const { store, env, call, guest, request } = fixture(t);
  const cookie = await guest(), s = await (await call("session", "GET", cookie)).json();
  await call("resumes", "POST", cookie, pdf());
  store.sql.prepare("UPDATE guest_sessions SET expires_at=? WHERE owner=?").run(Date.now()-1, s.workspaceKey);
  assert.equal((await call("applications", "GET", cookie)).status, 401);
  const failed = { ...env, BUCKET: { ...env.BUCKET, delete: async () => { throw new Error("temporary failure"); } } };
  await assert.rejects(endGuest(request("guest", "DELETE", cookie), failed, { local:false }), /temporary failure/);
  assert.equal(store.sql.prepare("SELECT COUNT(*) AS n FROM resume_versions WHERE owner=?").get(s.workspaceKey).n, 1);
  assert.throws(() => store.sql.prepare("INSERT INTO invitations(owner,id,sender,subject,body,created) VALUES(?,?,?,?,?,?)")
    .run(s.workspaceKey,"late","Sender","Interview","New message","now"), /expired/);
  await cleanupExpiredGuests(env);
  assert.equal(store.sql.prepare("SELECT COUNT(*) AS n FROM guest_sessions").get().n, 0);
  assert.equal(store.sql.prepare("SELECT COUNT(*) AS n FROM resume_versions").get().n, 0);
});

test("guest write and upload allowances are bounded while reads and account storage remain available", async (t) => {
  const { call, store, guest } = fixture(t);
  const cookie = await guest();
  const owner = (await (await call("session", "GET", cookie)).json()).workspaceKey;
  store.sql.prepare("INSERT INTO generation_usage VALUES(?,?,?)").run(owner, "guest-file-writes", 7);
  const uploads = await Promise.all([call("resumes", "POST", cookie, pdf()), call("resumes", "POST", cookie, pdf())]);
  assert.deepEqual(uploads.map((r) => r.status).sort(), [201,429]);
  assert.equal((await call("resumes", "GET", cookie)).status, 200);
  store.sql.prepare("INSERT INTO generation_usage VALUES(?,?,?)").run(owner, "guest-writes", 400);
  assert.equal((await call("applications", "POST", cookie, { company:"Demo",role:"PM",posting:"Research" })).status, 429);
  assert.equal((await call("resumes", "POST", "", pdf(), { id:"real" })).status, 201);
});
