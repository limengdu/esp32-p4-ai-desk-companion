import type { BalanceEntry, QuotaCard, QuotasPayload, QuotaWindow, TodayUsage, WifiAp, WorkPayload, WorkTask } from "./types.ts";

function asNum(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function asStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asOptStr(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function parseWindow(raw: unknown): QuotaWindow | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const rawHolds = o.holds && typeof o.holds === "object" ? (o.holds as Record<string, unknown>) : null;
  const rawRouted = rawHolds?.routed && typeof rawHolds.routed === "object"
    ? (rawHolds.routed as Record<string, unknown>)
    : null;
  return {
    name: asStr(o.name, "Quota"),
    remaining: asNum(o.remaining),
    used: asNum(o.used),
    resetsAt: asOptStr(o.resetsAt),
    aside: o.aside === true,
    pool: asStr(o.pool, ""),
    holds: rawHolds
      ? {
          tokens: asNum(rawHolds.tokens),
          cost: asNum(rawHolds.cost),
          priced: typeof rawHolds.priced === "boolean" ? rawHolds.priced : null,
          used: asNum(rawHolds.used),
          since: asOptStr(rawHolds.since),
          prevAt: asOptStr(rawHolds.prevAt),
          routed: rawRouted
            ? {
                calls: asNum(rawRouted.calls),
                tokens: asNum(rawRouted.tokens),
                cacheRead: asNum(rawRouted.cacheRead),
                cacheWrite: asNum(rawRouted.cacheWrite),
                cost: asNum(rawRouted.cost),
              }
            : null,
        }
      : null,
    holdsWhy: asOptStr(o.holdsWhy),
  };
}

function parseBalance(raw: unknown): BalanceEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const amount = asNum(o.amount);
  const displayRaw = asOptStr(o.display);
  let display = "—";
  if (displayRaw) {
    display = displayRaw.replace(/^[¥￥]/, "$");
  } else if (amount !== null) {
    // Design rule: balance cards display numeric value with '$' prefix.
    display = `$${amount.toFixed(2)}`;
  }
  return {
    name: asStr(o.name, "Balance"),
    amount,
    unit: asStr(o.unit, "$"),
    display,
  };
}

function parseCard(raw: unknown): QuotaCard | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const windows = Array.isArray(o.windows)
    ? o.windows.map(parseWindow).filter((w): w is QuotaWindow => w !== null)
    : [];
  const balances = Array.isArray(o.balances)
    ? o.balances.map(parseBalance).filter((b): b is BalanceEntry => b !== null)
    : [];
  return {
    id: asStr(o.id, asStr(o.name, "card")),
    provider: asStr(o.provider, ""),
    name: asStr(o.name, "Unknown"),
    plan: asStr(o.plan, ""),
    kind: asStr(o.kind, balances.length > 0 ? "balance" : "subscription"),
    windows,
    balances,
    readAt: asOptStr(o.readAt),
    asOf: asOptStr(o.asOf),
    lastServedAt: asOptStr(o.lastServedAt),
    last: o.last === true,
    readError: o.readError === true,
    resets: asNum(o.resets) ?? (o.resets && typeof o.resets === "object" ? asNum((o.resets as Record<string, unknown>).count) : null),
  };
}

function parseToday(raw: unknown): TodayUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    day: asStr(o.day, ""),
    costCurrency: asStr(o.costCurrency, "USD"),
    input: asNum(o.input),
    output: asNum(o.output),
    cacheRead: asNum(o.cacheRead),
    cacheWrite: asNum(o.cacheWrite),
    requests: asNum(o.requests),
    errors: asNum(o.errors),
    unpriced: asNum(o.unpriced),
    tokens: asNum(o.tokens),
    cost: asNum(o.cost),
    cacheHitRate: asNum(o.cacheHitRate),
  };
}

export function parseQuotas(jsonText: string): QuotasPayload | null {
  if (!jsonText || jsonText[0] !== "{") return null;
  try {
    const raw = JSON.parse(jsonText) as Record<string, unknown>;
    const cards = Array.isArray(raw.cards)
      ? raw.cards.map(parseCard).filter((c): c is QuotaCard => c !== null)
      : [];
    // Keep DeepSeek first on page 2 when present, matching README order.
    const dsIdx = cards.findIndex((c) => c.provider === "deepseek");
    if (dsIdx >= 0 && dsIdx !== 3 && cards.length >= 4) {
      const [ds] = cards.splice(dsIdx, 1);
      cards.splice(3, 0, ds);
    }
    return {
      status: asStr(raw.status, "live"),
      syncedAt: asOptStr(raw.syncedAt),
      cards,
      todayUsage: parseToday(raw.todayUsage),
      servedAt: asOptStr(raw.servedAt),
    };
  } catch {
    return null;
  }
}

export function parseWork(jsonText: string): WorkPayload | null {
  if (!jsonText || jsonText[0] !== "{") return null;
  try {
    const raw = JSON.parse(jsonText) as Record<string, unknown>;
    const tasks: WorkTask[] = [];
    if (Array.isArray(raw.tasks)) {
      for (const item of raw.tasks) {
        if (!item || typeof item !== "object") continue;
        const o = item as Record<string, unknown>;
        const lines = Array.isArray(o.lines)
          ? o.lines.filter((s): s is string => typeof s === "string").slice(0, 2)
          : [];
        const events: [number, string][] = [];
        if (Array.isArray(o.events)) {
          for (const ev of o.events) {
            if (Array.isArray(ev) && typeof ev[0] === "number" && typeof ev[1] === "string") {
              events.push([ev[0], ev[1]]);
            }
          }
        }
        tasks.push({
          id: asStr(o.id, "task"),
          agent: asStr(o.agent, "Agent"),
          icon: asStr(o.icon, "agy"),
          project: asStr(o.project, ""),
          state: asStr(o.state, "running"),
          seconds: asNum(o.seconds) ?? 0,
          updated: asNum(o.updated) ?? 0,
          lines,
          events,
        });
      }
    }
    return {
      tasks,
      completed: Array.isArray(raw.completed) ? raw.completed.map(String) : [],
      unavailable: Array.isArray(raw.unavailable) ? raw.unavailable.map(String) : [],
      now: asNum(raw.now) ?? 0,
    };
  } catch {
    return null;
  }
}

export function parseWifiScan(jsonText: string): WifiAp[] {
  if (!jsonText || jsonText[0] !== "[") return [];
  try {
    const arr = JSON.parse(jsonText) as unknown[];
    const out: WifiAp[] = [];
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      if (typeof o.s === "string" && o.s.length > 0) {
        out.push({
          s: o.s,
          r: typeof o.r === "number" ? o.r : -90,
          a: typeof o.a === "number" ? o.a : 1,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function compactTokens(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n === 0) return "0";
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  return String(Math.round(n));
}

export function exactNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("en-US");
}

export function formatMoney(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `$${n.toFixed(2)}`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Format an ISO-8601 timestamp into Beijing time (UTC+8) HH:mm. */
export function formatBjTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const bj = new Date(ms + 8 * 3600 * 1000);
  return `${pad2(bj.getUTCHours())}:${pad2(bj.getUTCMinutes())}`;
}

/** Format an ISO-8601 timestamp into Beijing time (UTC+8) MM-DD HH:mm. */
export function formatBjDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const bj = new Date(ms + 8 * 3600 * 1000);
  return `${pad2(bj.getUTCMonth() + 1)}-${pad2(bj.getUTCDate())} ${pad2(bj.getUTCHours())}:${pad2(bj.getUTCMinutes())}`;
}

export function formatBjEpoch(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  const bj = new Date(sec * 1000 + 8 * 3600 * 1000);
  return `${pad2(bj.getUTCHours())}:${pad2(bj.getUTCMinutes())}:${pad2(bj.getUTCSeconds())}`;
}

export function formatResetEta(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "暂无恢复时间";
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return "暂无恢复时间";
  const diffMin = Math.floor((target - nowMs) / 60000);
  if (diffMin <= 0) return "待刷新";
  if (diffMin < 60) return `${diffMin}分钟后`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) return `${hours}时${mins}分后`;
  const days = Math.floor(hours / 24);
  return `${days}天${hours % 24}时后`;
}

export function formatCardReset(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "暂无恢复时间";
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return "暂无恢复时间";
  const diffMin = Math.floor((target - nowMs) / 60000);
  if (diffMin <= 0) return "待刷新";
  const bjNow = new Date(nowMs + 8 * 3600 * 1000);
  const bjT = new Date(target + 8 * 3600 * 1000);
  const dayKey = (d: Date) => `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
  const bjTomorrow = new Date(nowMs + 8 * 3600 * 1000 + 86400 * 1000);
  if (dayKey(bjT) === dayKey(bjNow)) return `今天 ${pad2(bjT.getUTCHours())}:${pad2(bjT.getUTCMinutes())} 恢复`;
  if (dayKey(bjT) === dayKey(bjTomorrow)) return `明天 ${pad2(bjT.getUTCHours())}:${pad2(bjT.getUTCMinutes())} 恢复`;
  return `${bjT.getUTCMonth() + 1}月${bjT.getUTCDate()}日 ${pad2(bjT.getUTCHours())}:${pad2(bjT.getUTCMinutes())} 恢复`;
}

export function formatResetDate(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "暂无恢复时间";
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return "暂无恢复时间";
  if (target <= nowMs) return "待刷新";
  const bjNow = new Date(nowMs + 8 * 3600 * 1000);
  const bjT = new Date(target + 8 * 3600 * 1000);
  const dayKey = (d: Date) => `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
  const bjTomorrow = new Date(nowMs + 8 * 3600 * 1000 + 86400 * 1000);
  const hhmm = `${pad2(bjT.getUTCHours())}:${pad2(bjT.getUTCMinutes())}`;
  if (dayKey(bjT) === dayKey(bjNow)) return `今天 ${hhmm} 重置`;
  if (dayKey(bjT) === dayKey(bjTomorrow)) return `明天 ${hhmm} 重置`;
  return `${bjT.getUTCMonth() + 1}月${bjT.getUTCDate()}日 ${hhmm} 重置`;
}

export function formatShortEta(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "";
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return "";
  const diffMin = Math.floor((target - nowMs) / 60000);
  if (diffMin <= 0) return "待刷新";
  if (diffMin < 60) return `${diffMin}分后`;
  if (diffMin < 24 * 60) return `${Math.floor(diffMin / 60)}时${diffMin % 60}分`;
  return `${Math.floor(diffMin / 1440)}天${Math.floor((diffMin % 1440) / 60)}时后`;
}

export function formatWeekLabel(windowName: string): string {
  if (windowName === "7 days") return "7 天额度";
  if (windowName === "30 days") return "30 天额度";
  return windowName || "周期额度";
}

export function formatDetailPeriod(name: string): string {
  if (name.includes("7 days")) return "7 天";
  if (name.includes("5 hours")) return "5 小时";
  if (name.includes("30 days")) return "30 天";
  return name.replace(/^(\d+)(\D)/, "$1 $2");
}

export function cardShortName(card: QuotaCard): string {
  const src = (card.provider || card.name || "").toLowerCase();
  if (src.startsWith("agy") || card.name.toLowerCase().includes("antigravity")) return "Antigravity";
  if (src.startsWith("ccmax") || card.name.toLowerCase().replace(/\s+/g, "") === "ccmax反代") return "CCMax 反代";
  if (src.startsWith("kiro") || card.name.toLowerCase().replace(/\s+/g, "") === "kiro反代") return "Kiro 反代";
  return card.name;
}

export function windowShortLabel(name: string): string {
  if (name === "Cursor Models") return "Cursor Models";
  if (name === "Other Models") return "Other Models";
  if (name.includes("7 days")) return "7天";
  if (name.includes("5 hours")) return "5小时";
  if (name.includes("30 days")) return "30天";
  return name;
}

export function isAntigravityCard(card: QuotaCard): boolean {
  return card.provider === "agy-cli" || card.windows.some((w) => w.pool.length > 0);
}

export function isSingleRingCard(card: QuotaCard): boolean {
  return card.kind === "subscription" && card.windows.length === 1 && !isAntigravityCard(card);
}
