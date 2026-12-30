import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bootBundle, type BundleWorld } from "@pocketjs/framework/sim";
import { encodePNG } from "../node_modules/@pocketjs/framework/tools/png.ts";

const root = resolve(import.meta.dir, "..");
const outDir = resolve(root, ".pocket-build/previews");
mkdirSync(outDir, { recursive: true });

function saveShot(world: BundleWorld, name: string): void {
  const px = world.pixels("primary");
  const png = encodePNG(px.rgba, px.width, px.height);
  writeFileSync(resolve(outDir, `${name}.png`), png);
  console.log(`saved ${name}.png (${px.width}x${px.height}, ${png.length} bytes)`);
}

function stepFrames(world: BundleWorld, n: number, touches: { x: number; y: number }[] = []): void {
  for (let i = 0; i < n; i++) {
    const ok = world.step({ touches });
    if (!ok || world.failure) {
      throw new Error(`guest failure at frame ${world.frames}: ${world.failure?.message}\n${world.failure?.stack}`);
    }
  }
}

function tap(world: BundleWorld, x: number, y: number, settle = 40): void {
  stepFrames(world, 2, [{ x, y }]);
  stepFrames(world, settle, []);
}

function makeBridge() {
  const pendingNums: [string, number][] = [];
  const pendingTexts: [string, string][] = [];
  const requests: string[] = [];
  const bridge = {
    mode: "js" as const,
    setNum(name: string, v: number) { pendingNums.push([name, v]); },
    setText(name: string, v: string) { pendingTexts.push([name, v]); },
    sync(onNumber: (n: string, v: number) => void, onText: (n: string, v: string) => void) {
      const nums = pendingNums.splice(0, pendingNums.length);
      const texts = pendingTexts.splice(0, pendingTexts.length);
      for (const [k, v] of texts) onText(k, v);
      for (const [k, v] of nums) onNumber(k, v);
      return nums.length + texts.length;
    },
    request(cmd: string) { requests.push(cmd); return true; },
    textures() { return 0; },
    requests,
  };
  return bridge;
}

// --- Pass A: EXACT real CoreP4X first-boot unconfigured screen ---
{
  const b = makeBridge();
  (globalThis as Record<string, unknown>).pocketDevice = b;
  b.setText("wifiState", "unconfigured");
  b.setText("syncState", "offline");
  b.setText("bridgeHost", "192.168.1.20");
  b.setNum("hostAttached", 1);

  const w = await bootBundle({
    js: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.js"),
    pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.pak"),
    viewport: { width: 480, height: 480, rasterDensity: 1 },
  });
  stepFrames(w, 30);
  saveShot(w, "00-first-boot-unconfigured");
}

// --- Pass B: Mock-loaded UI states + pointer swipe Page 2 + Work View ---
{
  const b = makeBridge();
  (globalThis as Record<string, unknown>).pocketDevice = b;

  const world = await bootBundle({
    js: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.js"),
    pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.pak"),
    viewport: { width: 480, height: 480, rasterDensity: 1 },
  });

  // 1. Home page 1
  stepFrames(world, 60);
  saveShot(world, "01-home-page1");

  // 2. Home page 2 via pointer swipe left
  b.setNum("pointerX", 380);
  b.setNum("pointerY", 200);
  b.setNum("pointerDown", 1);
  stepFrames(world, 2);
  b.setNum("pointerX", 120);
  b.setNum("pointerDown", 1);
  stepFrames(world, 4);
  b.setNum("pointerDown", 0);
  stepFrames(world, 50);
  saveShot(world, "02-home-page2");

  // Wait past 220ms swipe guard before tapping cards/controls.
  Bun.sleepSync(260);

  // Swipe back to page 1
  b.setNum("pointerX", 100);
  b.setNum("pointerY", 200);
  b.setNum("pointerDown", 1);
  stepFrames(world, 2);
  b.setNum("pointerX", 380);
  b.setNum("pointerDown", 1);
  stepFrames(world, 4);
  b.setNum("pointerDown", 0);
  stepFrames(world, 50);
  Bun.sleepSync(260);

  // 3. Cursor detail
  tap(world, 122, 165, 45);
  saveShot(world, "03-detail-card");
  tap(world, 33, 34, 45);

  // 4. Today detail
  tap(world, 358, 371, 45);
  saveShot(world, "04-detail-today");
  tap(world, 33, 34, 45);

  // 5. Control Center
  tap(world, 240, 33, 55);
  saveShot(world, "05-control-center");

  // 6. Wi-Fi List
  tap(world, 125, 135, 30);
  saveShot(world, "06-wifi-list");

  // 7. Wi-Fi Keyboard with typed password + symbol layer
  tap(world, 240, 110, 20);
  tap(world, 30, 170, 4);
  tap(world, 76, 170, 4);
  tap(world, 122, 170, 4);
  tap(world, 168, 170, 4);
  tap(world, 56, 430, 4);
  tap(world, 30, 170, 4);
  tap(world, 76, 170, 4);
  tap(world, 122, 170, 4);
  stepFrames(world, 10);
  saveShot(world, "07-wifi-keyboard");

  // Close Wi-Fi -> Control Center -> Home
  tap(world, 30, 35, 10);
  tap(world, 30, 35, 10);
  tap(world, 430, 35, 45);

  // 8. Tuantuan Face Overlay
  tap(world, 52, 33, 55);
  saveShot(world, "08-tuantuan-face");
  tap(world, 240, 435, 40);

  // 9. Work View via pocketDevice bridge
  b.setText("workJson", JSON.stringify({
    tasks: [
      { id: "t1", agent: "Antigravity", icon: "agy", project: "m5", state: "running", seconds: 148, updated: 1798507078, lines: ["已执行 80 步", "正在构建固件"], events: [] },
      { id: "t2", agent: "Claude Code", icon: "claude", project: "docs", state: "waiting", seconds: 92, updated: 1798507070, lines: ["等待确认更新"], events: [] },
      { id: "t3", agent: "Cursor", icon: "cursor", project: "web", state: "failed", seconds: 64, updated: 1798507060, lines: ["预览连接超时"], events: [] },
    ],
    completed: [],
    unavailable: [],
    now: 1798507115,
  }));
  b.setNum("workRev", 1);
  stepFrames(world, 20);
  saveShot(world, "09-work-view");
}

console.log("ALL 10 SCREENSHOTS RENDERED OK");
