import { createServer } from "node:http";
import { Readable } from "node:stream";
import { resolve, join } from "node:path";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { openLocalStorage } from "./local-storage.mjs";
import { localAccounts } from "./local-account.mjs";

const root = resolve(import.meta.dirname, ".."),
  built = join(root, "dist/server/index.js");
if (!existsSync(built)) await import("./build.mjs");
const { handleRequest } = await import(pathToFileURL(built));
const store = openLocalStorage(
  resolve(process.env.APPLYSPACE_DATA_DIR || join(root, ".applyspace-data")),
);
const accounts = localAccounts(store.sql);
const port = Number(process.env.PORT || 4173),
  host = "127.0.0.1";
const env = {
  DB: store.DB,
  BUCKET: store.BUCKET,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  OPENAI_MODEL: process.env.OPENAI_MODEL,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
};
const server = createServer(async (incoming, out) => {
  try {
    if (
      ![host + ":" + port, "localhost:" + port].includes(incoming.headers.host)
    ) {
      out.writeHead(403).end();
      return;
    }
    const base = "http://" + incoming.headers.host;
    const url = new URL(incoming.url, base);
    if (url.origin !== base) {
      out.writeHead(400).end();
      return;
    }
    const method = incoming.method;
    const req = new Request(url, {
      method,
      headers: incoming.headers,
      body: ["GET", "HEAD"].includes(method)
        ? undefined
        : Readable.toWeb(incoming),
      duplex: "half",
    });
    const response = ["/account/login", "/account/logout"].includes(
      url.pathname,
    )
      ? await accounts.route(req)
      : await handleRequest(req, env, accounts.identity(req), {
          local: true,
          signIn: "/account/login",
          signOut: "/account/logout",
        });
    const headers = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) headers["set-cookie"] = cookies;
    out.writeHead(response.status, headers);
    if (response.body) Readable.fromWeb(response.body).pipe(out);
    else out.end();
  } catch {
    if (!out.headersSent) out.writeHead(500);
    out.end("Request could not be completed.");
  }
});
server.listen(port, host, () =>
  console.log(`ApplySpace listening on http://${host}:${port}/`),
);
const shutdown = () =>
  server.close(() => {
    store.close();
    process.exit(0);
  });
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
