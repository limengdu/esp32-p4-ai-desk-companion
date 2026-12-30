// Static literal asset paths allow PocketJS's build scanner to bake every PNG into the pak.
export const ICONS = {
  mascot: "assets/mascot.png",
  ringTrack: "assets/ring-track.png",
  cursor: "assets/ico-cursor.png",
  gpt: "assets/ico-gpt.png",
  agy: "assets/ico-agy.png",
  deep: "assets/ico-deep.png",
  kiro: "assets/ico-kiro.png",
  cc: "assets/ico-cc.png",
  token: "assets/ico-token.png",
  tokenLight: "assets/ico-token-light.png",
  claude: "assets/ico-claude.png",
  wifi: "assets/ico-wifi.png",
  wifiWarn: "assets/ico-wifi-warn.png",
  wifiDark: "assets/ico-wifi-dark.png",
  refreshDark: "assets/ico-refresh-dark.png",
  refreshWarn: "assets/ico-refresh-warn.png",
  aim: "assets/ico-aim.png",
  spectrum: "assets/ico-spectrum.png",
  down: "assets/ico-down.png",
  downLilac: "assets/ico-down-lilac.png",
  back: "assets/ico-back.png",
  right: "assets/ico-right.png",
  rightDark: "assets/ico-right-dark.png",
  clock: "assets/ico-clock.png",
  sun: "assets/ico-sun.png",
  sunLight: "assets/ico-sun-light.png",
  speaker: "assets/ico-speaker.png",
  silent: "assets/ico-silent.png",
  running: "assets/ico-running.png",
  waiting: "assets/ico-waiting.png",
  failed: "assets/ico-failed.png",
  done: "assets/ico-done.png",
} as const;

export function cardIcon(provider: string, name = ""): string {
  const src = (provider || name).toLowerCase();
  if (src.startsWith("cursor")) return ICONS.cursor;
  if (src.startsWith("codex") || src.startsWith("chatgpt")) return ICONS.gpt;
  if (src.startsWith("deepseek")) return ICONS.deep;
  if (src.startsWith("kiro")) return ICONS.kiro;
  if (src.startsWith("ccmax")) return ICONS.cc;
  if (src.startsWith("agy") || src.includes("antigravity")) return ICONS.agy;
  return ICONS.tokenLight;
}

export function agentIcon(icon: string): string {
  switch (icon) {
    case "claude":
      return ICONS.claude;
    case "cursor":
      return ICONS.cursor;
    case "gpt":
    case "codex":
      return ICONS.gpt;
    case "deep":
      return ICONS.deep;
    case "kiro":
      return ICONS.kiro;
    case "cc":
      return ICONS.cc;
    default:
      return ICONS.agy;
  }
}

export function workStateIcon(state: string): string {
  switch (state) {
    case "waiting":
      return ICONS.waiting;
    case "failed":
      return ICONS.failed;
    case "done":
      return ICONS.done;
    default:
      return ICONS.running;
  }
}
