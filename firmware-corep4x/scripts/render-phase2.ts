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

function tap(world: BundleWorld, x: number, y: number, settle = 35): void {
  stepFrames(world, 2, [{ x, y }]);
  stepFrames(world, settle, []);
}

function makeBridge() {
  const pendingNums: [string, number][] = [];
  const pendingTexts: [string, string][] = [];
  return {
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
    request() { return true; },
    textures() { return 0; },
  };
}

const b = makeBridge();
(globalThis as Record<string, unknown>).pocketDevice = b;

const world = await bootBundle({
  js: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.js"),
  pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.pak"),
  viewport: { width: 480, height: 480, rasterDensity: 1 },
});
stepFrames(world, 45);

// 1. Open Control Center (tap top center chevron at x=240, y=33)
tap(world, 240, 33, 45);
saveShot(world, "phase2-control-center");

// 2. Open Light Picker (机身灯效 tile at x=355, y=250)
tap(world, 355, 250, 25);
saveShot(world, "phase2-light-picker-g0");

// 3. Switch to 互动 tab (x=240, y=91)
tap(world, 240, 91, 20);
saveShot(world, "phase2-light-picker-g1");

// 4. Switch to 日常 tab (x=390, y=91) & select 薄荷常亮 (x=125, y=268)
tap(world, 390, 91, 20);
tap(world, 125, 268, 20);
saveShot(world, "phase2-light-picker-g2");

// 5. Apply light mode (x=308, y=426) -> back to Control Center showing 薄荷常亮
tap(world, 308, 426, 25);
saveShot(world, "phase2-control-center-after-light");

// 6. Open Servo Calibration (舵机校准 tile at x=125, y=250)
tap(world, 125, 250, 25);
saveShot(world, "phase2-servo-intro");

// 7. Tap 开始校准 (x=240, y=330) -> aligning state
tap(world, 240, 330, 20);
// Inject retry hint so we inspect warning banner layout too.
b.setText("alignStatus", "retry");
stepFrames(world, 15);
saveShot(world, "phase2-servo-align");

// 8. Tap 保存正中位置 (x=240, y=330) -> done state
tap(world, 240, 330, 20);
saveShot(world, "phase2-servo-done");

console.log("ALL PHASE 2 SCREENSHOTS RENDERED OK");
