import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  createHash,
  randomUUID,
} from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
const digest = (t) => createHash("sha256").update(t).digest("hex");
const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "same-origin",
  "content-security-policy":
    "default-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const redirect = (url, cookie) =>
  new Response(null, {
    status: 303,
    headers: {
      location: url,
      "set-cookie": cookie,
      "cache-control": "no-store",
    },
  });
function page(body, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ApplySpace · Account</title><link rel="stylesheet" href="/styles.css"></head><body><main class="auth-wrap"><div class="brand">ApplySpace</div>${body}</main></body></html>`,
    { status, headers },
  );
}
function form(message = "") {
  return page(
    `<section class="panel"><h1>Open your workspace</h1><p class="muted">Local account on this computer</p><form class="form" method="post"><label>Username<input name="name" required autocomplete="username" minlength="2" maxlength="64"></label><label>Password<input name="password" type="password" required autocomplete="current-password" minlength="10" maxlength="128"></label>${message ? '<p role="alert" class="warning">' + message + "</p>" : ""}<div class="actions"><button class="btn primary" name="intent" value="login">Sign in</button><button class="btn" name="intent" value="register">Create account</button></div></form></section>`,
  );
}
export function localAccounts(sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS local_accounts(id TEXT PRIMARY KEY,name TEXT UNIQUE COLLATE NOCASE,salt TEXT,verifier TEXT);CREATE TABLE IF NOT EXISTS local_sessions(hash TEXT PRIMARY KEY,actor TEXT,expires INTEGER);",
  );
  const attempts = [];
  const cookie = (value, seconds) =>
    `applyspace_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
  const token = (req) =>
    (req.headers.get("cookie") || "")
      .split(";")
      .map((t) => t.trim())
      .find((t) => t.startsWith("applyspace_session="))
      ?.slice("applyspace_session=".length) || "";
  return {
    identity(req) {
      const row = sql
        .prepare(
          "SELECT a.id,a.name FROM local_sessions s JOIN local_accounts a ON a.id=s.actor WHERE s.hash=? AND s.expires>?",
        )
        .get(digest(token(req)), Date.now());
      return row ? { id: row.id, name: row.name, email: "" } : null;
    },
    async route(req) {
      const url = new URL(req.url);
      if (req.method === "GET")
        return url.pathname === "/account/logout"
          ? page(
              '<section class="panel"><h1>Sign out?</h1><form method="post"><button class="btn primary">Sign out</button> <a class="btn" href="/">Stay signed in</a></form></section>',
            )
          : form();
      if (req.method !== "POST" || req.headers.get("origin") !== url.origin)
        return new Response(null, { status: 403 });
      if (url.pathname === "/account/logout") {
        sql
          .prepare("DELETE FROM local_sessions WHERE hash=?")
          .run(digest(token(req)));
        return redirect("/", cookie("", 0));
      }
      if (
        req.headers.get("content-type")?.split(";")[0] !==
        "application/x-www-form-urlencoded"
      )
        return new Response(null, { status: 415 });
      const reader = req.body?.getReader();
      if (!reader) return new Response(null, { status: 400 });
      let length = 0;
      const parts = [];
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        length += r.value.length;
        if (length > 2048) {
          await reader.cancel();
          return new Response(null, { status: 413 });
        }
        parts.push(Buffer.from(r.value));
      }
      const values = new URLSearchParams(Buffer.concat(parts).toString());
      const name = (values.get("name") || "").trim(),
        pw = values.get("password") || "";
      if (
        !/^[\p{L}\p{N}_. -]{2,64}$/u.test(name) ||
        pw.length < 10 ||
        pw.length > 128
      )
        return form("Use a username and a password of at least 10 characters.");
      while (attempts.length && attempts[0] < Date.now() - 60000)
        attempts.shift();
      if (attempts.length >= 18)
        return page("<h1>Try again in a minute.</h1>", 429);
      attempts.push(Date.now());
      let account = sql
        .prepare("SELECT * FROM local_accounts WHERE name=?")
        .get(name);
      if (values.get("intent") === "register") {
        if (account) return form("Choose a different username, or sign in.");
        const salt = randomBytes(16).toString("hex"),
          verifier = (await derive(pw, salt, 64)).toString("hex");
        account = { id: randomUUID(), name, salt, verifier };
        const result = sql
          .prepare("INSERT OR IGNORE INTO local_accounts VALUES(?,?,?,?)")
          .run(account.id, name, salt, verifier);
        if (!result.changes)
          return form("Choose a different username, or sign in.");
      } else {
        const hash = await derive(
          pw,
          account?.salt || "invalid-local-account",
          64,
        );
        if (
          !account ||
          !timingSafeEqual(hash, Buffer.from(account.verifier, "hex"))
        )
          return form("Check your username and password.");
      }
      const t = randomBytes(32).toString("base64url"),
        seconds = 7 * 86400;
      sql
        .prepare("DELETE FROM local_sessions WHERE expires<=?")
        .run(Date.now());
      sql
        .prepare("INSERT INTO local_sessions VALUES(?,?,?)")
        .run(digest(t), account.id, Date.now() + seconds * 1000);
      return redirect("/", cookie(t, seconds));
    },
  };
}
