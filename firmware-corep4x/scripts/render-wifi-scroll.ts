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
    request() { return true; },
    textures() { return 0; },
  };
  return bridge;
}

const b = makeBridge();
(globalThis as Record<string, unknown>).pocketDevice = b;

const world = await bootBundle({
  js: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.js"),
  pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.pak"),
  viewport: { width: 480, height: 480, rasterDensity: 1 },
});

stepFrames(world, 45);
// Open Control Center
tap(world, 240, 33, 55);
// Open Wi-Fi List (10 APs from mock)
tap(world, 125, 135, 35);
saveShot(world, "06-wifi-list");

// Simulate smooth finger drag upward (scroll down to lower APs)
b.setNum("pointerX", 240);
b.setNum("pointerY", 390);
b.setNum("pointerDown", 1);
stepFrames(world, 2);
for (const y of [330, 260, 190, 120, 80]) {
  b.setNum("pointerY", y);
  b.setNum("pointerDown", 1);
  stepFrames(world, 2);
}
b.setNum("pointerDown", 0);
stepFrames(world, 45);
saveShot(world, "06b-wifi-list-scrolled");

// Wait past swipe guard and tap bottom visible AP ("Floor4-Public" is open, tap "Warehouse-WiFi" above it at y=280)
stepFrames(world, 20);
tap(world, 240, 280, 20);
saveShot(world, "07-wifi-keyboard");
console.log("WIFI SCROLL SCREENSHOTS OK");
