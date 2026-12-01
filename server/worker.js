import { handleApi } from "./api.js";
import { publicIdentity } from "./common.js";
import { googleClientId } from "./google-auth.js";
import assets from "applyspace:assets";

function pageSecurity(google) {
  const gsi = "https://accounts.google.com/gsi/";
  const policy = [
    "default-src 'self'",
    "script-src 'self'" + (google ? " " + gsi + "client" : ""),
    "style-src 'self'" + (google ? " " + gsi + "style" : ""),
    "connect-src 'self'" + (google ? " " + gsi : ""),
    "frame-src 'self'" + (google ? " " + gsi : ""),
    "font-src 'self'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ];
  return {
    "content-security-policy": policy.join("; "),
    "referrer-policy": google ? "strict-origin-when-cross-origin" : "same-origin",
    ...(google ? { "cross-origin-opener-policy": "same-origin-allow-popups" } : {}),
  };
}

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
      ...pageSecurity(!!googleClientId(env) && type.startsWith("text/html")),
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
