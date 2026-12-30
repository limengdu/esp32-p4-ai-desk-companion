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

function stepFrames(world: BundleWorld, n: number): void {
  for (let i = 0; i < n; i++) {
    const ok = world.step({ touches: [] });
    if (!ok || world.failure) {
      throw new Error(`guest failure: ${world.failure?.message}\n${world.failure?.stack}`);
    }
  }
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
  js: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.js"),
  pak: resolve(root, "dist/runtime/.application/compiler/tuantuan-p4.pak"),
  viewport: { width: 480, height: 480, rasterDensity: 1 },
});
stepFrames(world, 45);
saveShot(world, "reset-home-mock");

// Stress test: BOTH Gemini and Claude & GPT have active 5h reset countdowns.
pendingNums.push(["hostAttached", 1]);
pendingTexts.push(["syncState", "live"]);
pendingTexts.push(["quotasJson", JSON.stringify({
  status: "live",
  syncedAt: "2026-12-29T06:30:25+00:00",
  servedAt: "2026-12-29T14:30:25+08:00",
  cards: [
    {
      id: "cursor-live",
      provider: "cursor",
      name: "Cursor",
      plan: "Ultra",
      kind: "subscription",
      windows: [
        { name: "Cursor Models", remaining: 99.6, used: 0.4, resetsAt: "2027-01-02T06:42:22+00:00", aside: false, pool: "" },
        { name: "Other Models", remaining: 47.0, used: 53.0, resetsAt: "2027-01-02T06:42:22+00:00", aside: false, pool: "" },
        { name: "Grok Bot", remaining: 99.4, used: 0.6, resetsAt: "2026-12-31T01:33:17+00:00", aside: true, pool: "" },
        { name: "Total", remaining: 93.2, used: 6.8, resetsAt: "2027-01-02T06:42:22+00:00", aside: true, pool: "" },
      ],
      balances: [],
      readAt: "2026-12-29T14:30:20+08:00",
      readError: false,
      resets: null,
    },
    {
      id: "codex-live",
      provider: "codex",
      name: "ChatGPT",
      plan: "Plus",
      kind: "subscription",
      windows: [
        { name: "30 days", remaining: 98, used: 2, resetsAt: "2027-01-22T15:13:48+08:00", aside: false, pool: "" },
      ],
      balances: [],
      readAt: "2026-12-29T14:30:20+08:00",
      readError: false,
      resets: 2,
    },
    {
      id: "agy-live",
      provider: "agy-cli",
      name: "Antigravity (local agy CLI)",
      plan: "Google AI Ultra",
      kind: "subscription",
      windows: [
        { name: "Gemini · 7 days", remaining: 92.2, used: 7.8, resetsAt: "2027-01-04T02:05:12+00:00", aside: true, pool: "Gemini" },
        { name: "Gemini · 5 hours", remaining: 97.0, used: 3.0, resetsAt: "2026-12-29T11:08:08+00:00", aside: true, pool: "Gemini" },
        { name: "Claude & GPT · 7 days", remaining: 61.3, used: 38.7, resetsAt: "2026-12-30T07:56:30+00:00", aside: true, pool: "Claude & GPT" },
        { name: "Claude & GPT · 5 hours", remaining: 84.5, used: 15.5, resetsAt: "2026-12-29T10:15:00+00:00", aside: true, pool: "Claude & GPT" },
      ],
      balances: [],
      readAt: "2026-12-29T06:30:20+00:00",
      readError: false,
      resets: null,
    },
  ],
  todayUsage: {
    day: "2026-12-29",
    costCurrency: "USD",
    input: 150620,
    output: 15923,
    cacheRead: 1518998,
    cacheWrite: 0,
    requests: 15,
    errors: 0,
    unpriced: 0,
    tokens: 1685541,
    cost: 0.92,
    cacheHitRate: 90.98,
  },
})]);
pendingNums.push(["quotasRev", 1]);
stepFrames(world, 45);
saveShot(world, "reset-home-both5h");
console.log("RESET CARD SCREENSHOTS OK");
