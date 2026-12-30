import { resolve } from "node:path";
import { defineHostConfig } from "@pocketjs/framework/host-config";
import { defineNativeModule } from "@pocketjs/targets/core";
import {
  m5stackCoreP4X,
  m5stackCoreP4XHost,
} from "@pocketjs/targets/m5stack-corep4x";

const ESP_HOSTED_COMPONENT =
  process.env.ESP_HOSTED_COMPONENT ||
  resolve(import.meta.dir, "../vendor/esp-hosted-mcu");

const tuantuanBridge = defineNativeModule({
  id: "tuantuan-bridge",
  root: import.meta.dir,
  depends: [m5stackCoreP4XHost],
  espIdf: {
    components: [ESP_HOSTED_COMPONENT, "native/tuantuan_bridge"],
    requires: ["tuantuan_bridge"],
    sdkconfigDefaults: ["native/tuantuan_bridge/sdkconfig.defaults"],
  },
  hooks: {
    headers: ["tuantuan_bridge_plugin.h"],
    init: "tuantuan_bridge_init",
    onAppStart: "tuantuan_bridge_on_app_start",
    beforeFrame: "tuantuan_bridge_before_frame",
    onRequest: "tuantuan_bridge_on_request",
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
      "lightMode",
      "lightsReady",
      "bodyState",
      "alignStatus",
      "headTouchRev",
      "headTouchKind",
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
  host: m5stackCoreP4X.compose({
    mode: "js",
    modules: [tuantuanBridge],
  }),
  app: {
    id: "com.tuantuan.magpie.companion",
    title: "团团",
    version: "0.1.0",
    entry: "main.tsx",
    output: "tuantuan-p4",
    framework: "solid",
    viewport: { fixed: { logical: [480, 480], presentation: "native" } },
    features: ["input.touch", "text.glyphs.baked"],
    fonts: {
      regular: "fonts/ui-regular.ttf",
      bold: "fonts/ui-bold.ttf",
      slots: [
        { slot: 24, px: 28, face: "bold" },
        { slot: 25, px: 22, face: "bold" },
        { slot: 26, px: 30, face: "bold" },
      ],
    },
    tickHz: 60,
  },
});
