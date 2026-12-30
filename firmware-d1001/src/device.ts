import { createSignal } from "solid-js";
import { MOCK_APS, MOCK_QUOTAS, MOCK_WORK } from "./mockData.ts";
import { parseQuotas, parseWifiScan, parseWork } from "./parser.ts";
import type { QuotasPayload, WifiAp, WorkPayload } from "./types.ts";

interface PocketDeviceNamespace {
  sync(
    onNumber: (name: string, value: number) => void,
    onText: (name: string, value: string) => void,
    onArray: (name: string, values: number[]) => void,
    onEvent: (name: string, value: number) => void,
  ): number;
  request(text: string): boolean;
  textures(bind: (name: string, handle: number) => void): number;
  readonly mode: "js";
}

function getBridge(): PocketDeviceNamespace | undefined {
  return (globalThis as { pocketDevice?: PocketDeviceNamespace }).pocketDevice;
}

export const [hostAttached, setHostAttached] = createSignal(false);
export const [fpsText, setFpsText] = createSignal("60");
export const [brightness, setBrightness] = createSignal(85);
export const [volume, setVolume] = createSignal(80);
export const [muted, setMuted] = createSignal(false);
export const [bridgeHost, setBridgeHost] = createSignal("192.168.1.20");
export const [bridgePort, setBridgePort] = createSignal(8747);
export const [wifiState, setWifiState] = createSignal("unconfigured");
export const [wifiSsid, setWifiSsid] = createSignal("");
export const [wifiIp, setWifiIp] = createSignal("");
export const [wifiRssi, setWifiRssi] = createSignal(0);
export const [wifiScanning, setWifiScanning] = createSignal(false);
export const [wifiAps, setWifiAps] = createSignal<WifiAp[]>(MOCK_APS);
export const [syncState, setSyncState] = createSignal("live");
export const [syncing, setSyncing] = createSignal(false);
export const [quotas, setQuotas] = createSignal<QuotasPayload | null>(MOCK_QUOTAS);
export const [work, setWork] = createSignal<WorkPayload | null>(MOCK_WORK);

export const pointer = {
  x: 0,
  y: 0,
  down: false,
  wasDown: false,
};

let lastQuotasRev = -1;
let lastWorkRev = -1;
let lastScanRev = -1;
let pendingQuotasText = "";
let pendingWorkText = "";
let pendingScanText = "";
let sawHostQuotas = false;
let sawHostWork = false;
let lastAudibleVolume = 80;
const queuedRequests: string[] = [];

export function queueRequest(cmd: string): void {
  if (hostAttached()) queuedRequests.push(cmd);
}

export function requestSyncNow(): void {
  if (hostAttached()) {
    setSyncing(true);
    queueRequest("syncNow");
  } else {
    setSyncing(true);
    setSyncState("live");
    setTimeout(() => setSyncing(false), 600);
  }
}

export function requestBrightness(level: number, commit = false): void {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));
  if (clamped === brightness() && !commit) return;
  setBrightness(clamped);
  queueRequest(commit ? `commitBrightness ${clamped}` : `setBrightness ${clamped}`);
}

export function requestVolume(level: number, commit: boolean): void {
  const clamped = Math.max(0, Math.min(100, Math.round(level)));
  if (clamped === volume() && !commit) return;
  if (clamped > 0) lastAudibleVolume = clamped;
  setVolume(clamped);
  setMuted(clamped === 0);
  queueRequest(commit ? `commitVolume ${clamped}` : `setVolume ${clamped}`);
}

export function requestToggleMute(): void {
  if (muted() || volume() <= 0) {
    const restore = lastAudibleVolume > 0 ? lastAudibleVolume : 80;
    setVolume(restore);
    setMuted(false);
  } else {
    lastAudibleVolume = volume();
    setVolume(0);
    setMuted(true);
  }
  queueRequest("toggleMute");
}

export function requestPlayChime(kind: "waiting" | "failed" | "finished"): void {
  const code = kind === "waiting" ? 1 : kind === "failed" ? 2 : 3;
  queueRequest(`playChime ${code}`);
}

export function requestWifiScan(): void {
  if (hostAttached()) {
    setWifiScanning(true);
    queueRequest("wifiScan");
  } else {
    setWifiScanning(true);
    setTimeout(() => {
      setWifiAps(MOCK_APS);
      setWifiScanning(false);
    }, 500);
  }
}

export function requestWifiConnect(ssid: string, password: string): void {
  setWifiSsid(ssid);
  setWifiState("connecting");
  queueRequest(`wifiConnect ${ssid}\t${password}`);
}

function handleNumber(name: string, value: number): void {
  switch (name) {
    case "hostAttached":
      if (value > 0 && !hostAttached()) {
        setHostAttached(true);
        setWifiAps([]);
        if (!sawHostQuotas) {
          setQuotas(null);
          setSyncState("loading");
        }
        if (!sawHostWork) setWork(null);
      }
      break;
    case "pointerX":
      pointer.x = value;
      break;
    case "pointerY":
      pointer.y = value;
      break;
    case "pointerDown":
      pointer.down = value > 0;
      break;
    case "brightness":
      setBrightness(Math.max(0, Math.min(100, Math.round(value))));
      break;
    case "volume": {
      const v = Math.max(0, Math.min(100, Math.round(value)));
      if (v > 0) lastAudibleVolume = v;
      setVolume(v);
      break;
    }
    case "muted":
      setMuted(value > 0);
      break;
    case "bridgePort":
      setBridgePort(Math.round(value));
      break;
    case "wifiRssi":
      setWifiRssi(Math.round(value));
      break;
    case "wifiScanning":
      setWifiScanning(value > 0);
      break;
    case "syncing":
      setSyncing(value > 0);
      break;
    case "quotasRev":
      if (value !== lastQuotasRev) {
        lastQuotasRev = value;
        const parsed = parseQuotas(pendingQuotasText);
        if (parsed) {
          sawHostQuotas = true;
          setQuotas(parsed);
        }
      }
      break;
    case "workRev":
      if (value !== lastWorkRev) {
        lastWorkRev = value;
        const parsed = parseWork(pendingWorkText);
        if (parsed) {
          sawHostWork = true;
          setWork(parsed);
        }
      }
      break;
    case "wifiScanRev":
      if (value !== lastScanRev) {
        lastScanRev = value;
        setWifiAps(parseWifiScan(pendingScanText));
      }
      break;
    default:
      break;
  }
}

function handleText(name: string, value: string): void {
  switch (name) {
    case "fpsText":
      setFpsText(value);
      break;
    case "bridgeHost":
      setBridgeHost(value);
      break;
    case "wifiState":
      setWifiState(value);
      break;
    case "wifiSsid":
      setWifiSsid(value);
      break;
    case "wifiIp":
      setWifiIp(value);
      break;
    case "syncState":
      setSyncState(value);
      break;
    case "quotasJson":
      pendingQuotasText = value;
      break;
    case "workJson":
      pendingWorkText = value;
      break;
    case "wifiScanJson":
      pendingScanText = value;
      break;
    default:
      break;
  }
}

export function pollDeviceBridge(): void {
  pointer.wasDown = pointer.down;
  const bridge = getBridge();
  if (!bridge) return;
  bridge.sync(handleNumber, handleText, () => {}, () => {});
  while (queuedRequests.length > 0) {
    bridge.request(queuedRequests.shift()!);
  }
}
