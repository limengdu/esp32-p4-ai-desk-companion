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

const pendingNums: [string, number][] = [];
const pendingTexts: [string, string][] = [];
(globalThis as Record<string, unknown>).pocketDevice = {
  mode: "js" as const,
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

const world = await bootBundle({
  js: resolve(root, "dist/runtime/.application/compiler/tuantuan-d1001.js"),
  pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-d1001.pak"),
  viewport: { width: 640, height: 400, rasterDensity: 2 },
});

// Push rich live-like quotas where BOTH Antigravity pools have active 5h countdowns.
pendingTexts.push(["quotasJson", JSON.stringify({
  status: "live",
  syncedAt: "2026-12-29T06:30:25+00:00",
  servedAt: "2026-12-29T14:30:25+08:00",
  cards: [
    {
      id: "cursor-live", provider: "cursor", name: "Cursor", plan: "Ultra", kind: "subscription",
      windows: [
        { name: "Cursor Models", remaining: 99.6, used: 0.4, resetsAt: "2027-01-02T06:42:22+00:00", aside: false, pool: "" },
        { name: "Other Models", remaining: 24.4, used: 75.6, resetsAt: "2027-01-02T06:42:22+00:00", aside: false, pool: "" },
        { name: "Grok Bot", remaining: 99.4, used: 0.6, resetsAt: "2026-12-31T01:33:17+00:00", aside: true, pool: "" },
        { name: "Total", remaining: 93.2, used: 6.8, resetsAt: "2027-01-02T06:42:22+00:00", aside: true, pool: "" },
      ],
      balances: [], readAt: "2026-12-29T14:30:20+08:00", readError: false, resets: null,
    },
    {
      id: "codex-live", provider: "codex", name: "ChatGPT", plan: "Plus", kind: "subscription",
      windows: [
        { name: "30 days", remaining: 98, used: 2, resetsAt: "2027-01-22T15:13:48+08:00", aside: false, pool: "" },
      ],
      balances: [], readAt: "2026-12-29T14:30:20+08:00", readError: false, resets: 2,
    },
    {
      id: "agy-live", provider: "agy-cli", name: "Antigravity", plan: "Google AI Ultra", kind: "subscription",
      windows: [
        { name: "Gemini · 7 days", remaining: 92.2, used: 7.8, resetsAt: "2027-01-04T02:05:12+00:00", aside: true, pool: "Gemini" },
        { name: "Gemini · 5 hours", remaining: 97.0, used: 3.0, resetsAt: "2026-12-29T11:08:08+00:00", aside: true, pool: "Gemini" },
        { name: "Claude & GPT · 7 days", remaining: 61.3, used: 38.7, resetsAt: "2026-12-30T07:56:30+00:00", aside: true, pool: "Claude & GPT" },
        { name: "Claude & GPT · 5 hours", remaining: 84.5, used: 15.5, resetsAt: "2026-12-29T10:15:00+00:00", aside: true, pool: "Claude & GPT" },
      ],
      balances: [], readAt: "2026-12-29T06:30:20+00:00", readError: false, resets: null,
    },
    {
      id: "deepseek-live", provider: "deepseek", name: "DeepSeek", plan: "", kind: "balance",
      windows: [], balances: [{ name: "Balance", amount: 101.89, unit: "$", display: "$101.89" }],
      readAt: "2026-12-29T14:28:00+08:00", lastServedAt: "2026-12-08T07:09:59+00:00", readError: false, resets: null,
    },
    {
      id: "ccmax-live", provider: "ccmax", name: "ccmax反代", plan: "", kind: "balance",
      windows: [], balances: [{ name: "Balance", amount: 130.08, unit: "$", display: "$130.08" }],
      readAt: "2026-12-29T14:29:00+08:00", lastServedAt: null, readError: false, resets: null,
    },
  ],
  todayUsage: {
    day: "2026-12-29", costCurrency: "USD", input: 150620, output: 15923,
    cacheRead: 1518998, cacheWrite: 0, requests: 15, errors: 0, unpriced: 0,
    tokens: 1685541, cost: 0.92, cacheHitRate: 90.98,
  },
})]);
pendingTexts.push(["syncState", "live"]);
pendingTexts.push(["wifiState", "online"]);
pendingTexts.push(["wifiSsid", "Studio-2.4G"]);
pendingTexts.push(["wifiIp", "192.168.1.42"]);
pendingNums.push(["quotasRev", 1]);
stepFrames(world, 50);

// 1. Home 6-card widescreen Bento grid
saveShot(world, "d1001-home");

// 2. Cursor Detail
tap(world, 110, 120, 40);
saveShot(world, "d1001-detail-cursor");
tap(world, 32, 25, 40);

// 3. Today Token 2-col Detail
tap(world, 520, 300, 40);
saveShot(world, "d1001-detail-today");
tap(world, 32, 25, 40);

// 4. Control Center
tap(world, 320, 24, 40);
saveShot(world, "d1001-control-center");

// 5. Wi-Fi 2-column AP list
tap(world, 116, 115, 25);
saveShot(world, "d1001-wifi-list");

// 6. Wi-Fi wide touch keyboard
tap(world, 160, 90, 25);
saveShot(world, "d1001-wifi-keyboard");
tap(world, 38, 24, 15);
tap(world, 38, 24, 15);
tap(world, 590, 28, 35);

// 7. Tuantuan Face overlay
tap(world, 40, 24, 35);
saveShot(world, "d1001-face");
tap(world, 320, 340, 35);

// 8. Single-task widescreen split WorkView
pendingTexts.push(["workJson", JSON.stringify({
  tasks: [{
    id: "t1", agent: "Antigravity", icon: "agy", project: "d1001", state: "running",
    seconds: 148, updated: 1798525825,
    lines: ["已执行 42 步", "正在编译固件"],
    events: [
      [1798525700, "已收到任务"],
      [1798525740, "配置屏幕显示"],
      [1798525790, "生成桌面界面"],
      [1798525825, "正在编译固件"],
    ],
  }],
  completed: [], unavailable: [], now: 1798525825,
})]);
pendingNums.push(["workRev", 1]);
stepFrames(world, 25);
saveShot(world, "d1001-work-single");

// 9. Multi-task 3-card WorkView
pendingTexts.push(["workJson", JSON.stringify({
  tasks: [
    { id: "t1", agent: "Antigravity", icon: "agy", project: "d1001", state: "running", seconds: 148, updated: 1798525825, lines: ["已执行 42 步", "正在编译固件"], events: [] },
    { id: "t2", agent: "Claude Code", icon: "claude", project: "docs", state: "waiting", seconds: 92, updated: 1798525810, lines: ["已暂停等待", "等待确认操作"], events: [] },
    { id: "t3", agent: "Cursor", icon: "cursor", project: "web", state: "failed", seconds: 64, updated: 1798525800, lines: ["端口 8747 异常", "预览连接超时"], events: [] },
  ],
  completed: [], unavailable: [], now: 1798525825,
})]);
pendingNums.push(["workRev", 2]);
stepFrames(world, 25);
saveShot(world, "d1001-work-multi");

console.log("ALL D1001 SCREENSHOTS RENDERED OK");
