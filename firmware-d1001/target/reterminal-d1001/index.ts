import { defineNativeModule } from "@pocketjs/targets/core";
import { createEspIdfBoardTarget } from "@pocketjs/targets/kits/esp-idf";

/** Pure ESP-IDF BSP component for Seeed Studio reTerminal D1001. */
export const d1001Bsp = defineNativeModule({
  id: "d1001-bsp",
  root: import.meta.dir,
  description: "Seeed reTerminal D1001 BSP (PCA9535, JD9365 800x1280 MIPI-DSI, GSL3670 touch, ES8311 audio)",
  espIdf: {
    components: [
      "../../native/vendor/esp_io_expander_pca9535",
      "../../native/vendor/esp_lcd_jd9365_8",
      "../../native/vendor/esp_lcd_touch_gsl3670",
      "bsp/d1001_bsp",
    ],
    requires: ["d1001_bsp", "esp_driver_dma", "esp_lcd", "esp_mm", "esp_timer", "freertos", "heap", "log"],
  },
  bridge: {
    fields: ["pointerX", "pointerY", "pointerDown"],
  },
});

export const reTerminalD1001 = createEspIdfBoardTarget({
  id: "seeed-reterminal-d1001",
  title: "Seeed reTerminal D1001 (ESP32-P4, 1280x800 MIPI-DSI, Touch)",
  chip: "esp32p4",
  root: import.meta.dir,
  defaultMode: "js",
  supportedModes: ["js"],
  baseModules: [d1001Bsp],
  partitions: "partitions.csv",
  sdkconfigDefaults: ["sdkconfig.defaults"],
  mainEntry: "host/main.c",
  defaultAotImages: "preload",
});

export default reTerminalD1001;
