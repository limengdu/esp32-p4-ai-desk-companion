import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const envPath = resolve(root, ".env");
const outPath = resolve(root, "native/tuantuan_bridge/src/generated_defaults.h");

const values: Record<string, string> = {};
if (existsSync(envPath)) {
  for (const raw of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eq = line.indexOf("=");
    values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
}

function cString(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
  return `"${escaped}"`;
}

const portNum = Number.parseInt(values.BRIDGE_PORT || "8747", 10);
const safePort = Number.isFinite(portNum) && portNum > 0 && portNum < 65536 ? portNum : 8747;

const header = `/* Auto-generated from .env by scripts/gen-defaults.ts; do not commit. */
#pragma once

#define DEFAULT_BRIDGE_HOST ${cString(values.BRIDGE_HOST || "192.168.1.20")}
#define DEFAULT_BRIDGE_PORT ${safePort}
#define DEFAULT_COMPANION_TOKEN ${cString(values.COMPANION_TOKEN || "")}
#define DEFAULT_WIFI_SSID ${cString(values.WIFI_SSID || "")}
#define DEFAULT_WIFI_PASSWORD ${cString(values.WIFI_PASSWORD || "")}
`;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, header, "utf8");
console.log(
  `generated_defaults.h written (host=${Boolean(values.BRIDGE_HOST)}, token=${Boolean(values.COMPANION_TOKEN)}, wifi=${Boolean(values.WIFI_SSID)})`,
);
