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

function hardDragUp(world: BundleWorld, b: ReturnType<typeof makeBridge>): void {
  b.setNum("pointerX", 240);
  b.setNum("pointerY", 420);
  b.setNum("pointerDown", 1);
  stepFrames(world, 2);
  for (const y of [340, 260, 180, 100, 80]) {
    b.setNum("pointerY", y);
    b.setNum("pointerDown", 1);
    stepFrames(world, 2);
  }
  b.setNum("pointerDown", 0);
  stepFrames(world, 55);
  Bun.sleepSync(260);
}

function swipePageLeft(world: BundleWorld, b: ReturnType<typeof makeBridge>): void {
  b.setNum("pointerX", 380);
  b.setNum("pointerY", 200);
  b.setNum("pointerDown", 1);
  stepFrames(world, 2);
  b.setNum("pointerX", 100);
  b.setNum("pointerDown", 1);
  stepFrames(world, 4);
  b.setNum("pointerDown", 0);
  stepFrames(world, 50);
  Bun.sleepSync(260);
}

const b = makeBridge();
(globalThis as Record<string, unknown>).pocketDevice = b;

const world = await bootBundle({
  js: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.js"),
  pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.pak"),
  viewport: { width: 480, height: 480, rasterDensity: 1 },
});
stepFrames(world, 50);

// 1. Cursor detail top & hard-scrolled bottom
tap(world, 122, 165, 45);
saveShot(world, "detail-cursor-top");
hardDragUp(world, b);
saveShot(world, "detail-cursor-bottom");
tap(world, 33, 34, 45);

// 2. ChatGPT detail after aggressive upward drag (must stay pinned at top!)
tap(world, 358, 165, 45);
hardDragUp(world, b);
saveShot(world, "detail-chatgpt-dragged");
tap(world, 33, 34, 45);

// 3. Antigravity detail top & bottom
tap(world, 122, 371, 45);
saveShot(world, "detail-agy-top");
hardDragUp(world, b);
saveShot(world, "detail-agy-bottom");
tap(world, 33, 34, 45);

// 4. Today detail after aggressive upward drag (all 10 rows fit on 1 screen!)
tap(world, 358, 371, 45);
hardDragUp(world, b);
saveShot(world, "detail-today-dragged");
tap(world, 33, 34, 45);

// 5. DeepSeek balance detail after drag (Page 2 top-left)
swipePageLeft(world, b);
tap(world, 122, 165, 45);
hardDragUp(world, b);
saveShot(world, "detail-deepseek-dragged");
tap(world, 33, 34, 45);

// 6. Live single-task Antigravity WorkView
b.setText("workJson", JSON.stringify({
  tasks: [
    {
      id: "537cbc815dd42f5c",
      agent: "Antigravity",
      icon: "agy",
      project: "m5",
      state: "running",
      seconds: 43,
      updated: 1798511467,
      lines: ["已执行 783 步", "正在处理任务"],
      events: [
        [1798511442, "已收到任务"],
        [1798511467, "正在处理任务"],
      ],
    },
  ],
  completed: [],
  unavailable: [],
  now: 1798511485,
}));
b.setNum("workRev", 1);
stepFrames(world, 25);
saveShot(world, "work-single");

// 7. Tap task card -> Work Task Detail
tap(world, 240, 160, 45);
saveShot(world, "detail-work");
tap(world, 33, 34, 45);

// 8. Tap 查看额度 -> Home TopBar shows 工作台 20s return pill
tap(world, 420, 33, 20);
saveShot(world, "work-home-return-pill");

// 9. Return to WorkView via return pill, then test 3-task layout
tap(world, 410, 33, 20);
b.setText("workJson", JSON.stringify({
  tasks: [
    { id: "t1", agent: "Antigravity", icon: "agy", project: "m5", state: "running", seconds: 148, updated: 1798511467, lines: ["已执行 80 步", "正在构建固件"], events: [[1798511400, "已收到任务"], [1798511467, "正在构建固件"]] },
    { id: "t2", agent: "Claude Code", icon: "claude", project: "docs", state: "waiting", seconds: 92, updated: 1798511460, lines: ["已暂停等待", "等待确认操作"], events: [[1798511410, "等待确认操作"]] },
    { id: "t3", agent: "Cursor", icon: "cursor", project: "web", state: "failed", seconds: 64, updated: 1798511450, lines: ["端口 8747 异常", "预览连接超时"], events: [[1798511450, "预览连接超时"]] },
  ],
  completed: [],
  unavailable: [],
  now: 1798511485,
}));
b.setNum("workRev", 2);
stepFrames(world, 25);
saveShot(world, "work-multi");

console.log("ALL DETAIL & WORK SCREENSHOTS RENDERED OK");
