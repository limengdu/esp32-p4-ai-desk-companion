export interface HoldsInfo {
  tokens: number | null;
  cost: number | null;
  priced: boolean | null;
  used: number | null;
  since: string | null;
  prevAt: string | null;
  routed: {
    calls: number | null;
    tokens: number | null;
    cacheRead: number | null;
    cacheWrite: number | null;
    cost: number | null;
  } | null;
}

export interface QuotaWindow {
  name: string;
  remaining: number | null;
  used: number | null;
  resetsAt: string | null;
  aside: boolean;
  pool: string;
  holds: HoldsInfo | null;
  holdsWhy: string | null;
}

export interface BalanceEntry {
  name: string;
  amount: number | null;
  unit: string;
  display: string;
}

export interface QuotaCard {
  id: string;
  provider: string;
  name: string;
  plan: string;
  kind: "subscription" | "balance" | string;
  windows: QuotaWindow[];
  balances: BalanceEntry[];
  readAt: string | null;
  asOf: string | null;
  lastServedAt: string | null;
  last: boolean;
  readError: boolean;
  resets: number | null;
}

export interface TodayUsage {
  day: string;
  costCurrency: string;
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  requests: number | null;
  errors: number | null;
  unpriced: number | null;
  tokens: number | null;
  cost: number | null;
  cacheHitRate: number | null;
}

export interface QuotasPayload {
  status: string;
  syncedAt: string | null;
  cards: QuotaCard[];
  todayUsage: TodayUsage | null;
  servedAt: string | null;
}

export interface WorkTask {
  id: string;
  agent: string;
  icon: string;
  project: string;
  state: "running" | "waiting" | "done" | "failed" | "stopped" | string;
  seconds: number;
  updated: number;
  lines: string[];
  events: [number, string][];
}

export interface WorkPayload {
  tasks: WorkTask[];
  completed: string[];
  unavailable: string[];
  now: number;
}

export interface WifiAp {
  s: string;
  r: number;
  a: number;
}

export type DetailSelection =
  | { kind: "card"; cardId: string }
  | { kind: "today" }
  | { kind: "work"; taskId: string }
  | null;
