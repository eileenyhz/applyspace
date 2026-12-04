import {
  ZipReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
} from "@zip.js/zip.js/index-native.js";
import { Parser } from "htmlparser2";

export const docxMime =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const mainType = docxMime + ".main+xml";
async function readPart(entry, limit) {
  if (!entry || entry.encrypted || entry.uncompressedSize > limit)
    throw new Error("Invalid Word document part");
  const bytes = await entry.getData(new Uint8ArrayWriter(), {
    checkSignature: true,
    useWebWorkers: false,
    onprogress(size) {
      if (size > limit)
        throw new Error("Word document part exceeds the size limit");
    },
  });
  return new TextDecoder().decode(bytes);
}

// Read only the document body; embedded objects and external relationships are never loaded.
export async function readDocx(bytes) {
  const zip = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
  });
  try {
    let manifest,
      body,
      count = 0;
    for await (const entry of zip.getEntriesGenerator()) {
      if (++count > 4096)
        throw new Error("Too many parts in the Word document");
      if (entry.filename === "[Content_Types].xml") manifest = entry;
      if (entry.filename === "word/document.xml") body = entry;
    }
    let valid = false;
    new Parser(
      {
        onopentag(name, attrs) {
          if (
            name.split(":").pop() === "Override" &&
            attrs.PartName === "/word/document.xml" &&
            attrs.ContentType === mainType
          )
            valid = true;
        },
      },
      { xmlMode: true },
    ).end(await readPart(manifest, 256 * 1024));
    if (!valid) throw new Error("Expected a DOCX document");
    let inText = false,
      documentRoot = false;
    const parts = [];
    new Parser(
      {
        onopentag(name) {
          const tag = name.split(":").pop();
          if (tag === "document") documentRoot = true;
          if (tag === "t") inText = true;
          if (tag === "tab") parts.push("\t");
          if (tag === "br" || tag === "cr") parts.push("\n");
        },
        ontext(s) {
          if (inText) parts.push(s);
        },
        onclosetag(name) {
          const tag = name.split(":").pop();
          if (tag === "t") inText = false;
          if (tag === "p") parts.push("\n");
        },
      },
      { xmlMode: true },
    ).end(await readPart(body, 4 * 1024 * 1024));
    if (!documentRoot) throw new Error("Missing Word document body");
    return parts.join("").trim();
  } finally {
    await zip.close();
  }
}
