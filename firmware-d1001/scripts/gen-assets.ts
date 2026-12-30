import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { decodePng } from "../node_modules/@pocketjs/framework/framework/compiler/pak.ts";
import { encodePNG } from "../node_modules/@pocketjs/framework/tools/png.ts";

const root = resolve(import.meta.dir, "..");
const outDir = resolve(root, "assets");
const tmpDir = resolve(root, ".pocket-build/asset-gen");
mkdirSync(outDir, { recursive: true });
mkdirSync(tmpDir, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ORIG_WEB = resolve(root, "../bridge/web");

const ICONS_JS = readFileSync(resolve(ORIG_WEB, "icons.js"), "utf8");
const MASCOT_B64 = readFileSync(resolve(ORIG_WEB, "tuantuan.png")).toString("base64");

interface IconSpec {
  file: string;
  glyph: string;
  color: string;
  size: number;
}

// Pre-size every glyph to its exact on-screen pixel size inside a 32x32 cell
// so ESP32-P4 PPA executes 1:1 unscaled ppa_do_blend blits without CPU scaling.
const ICON_SPECS: IconSpec[] = [
  // Brand icons
  { file: "ico-cursor.png", glyph: "cursor", color: "#f9f9ff", size: 28 },
  { file: "ico-gpt.png", glyph: "gpt", color: "#77edc6", size: 28 },
  { file: "ico-agy.png", glyph: "agy", color: "#f9f9ff", size: 28 },
  { file: "ico-deep.png", glyph: "deep", color: "#8ccdff", size: 28 },
  { file: "ico-kiro.png", glyph: "kiro", color: "#c8b0ff", size: 28 },
  { file: "ico-cc.png", glyph: "cc", color: "#dbbaff", size: 28 },
  { file: "ico-token.png", glyph: "token", color: "#0b3838", size: 25 },
  { file: "ico-token-light.png", glyph: "token", color: "#f9f9ff", size: 26 },
  { file: "ico-claude.png", glyph: "claude", color: "#ff9979", size: 24 },
  // UI icons
  { file: "ico-wifi.png", glyph: "wifi", color: "#7defc3", size: 22 },
  { file: "ico-wifi-warn.png", glyph: "wifi", color: "#ffbd73", size: 22 },
  { file: "ico-wifi-dark.png", glyph: "wifi", color: "#162c48", size: 30 },
  { file: "ico-refresh-dark.png", glyph: "refresh", color: "#0b3838", size: 30 },
  { file: "ico-refresh-warn.png", glyph: "refresh", color: "#ffbd73", size: 22 },
  { file: "ico-aim.png", glyph: "aim", color: "#cdbdff", size: 30 },
  { file: "ico-spectrum.png", glyph: "__spectrum__", color: "#ffffff", size: 30 },
  { file: "ico-down.png", glyph: "down", color: "#c0c4de", size: 24 },
  { file: "ico-down-lilac.png", glyph: "down", color: "#cdbdff", size: 18 },
  { file: "ico-back.png", glyph: "back", color: "#f9f9ff", size: 26 },
  { file: "ico-right.png", glyph: "right", color: "#c0c4de", size: 20 },
  { file: "ico-right-dark.png", glyph: "right", color: "#162c48", size: 20 },
  { file: "ico-clock.png", glyph: "clock", color: "#c0c4de", size: 18 },
  { file: "ico-sun.png", glyph: "sun", color: "#000000", size: 28 },
  { file: "ico-sun-light.png", glyph: "sun", color: "#f9f9ff", size: 28 },
  { file: "ico-speaker.png", glyph: "speaker", color: "#000000", size: 28 },
  { file: "ico-silent.png", glyph: "silent", color: "#f9f9ff", size: 28 },
  { file: "ico-running.png", glyph: "running", color: "#7defc3", size: 20 },
  { file: "ico-waiting.png", glyph: "waiting", color: "#ffbd73", size: 20 },
  { file: "ico-failed.png", glyph: "failed", color: "#ffa3ac", size: 20 },
  { file: "ico-done.png", glyph: "done", color: "#cdbdff", size: 20 },
];

const CELL = 32;
const COLS = 8;
const ROWS = Math.ceil(ICON_SPECS.length / COLS);
const SHEET_W = COLS * CELL;
// Reserve 64px band for 128x64 mascot (75x50 art at 0,0) and 128px band for ring-track.
const SHEET_H = ROWS * CELL + 64 + 128;
const MASCOT_Y = ROWS * CELL;
const RING_Y = MASCOT_Y + 64;

const cellsHtml = ICON_SPECS.map((spec, idx) => {
  const x = (idx % COLS) * CELL;
  const y = Math.floor(idx / COLS) * CELL;
  if (spec.glyph === "__spectrum__") {
    return `<div class="cell" style="left:${x}px;top:${y}px"><div class="spectrum" style="width:${spec.size}px;height:${spec.size}px"></div></div>`;
  }
  return `<div class="cell" data-glyph="${spec.glyph}" data-size="${spec.size}" style="left:${x}px;top:${y}px;color:${spec.color}"></div>`;
}).join("\n");

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${SHEET_W}px;
    height: ${SHEET_H}px;
    background: transparent !important;
    overflow: hidden;
  }
  .cell {
    position: absolute;
    width: ${CELL}px;
    height: ${CELL}px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .cell svg {
    overflow: visible;
    display: block;
  }
  .spectrum {
    border-radius: 50%;
    background: conic-gradient(#ff8078,#ffdb81,#90fca7,#54e5ea,#9baffc,#dc87ff,#ff8078);
    -webkit-mask-image: radial-gradient(circle, transparent 0 7.5px, #000 8px 100%);
    mask-image: radial-gradient(circle, transparent 0 7.5px, #000 8px 100%);
  }
  .mascot {
    position: absolute;
    left: 0;
    top: ${MASCOT_Y}px;
    width: 75px;
    height: 50px;
    display: block;
  }
  .ring-track {
    position: absolute;
    left: 14px;
    top: ${RING_Y + 14}px;
    width: 100px;
    height: 100px;
    display: block;
  }
</style>
</head>
<body>
${cellsHtml}
<img class="mascot" src="data:image/png;base64,${MASCOT_B64}" />
<svg class="ring-track" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="45.5" fill="none" stroke="#444966" stroke-width="9" />
</svg>
<script>
${ICONS_JS}
for (const el of document.querySelectorAll('[data-glyph]')) {
  el.innerHTML = icon(el.dataset.glyph);
  const svg = el.querySelector('svg');
  const s = el.dataset.size + 'px';
  svg.style.width = s;
  svg.style.height = s;
}
</script>
</body>
</html>`;

const htmlPath = resolve(tmpDir, "sheet.html");
const sheetPath = resolve(tmpDir, "sheet.png");
writeFileSync(htmlPath, html);

const proc = Bun.spawnSync([
  CHROME,
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--force-device-scale-factor=1",
  "--default-background-color=00000000",
  `--window-size=${SHEET_W},${SHEET_H}`,
  `--screenshot=${sheetPath}`,
  `file://${htmlPath}`,
], { stderr: "pipe", stdout: "pipe" });

if (proc.exitCode !== 0) {
  throw new Error(`Chrome failed (${proc.exitCode}): ${proc.stderr.toString()}`);
}

const sheet = decodePng(new Uint8Array(readFileSync(sheetPath)));
if (sheet.width !== SHEET_W || sheet.height !== SHEET_H) {
  throw new Error(`Unexpected sheet size ${sheet.width}x${sheet.height}, expected ${SHEET_W}x${SHEET_H}`);
}

function cropRgba(src: Uint8Array, srcW: number, x0: number, y0: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * srcW + x0) * 4;
    out.set(src.subarray(from, from + w * 4), y * w * 4);
  }
  return out;
}

function hasVisibleAlpha(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 20) return true;
  }
  return false;
}

for (let i = 0; i < ICON_SPECS.length; i++) {
  const spec = ICON_SPECS[i];
  const x0 = (i % COLS) * CELL;
  const y0 = Math.floor(i / COLS) * CELL;
  const rgba = cropRgba(sheet.rgba, sheet.width, x0, y0, CELL, CELL);
  if (!hasVisibleAlpha(rgba)) {
    throw new Error(`Icon ${spec.file} is blank!`);
  }
  writeFileSync(resolve(outDir, spec.file), encodePNG(rgba, CELL, CELL));
}

const mascotRgba = cropRgba(sheet.rgba, sheet.width, 0, MASCOT_Y, 128, 64);
if (!hasVisibleAlpha(mascotRgba)) {
  throw new Error("mascot.png is blank!");
}
writeFileSync(resolve(outDir, "mascot.png"), encodePNG(mascotRgba, 128, 64));

const ringRgba = cropRgba(sheet.rgba, sheet.width, 0, RING_Y, 128, 128);
if (!hasVisibleAlpha(ringRgba)) {
  throw new Error("ring-track.png is blank!");
}
writeFileSync(resolve(outDir, "ring-track.png"), encodePNG(ringRgba, 128, 128));

console.log(`Generated ${ICON_SPECS.length} icons (32x32 RGBA8) + mascot.png (128x64) + ring-track.png (128x128) in assets/`);
