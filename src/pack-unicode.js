import {
  beginText,
  endText,
  PDFHexString,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from "pdf-lib";

const FAMILY = 'Arial, "Noto Sans", sans-serif';
const SCALE = 3;
const hex = (number, length) => number.toString(16).padStart(length, "0");
const rtlRuns = /([\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1eeff}]+)/u;

function utf16Hex(character) {
  let encoded = "";
  for (let i = 0; i < character.length; i++) {
    encoded += hex(character.charCodeAt(i), 4);
  }
  return encoded;
}

// Map each one-byte glyph code to the original UTF-16BE character for
// selection, copying and document readers, including non-BMP characters.
function unicodeMap(glyphs) {
  const lines = [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /ApplySpaceUnicode def /CMapType 2 def",
    "1 begincodespacerange <00> <ff> endcodespacerange",
  ];
  for (let i = 0; i < glyphs.length; i += 100) {
    const chunk = glyphs.slice(i, i + 100);
    lines.push(chunk.length + " beginbfchar");
    for (const { code, character } of chunk) {
      lines.push("<" + hex(code, 2) + "> <" + utf16Hex(character) + ">");
    }
    lines.push("endbfchar");
  }
  lines.push("endcmap CMapName currentdict /CMap defineresource pop end end");
  return lines.join("\n");
}

function inReadingLayout(text, size) {
  // PDF readers reconstruct bidi order from visually ordered glyphs. Let the
  // same browser that painted the line place mixed RTL, numbers and LTR runs.
  const line = document.createElement("span");
  line.setAttribute("aria-hidden", "true");
  line.dir = "rtl";
  line.style.position = "fixed";
  line.style.whiteSpace = "pre";
  line.style.visibility = "hidden";
  line.style.font = size + "px " + FAMILY;
  const node = document.createTextNode(text);
  line.append(node);
  document.body.append(line);
  try {
    const range = document.createRange();
    let offset = 0;
    const glyphs = Array.from(text, (character) => {
      range.setStart(node, offset);
      offset += character.length;
      range.setEnd(node, offset);
      return { character, left: range.getBoundingClientRect().left };
    });
    return glyphs.sort((a, b) => a.left - b.left).map((g) => g.character).join("");
  } finally {
    line.remove();
  }
}

export function createUnicodeWriter(pdf) {
  let measureContext;
  const fonts = [];
  const scripts = [
    { characters: new Map(), lastFont: null },
    { characters: new Map(), lastFont: null },
  ];
  const context = pdf.context;

  function measure(text, size) {
    measureContext ??= document.createElement("canvas").getContext("2d");
    measureContext.font = size + "px " + FAMILY;
    return measureContext.measureText(text).width;
  }

  function glyphFor(character, script) {
    if (script.characters.has(character)) return script.characters.get(character);
    let font = script.lastFont;
    if (!font || font.glyphs.length === 255) {
      font = { ref: context.nextRef(), glyphs: [], resource: PDFName.of("PackUnicode" + fonts.length) };
      fonts.push(font);
      script.lastFont = font;
    }
    const glyph = {
      character,
      code: font.glyphs.length + 1,
      width: Math.round(measure(character, 100) * 10),
      font,
    };
    font.glyphs.push(glyph);
    script.characters.set(character, glyph);
    return glyph;
  }

  function selectableRun(page, text, x, y, size, script) {
    const operators = [
      pushGraphicsState(),
      beginText(),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setTextMatrix(1, 0, 0, 1, x, y),
    ];
    let font;
    let run = "";
    for (const character of text) {
      const glyph = glyphFor(character, script);
      if (glyph.font !== font) {
        if (run) operators.push(showText(PDFHexString.of(run)));
        run = "";
        font = glyph.font;
        page.node.setFontDictionary(font.resource, font.ref);
        operators.push(setFontAndSize(font.resource, size));
      }
      run += hex(glyph.code, 2);
    }
    if (run) operators.push(showText(PDFHexString.of(run)));
    page.pushOperators(...operators, endText(), popGraphicsState());
  }

  async function draw(page, text, { x, y, size, color }) {
    if (!text) return;
    measure(text, size);
    const bounds = measureContext.measureText(text);
    const left = Math.max(0, bounds.actualBoundingBoxLeft) + 1;
    const baseline = Math.max(size, bounds.actualBoundingBoxAscent) + 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil((left + Math.max(bounds.width, bounds.actualBoundingBoxRight) + 1) * SCALE);
    canvas.height = Math.ceil((baseline + bounds.actualBoundingBoxDescent + 1) * SCALE);
    const brush = canvas.getContext("2d");
    brush.scale(SCALE, SCALE);
    brush.font = size + "px " + FAMILY;
    brush.textAlign = "left";
    brush.textBaseline = "alphabetic";
    brush.direction = "ltr";
    if (color) {
      const channels = [color.red, color.green, color.blue].map((n) => Math.round(n * 255));
      brush.fillStyle = "rgb(" + channels.join(",") + ")";
    }
    // The local browser shapes each complete line, preserving joined scripts
    // and system fallback fonts. No page text or font request leaves the device.
    brush.fillText(text, left, baseline);
    const image = await pdf.embedPng(canvas.toDataURL("image/png"));
    const height = canvas.height / SCALE;
    page.drawImage(image, { x: x - left, y: y + baseline - height, width: canvas.width / SCALE, height });
    // Keep each directional run in a separate PDF font, so readers can
    // reconstruct the logical order without reordering surrounding labels.
    let position = x;
    for (const [index, run] of text.split(rtlRuns).entries()) {
      if (!run) continue;
      const rtl = index % 2;
      selectableRun(page, rtl ? inReadingLayout(run, size) : run, position, y, size, scripts[rtl]);
      position += measure(run, size);
    }
  }

  function finish() {
    const blankOutlines = new Map();
    for (const { glyphs, ref } of fonts) {
      const differences = [1];
      const procedures = {};
      for (const { code, width } of glyphs) {
        const name = "g" + code;
        differences.push(name);
        if (!blankOutlines.has(width)) {
          blankOutlines.set(width, context.register(context.stream(width + " 0 d0")));
        }
        procedures[name] = blankOutlines.get(width);
      }
      context.assign(ref, context.obj({
        Type: "Font",
        Subtype: "Type3",
        FontBBox: [0, -300, 2000, 1100],
        FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        FirstChar: 1,
        LastChar: glyphs.length,
        Widths: glyphs.map((g) => g.width),
        CharProcs: procedures,
        Encoding: { Type: "Encoding", Differences: differences },
        Resources: {},
        ToUnicode: context.register(context.flateStream(unicodeMap(glyphs))),
      }));
    }
  }

  return { measure, draw, finish };
}
