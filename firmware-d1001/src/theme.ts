export const COLORS = {
  ice: "#94f1d2",
  iceGradEnd: "#6fe4bc",
  leaf: "#7defc3",
  deep: "#0b3838",
  shade: "#285a56",
  lilac: "#cdbdff",
  wifi: "#94cbff",
  wifiInk: "#162c48",
  amber: "#ffbd73",
  sun: "#ffdda1",
  sunInk: "#000000",
  night: "#111329",
  visor: "#131833",
  surface: "#242840",
  surfaceTop: "#2b304d",
  surfacePressed: "#1e2136",
  preview: "#263e4b",
  edge: "#393e5b",
  track: "#444966",
  divider: "#3a405f",
  text: "#f9f9ff",
  soft: "#c0c4de",
  danger: "#ff8c8c",
  ok: "#7defc3",
  eye: "#94f1d2",
} as const;

export function formatPct(raw: number | null | undefined): string {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return "—";
  if (raw > 0 && raw < 1) return "<1%";
  return `${Math.max(0, Math.min(100, Math.round(raw)))}%`;
}

export function isLowPct(raw: number | null | undefined): boolean {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return false;
  return Math.round(raw) <= 30;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function springStep(
  pos: number,
  vel: number,
  target: number,
  stiffness = 220,
  damping = 24,
  dt = 1 / 60,
  snapPos = 0.5,
  snapVel = 1.5,
): [number, number] {
  const force = (target - pos) * stiffness - vel * damping;
  const nextVel = vel + force * dt;
  const nextPos = pos + nextVel * dt;
  if (Math.abs(target - nextPos) < snapPos && Math.abs(nextVel) < snapVel) {
    return [target, 0];
  }
  return [nextPos, nextVel];
}
