import { handleApi } from "./api.js";
import { publicIdentity } from "./common.js";
import assets from "applyspace:assets";

export async function handleRequest(req, env, identity, auth) {
  const path = new URL(req.url).pathname;
  if (path.startsWith("/api/")) return handleApi(req, env, identity, auth);
  if (!["GET", "HEAD"].includes(req.method))
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const asset = assets[path === "/" ? "/index.html" : path];
  if (!asset || !Array.isArray(asset))
    return new Response("Page not found", { status: 404 });
  const [type, body, etag] = asset,
    headers = {
      "content-type": type,
      etag: etag,
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "content-security-policy":
        "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
    };
  if (req.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers });
  const bytes =
    req.method === "HEAD"
      ? null
      : Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
  return new Response(bytes, { headers });
}

// This entry point runs behind Sites dispatch, which supplies the verified user.
// The standalone loopback server calls handleRequest with its own verified session.
export default {
  fetch(req, env) {
    return handleRequest(req, env, publicIdentity(req));
  },
};
