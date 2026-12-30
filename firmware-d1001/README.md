# firmware-d1001

Seeed Studio reTerminal D1001（1280 × 800 宽屏）原生 PocketJS 固件。

## 硬件与功能特性

- **显示**：原生 1280 × 800（逻辑 `640 × 400`，`rasterDensity: 2`），全套 `@2x` 字体与图标资源
- **渲染管线**：双 PSRAM 帧缓冲 + VSYNC 异步刷新（`on_frame_buf_complete` + `wait_refresh`），实测 50+ FPS
- **交互优化**：控制中心常驻预挂载于屏外，滑出过程连续无卡顿；亮度与音量滑条拖动期间仅更新内存值，松手时写入 NVS
- **同步周期**：`/api/work` 每 2 秒轮询，`/api/quotas` 每 15 分钟轮询，时钟偏移自动对齐
- **提示音双保险**：当 `unavailable` 非空时不触发消失完成音，任务消失需连续两次轮询确认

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
