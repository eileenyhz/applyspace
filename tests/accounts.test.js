import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scryptSync } from "node:crypto";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import {
  accountIdentity,
  loginAccount,
  logoutAccount,
  registerAccount,
  signInGoogleAccount,
} from "../server/accounts.js";

const password = "  Four planets and a moon!  ";
const origin = "https://applyspace.example";
const cookie = (res) => res.headers.get("set-cookie").split(";")[0];
const isStatus = (status) => (error) => error.status === status;
function fixture(t) {
  const temp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temp, "applyspace-accounts-"));
  const store = openLocalStorage(dir);
  t.after(() => {
    store.close();
    if (dirname(realpathSync(dir)) === temp)
      rmSync(dir, { recursive: true, force: true });
  });
  return store;
}
function request(body = {}, session = "", extraHeaders = {}) {
  return new Request(origin + "/api/auth", {
    method: "POST",
    headers: {
      origin,
      "x-applyspace-request": "1",
      "content-type": "application/json",
      cookie: session,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

test("registration and cookie sessions survive logout and reauthentication without mixing owners", async (t) => {
  const store = fixture(t);
  const credentials = { username: "Alex.17", password };
  const registered = await registerAccount(request(credentials), store);
  assert.deepEqual(await registered.json(), { signedIn: true });
  assert.match(
    registered.headers.get("set-cookie"),
    /^__Host-applyspace_account=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Secure; Max-Age=/,
  );
  const first = cookie(registered);
  const identity = await accountIdentity(request({}, first), store);
  assert.equal(identity.provider, "password");
  assert.equal(identity.name, "Alex.17");
  assert.match(identity.id, /^account:/);
  const { password_hash: stored } = store.sql
    .prepare("SELECT password_hash FROM product_accounts WHERE owner=?")
    .get(identity.id);
  const [, salt, hash] = stored.split("$");
  const reference = scryptSync(password, Buffer.from(salt, "hex"), 32, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 40 * 1024 * 1024,
  });
  assert.equal(hash, reference.toString("hex"));
  assert.notEqual(
    store.sql.prepare("SELECT token_hash FROM account_sessions").get()
      .token_hash,
    first.split("=")[1],
  );
  await assert.rejects(
    registerAccount(
      request({ ...credentials, username: "aLEX.17" }, first),
      store,
    ),
    isStatus(409),
  );
  assert.deepEqual(await accountIdentity(request({}, first), store), identity);
  for (const username of ["ALEX.17", "unregistered"]) {
    await assert.rejects(
      loginAccount(request({ username, password: password.trim() }), store),
      (error) =>
        error.status === 401 &&
        error.message === "Incorrect username or password.",
    );
  }
  const second = cookie(
    await registerAccount(
      request({ username: "Taylor", password }, first),
      store,
    ),
  );
  assert.equal(await accountIdentity(request({}, first), store), null);
  assert.notEqual(
    (await accountIdentity(request({}, second), store)).id,
    identity.id,
  );
  assert.match(
    (await logoutAccount(request({}, second), store)).headers.get("set-cookie"),
    /Max-Age=0/,
  );
  assert.equal(await accountIdentity(request({}, second), store), null);
  const fresh = cookie(
    await loginAccount(request({ username: "ALEX.17", password }), store),
  );
  assert.notEqual(fresh, first);
  assert.deepEqual(await accountIdentity(request({}, fresh), store), identity);
  store.sql.prepare("UPDATE account_sessions SET expires_at=0").run();
  assert.equal(await accountIdentity(request({}, fresh), store), null);
});

test("enrollment checks origin and input, handles concurrent duplicates and throttles login across callers", async (t) => {
  const store = fixture(t);
  const credentials = { username: "Morgan", password };
  await assert.rejects(
    registerAccount(
      request(credentials, "", { origin: "https://unrelated.example" }),
      store,
    ),
    isStatus(403),
  );
  await assert.rejects(
    registerAccount(request({ ...credentials, password: "too short" }), store),
    isStatus(400),
  );
  await assert.rejects(
    registerAccount(request({ ...credentials, username: "bad name" }), store),
    isStatus(400),
  );
  const results = await Promise.allSettled(
    [1, 2].map(() => registerAccount(request(credentials), store)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 409);
  assert.equal(
    store.sql.prepare("SELECT COUNT(*) AS n FROM account_sessions").get().n,
    1,
  );
  await assert.rejects(
    loginAccount(request({ ...credentials, password: "wrong" }), store),
    isStatus(401),
  );
  store.sql
    .prepare(
      "UPDATE account_attempts SET attempts=12 WHERE bucket_key LIKE 'login:user:%'",
    )
    .run();
  await assert.rejects(
    loginAccount(
      request(credentials, "", { "cf-connecting-ip": "192.0.2.12" }),
      store,
    ),
    isStatus(429),
  );
  store.sql.prepare("UPDATE account_attempts SET expires_at=0").run();
  assert.equal((await loginAccount(request(credentials), store)).status, 200);
});

test("verified Google subjects retain their own workspaces across profile changes and identical emails", async (t) => {
  const store = fixture(t);
  const claims = {
    sub: "provider-id-1",
    name: "Alex",
    email: "alex@example.org",
  };
  const signIn = async (profile) => {
    const response = await signInGoogleAccount(request(), store, {}, profile);
    return accountIdentity(request({}, cookie(response)), store);
  };
  const first = await signIn(claims);
  const second = await signIn({ ...claims, sub: "provider-id-2" });
  const returned = await signIn({
    ...claims,
    email: "changed@example.org",
    name: "New display name",
  });
  assert.equal(first.provider, "google");
  assert.equal(first.id, returned.id);
  assert.equal(returned.name, "New display name");
  assert.notEqual(first.id, second.id);
  assert.equal(
    store.sql.prepare("SELECT COUNT(*) AS n FROM product_accounts").get().n,
    2,
  );
});
