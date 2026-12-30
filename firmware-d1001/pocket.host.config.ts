import { resolve } from "node:path";
import { defineHostConfig } from "@pocketjs/framework/host-config";
import { defineNativeModule } from "@pocketjs/targets/core";
import { d1001Bsp, reTerminalD1001 } from "./target/reterminal-d1001/index.ts";

const ESP_HOSTED_COMPONENT =
  process.env.ESP_HOSTED_COMPONENT ||
  resolve(import.meta.dir, "../vendor/esp-hosted-mcu");

const d1001Bridge = defineNativeModule({
  id: "d1001-bridge",
  root: import.meta.dir,
  depends: [d1001Bsp],
  espIdf: {
    components: [ESP_HOSTED_COMPONENT, "native/d1001_bridge"],
    requires: ["d1001_bridge"],
  },
  hooks: {
    headers: ["d1001_bridge_plugin.h"],
    init: "d1001_bridge_init",
    onAppStart: "d1001_bridge_on_app_start",
    beforeFrame: "d1001_bridge_before_frame",
    onRequest: "d1001_bridge_on_request",
  },
  bridge: {
    fields: [
      "hostAttached",
      "pointerX",
      "pointerY",
      "pointerDown",
      "fpsText",
      "brightness",
      "volume",
      "muted",
      "bridgeHost",
      "bridgePort",
      "wifiState",
      "wifiSsid",
      "wifiIp",
      "wifiRssi",
      "wifiScanning",
      "wifiScanJson",
      "wifiScanRev",
      "syncState",
      "syncing",
      "quotasJson",
      "quotasRev",
      "workJson",
      "workRev",
    ],
  },
});

export default defineHostConfig({
  host: reTerminalD1001.compose({
    mode: "js",
    modules: [d1001Bridge],
  }),
  app: {
    id: "com.tuantuan.magpie.d1001",
    title: "团团 D1001",
    version: "0.1.0",
    entry: "main.tsx",
    output: "tuantuan-d1001",
    framework: "solid",
    viewport: { fixed: { logical: [640, 400], presentation: "native" } },
    features: ["input.touch", "text.glyphs.baked"],
    fonts: {
      regular: "fonts/ui-regular.ttf",
      bold: "fonts/ui-bold.ttf",
      slots: [
        { slot: 24, px: 28, face: "bold" },
        { slot: 25, px: 14, face: "regular" },
        { slot: 26, px: 14, face: "bold" },
        { slot: 27, px: 22, face: "bold" },
      ],
    },
    tickHz: 60,
  },
});
