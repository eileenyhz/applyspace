import { build } from "esbuild";
import {
  readFile,
  mkdir,
  writeFile,
  readdir,
  rm,
  realpath,
  lstat,
} from "node:fs/promises";
import { join, resolve, dirname, basename } from "node:path";
import { createHash } from "node:crypto";

const root = resolve(import.meta.dirname, "..");
const assets = {};
function asset(url, mime, bytes) {
  const data = Buffer.from(bytes);
  const digest = createHash("sha256").update(data).digest("hex").slice(0, 24);
  assets[url] = [mime, data.toString("base64"), '"' + digest + '"'];
}
const app = await build({
  entryPoints: [join(root, "src/app.js")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  external: ["/pack-pdf.js"],
  write: false,
});
asset("/app.js", "text/javascript; charset=utf-8", app.outputFiles[0].contents);
const pdfClient = await build({
  entryPoints: [join(root, "src/pack-pdf.js")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  write: false,
});
asset("/pack-pdf.js", "text/javascript; charset=utf-8", pdfClient.outputFiles[0].contents);
asset(
  "/index.html",
  "text/html; charset=utf-8",
  await readFile(join(root, "index.html")),
);
asset(
  "/styles.css",
  "text/css; charset=utf-8",
  await readFile(join(root, "styles.css")),
);
for (const name of await readdir(join(root, "assets/fonts"))) {
  if (name.endsWith(".ttf"))
    asset(
      "/assets/fonts/" + name,
      "font/ttf",
      await readFile(join(root, "assets/fonts", name)),
    );
}
const outputDir = join(root, "dist");
try {
  const target = await realpath(outputDir);
  if (
    (await lstat(outputDir)).isSymbolicLink() ||
    dirname(target) !== (await realpath(root)) ||
    basename(target) !== "dist"
  )
    throw new Error("Unexpected build output directory.");
  await rm(outputDir, { recursive: true });
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const out = join(outputDir, "server");
await mkdir(out, { recursive: true });
await build({
  entryPoints: [join(root, "server/worker.js")],
  outfile: join(out, "index.js"),
  format: "esm",
  bundle: true,
  platform: "browser",
  target: "es2022",
  plugins: [
    {
      name: "public-assets",
      setup(plugin) {
        plugin.onResolve({ filter: /^applyspace:assets$/ }, () => ({
          path: "public",
          namespace: "applyspace",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "applyspace" }, () => ({
          contents: JSON.stringify(assets),
          loader: "json",
        }));
      },
    },
  ],
});
await mkdir(join(root, "dist/.openai"), { recursive: true });
await writeFile(
  join(root, "dist/.openai/hosting.json"),
  await readFile(join(root, ".openai/hosting.json")),
);
console.log("Built ApplySpace web client and server.");
