import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { openLocalStorage } from "../scripts/local-storage.mjs";
import { handleApi } from "../server/api.js";
import {
  clearGoogleChallenge,
  googleClientId,
  startGoogleChallenge,
  verifyGoogleCredential,
} from "../server/google-auth.js";

const origin = "https://applyspace.example";
const clientId = "12345-testfixture.apps.googleusercontent.com";

function request(data, cookie = "", requestOrigin = origin) {
  return new Request(origin + "/api/auth/google", {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "x-applyspace-request": "1",
      "content-type": "application/json",
      cookie,
    },
    body: JSON.stringify(data),
  });
}

test("Google sign-in requires a configured web client and a same-origin challenge", async () => {
  assert.equal(googleClientId({}), "");
  assert.equal(googleClientId({ GOOGLE_CLIENT_ID: "unconfigured" }), "");
  assert.equal(googleClientId({ GOOGLE_CLIENT_ID: clientId }), clientId);
  await assert.rejects(startGoogleChallenge(request({}), {}), { status: 503 });
  await assert.rejects(
    startGoogleChallenge(request({}, "", "https://other.example"), {
      GOOGLE_CLIENT_ID: clientId,
      DB: {},
    }),
    { status: 403 },
  );
});

test("a Google callback validates the provider signature, claims and one-time browser challenge", async (t) => {
  const temp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temp, "applyspace-google-"));
  const store = openLocalStorage(dir);
  t.after(() => {
    store.close();
    if (dirname(realpathSync(dir)) === temp)
      rmSync(dir, { recursive: true, force: true });
  });
  const env = { ...store, GOOGLE_CLIENT_ID: clientId };
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: "test-key",
    alg: "RS256",
  };
  const google = t.mock.method(globalThis, "fetch", (url) => {
    assert.equal(String(url), "https://www.googleapis.com/oauth2/v3/certs");
    return Promise.resolve(Response.json({ keys: [jwk] }));
  });
  const challenge = async () => {
    const response = await startGoogleChallenge(request({}), env);
    const fullCookie = response.headers.get("set-cookie");
    assert.match(fullCookie, /^__Host-applyspace_google=/);
    for (const attr of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"])
      assert.ok(fullCookie.includes(attr));
    const { clientId: issuedTo, nonce } = await response.json();
    assert.equal(issuedTo, clientId);
    assert.equal(nonce.length, 43);
    assert.ok(!fullCookie.includes(nonce));
    return { nonce, cookie: fullCookie.split(";")[0] };
  };
  const { nonce, cookie } = await challenge();
  const now = Math.floor(Date.now() / 1000);
  const sign = (overrides = {}, key = privateKey) =>
    new SignJWT({
      iss: "https://accounts.google.com",
      aud: clientId,
      sub: "google-user-1",
      iat: now,
      exp: now + 600,
      nonce,
      name: "Alex",
      email: "alex@example.test",
      email_verified: true,
      ...overrides,
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .sign(key);
  const credential = await sign();
  const verify = (jwt, proof = cookie) =>
    verifyGoogleCredential(request({ credential: jwt }, proof), env);
  await assert.rejects(verify(credential, ""), { status: 401 });
  await assert.rejects(verify(credential, (await challenge()).cookie), {
    status: 401,
  });
  const otherKey = (await generateKeyPair("RS256")).privateKey;
  await assert.rejects(verify(await sign({}, otherKey)), { status: 401 });
  for (const invalid of [
    { iss: "https://other.example" },
    { aud: "another-client" },
    { azp: "another-client" },
    { exp: now - 1 },
    { iat: now + 600 },
    { sub: "" },
    { nonce: "another-nonce" },
  ])
    await assert.rejects(verify(await sign(invalid)), { status: 401 });
  const callbacks = await Promise.allSettled([
    verify(credential),
    verify(credential),
  ]);
  assert.deepEqual(
    callbacks.filter((r) => r.status === "fulfilled").map((r) => r.value),
    [{ sub: "google-user-1", name: "Alex", email: "alex@example.test" }],
  );
  assert.equal(
    callbacks.find((r) => r.status === "rejected").reason.status,
    401,
  );
  assert.equal(google.mock.callCount(), 1);
  const cleared = clearGoogleChallenge(
    request({}),
    Response.json({}),
  ).headers.get("set-cookie");
  assert.match(cleared, /^__Host-applyspace_google=;/);
  assert.match(cleared, /Max-Age=0/);

  const signIn = async (profile) => {
    const next = await challenge();
    const token = await sign({ ...profile, nonce: next.nonce });
    const response = await handleApi(
      request({ credential: token }, next.cookie),
      env,
      null,
    );
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie();
    assert.ok(
      cookies.some((value) => value.startsWith("__Host-applyspace_google=;")),
    );
    const accountCookie = cookies.find((value) =>
      value.startsWith("__Host-applyspace_account="),
    );
    assert.ok(accountCookie);
    const session = await handleApi(
      new Request(origin + "/api/session", {
        headers: { cookie: accountCookie.split(";")[0] },
      }),
      env,
      null,
    );
    return session.json();
  };
  const first = await signIn({});
  assert.equal(first.signedIn, true);
  assert.equal(first.accountProvider, "google");
  assert.equal(first.profile.email, "alex@example.test");
  const renamed = await signIn({ email: "different@example.test" });
  assert.equal(renamed.workspaceKey, first.workspaceKey);
  const another = await signIn({
    sub: "another-subject",
    email: "different@example.test",
  });
  assert.notEqual(another.workspaceKey, first.workspaceKey);
});
