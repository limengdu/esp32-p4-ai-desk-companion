# firmware-corep4x

M5Stack CoreP4X（480 × 480 方屏）+ StackChan 机身原生 PocketJS 固件。

## 硬件与功能特性

- **显示**：480 × 480 `@1x`，ESP32-P4 PPA 2D 硬件加速，60 Hz 驱动
- **机身外设**：StackChan 两轴舵机（支持中位校准）、机身 RGB 灯带模式切换、电容摸头互动与扬声器提示音
- **同步周期**：`/api/work` 每 2 秒轮询，`/api/quotas` 每 15 分钟轮询，时钟偏移自动对齐
- **本地持久化**：Wi-Fi 凭证、屏幕亮度、提示音量、灯效模式均保存于 NVS

## 环境配置与构建

```bash
bun install
cp .env.example .env
# 填写 BRIDGE_HOST 与 COMPANION_TOKEN（可选填入 WIFI_SSID / WIFI_PASSWORD）
# 如 esp-hosted-mcu 不在 ../vendor/esp-hosted-mcu，请设置 ESP_HOSTED_COMPONENT 环境变量

bun run check && bun run build
```

## 烧录（保留 NVS 配网与设置）

```bash
source /path/to/esp-idf/export.sh
idf.py -C dist/runtime/idf-project -B dist/runtime/idf-build -p /dev/cu.usbmodem<PORT> app-flash
```

## 离线界面渲染

```bash
bun scripts/render-screens.ts
```

截图输出至 `.pocket-build/previews/`。
