# ESP32-P4 AI Desk Companion（团团）

> Multi-provider AI quota dashboard & live coding-agent workspace for **M5Stack CoreP4X (+ StackChan)** and **Seeed Studio reTerminal D1001**, powered by native **PocketJS + Solid + ESP-IDF 6.1** and a local read-only **Mac LAN bridge**.

![ESP32-P4 AI 桌面伴侣双设备总览](docs/images/hero-dual-devices.png)

## 项目简介

团团是一套面向重度 AI 编程工作流的 ESP32-P4 桌面状态伙伴。它把电脑上多个 AI 平台的剩余额度、重置时间和本地智能体的实时进展投放到独立桌面副屏上，无需频繁切换窗口或盯着终端日志。

核心能力分为两大视图：

- **额度总览**：统一汇总 Cursor、ChatGPT、Antigravity（Gemini / Claude & GPT 双池，同时显示 5 小时与 7 天剩余比例及各自重置时间）、DeepSeek、CCMax 反代、Kiro 反代，以及每日 Token 总量（费用、请求数、缓存命中率、输入与输出）。剩余比例低于或等于 30% 时自动切换琥珀色提醒。
- **实时工作台**：自动捕获 Codex、Claude Code、Cursor、Antigravity 的本机任务进展，每 **2 秒**同步一次，展示来源、项目简称（长 UUID 自动截断）、最近操作短语、状态与实时用时；支持进行中 / 等你确认 / 出错三态卡片与提示音提醒。点击「查看额度」可随时切回额度页，无操作 20 秒后自动回到工作台。
- **隐私安全**：原始对话正文、代码、命令参数与账号凭证全部留在 Mac 本机。桥接服务通过 `Bearer Token` 鉴权，只向局域网内的屏幕输出聚合数字与白名单短语。

## 界面与设计展示

两套固件共用同一套暗色高对比视觉规范（深蓝夜幕底色、柔和状态强调色、统一 `@1x`/`@2x` 图标与中文字库）和 60Hz 弹簧手势物理引擎。

### M5Stack CoreP4X（480 × 480 方屏 + StackChan）

![M5Stack CoreP4X 界面总览](docs/images/corep4x-gallery.png)

- 双页滑动额度看板 + 独立今日 Token 卡片（`01` 首页）
- 多任务自动自适应布局工作台与“查看额度”快捷切换
- 账号周期、精确恢复时间与容量估算折叠详情页（边缘滑回 + 阻尼惯性滚动）
- 下拉控制中心：Wi-Fi 配网、立即同步、舵机校准、机身灯效切换、亮度与提示音量实时滑条
- 大键位触屏虚拟键盘（小写 / 大写 / 数字符号三层切换），凭证持久化至 NVS
- 电容摸头与点按头像触发团团表情和两轴舵机联动动画

### Seeed Studio reTerminal D1001（1280 × 800 @2x 宽屏）

![Seeed Studio reTerminal D1001 界面总览](docs/images/d1001-gallery.png)

- 3 × 2 宽屏一屏容纳 5 路账号与今日 Token 总览，原生 `@2x` 字库与图标锐利渲染
- 宽屏四象限工作台，同屏监控 4 个并发智能体任务
- 双 PSRAM 帧缓冲 + VSYNC 异步刷新架构，实测稳定 50+ FPS，滑出菜单跟手连续
- 亮度与音量滑条拖动期间仅更新内存态，松手时写入 NVS 保证动画流畅

## 系统架构与数据流

![系统数据流与隐私边界架构](docs/images/system-architecture.png)

### 工作台本机数据源（`bridge/work_status.py`）

| 来源 | 读取路径 | 状态判定与稳定性机制 |
| --- | --- | --- |
| Codex | `~/.codex/thread_history_1.sqlite`、`state_5.sqlite` | 当前轮次、命令前缀分类、提问与完成标记，过滤归档及后台自动审批 |
| Claude Code | `~/.claude/projects/*/*.jsonl` | 128 KB → 8 MB 自适应末尾扩窗，兼容超大附件与超长单行，识别 `api-request` 与启动事件 |
| Cursor | `~/.cursor/projects/*/agent-transcripts/*/*.jsonl` | 会话记录与轮次结果，用时从首次观察到任务开始计算 |
| Antigravity | `~/.gemini/antigravity*/conversation_summaries.db` | 1 秒 SQLite 锁等待 + 10 秒空闲确认防抖 + 20 秒瞬时错误状态保留 |

设备端同时具备双层提示音保护：当桥接返回的 `unavailable` 列表非空时跳过消失完成音；任务从列表消失需连续两次轮询确认后才播放完成音。

## 双硬件平台规格对比

| 特性 | M5Stack CoreP4X + StackChan | Seeed Studio reTerminal D1001 |
| --- | --- | --- |
| 主控芯片 | ESP32-P4 | ESP32-P4 |
| 屏幕分辨率 | 480 × 480（`@1x`） | 1280 × 800（`@2x`，逻辑 640 × 400） |
| 渲染管线 | PocketJS + ESP32-P4 PPA 2D | PocketJS + PPA 2D + 双 PSRAM FB VSYNC |
| 刷新表现 | 60 Hz 驱动 | 实测 50+ FPS |
| 无线连接 | ESP32-C6 via SDIO (`esp-hosted-mcu`) | ESP32-C6 via SDIO (`esp-hosted-mcu`) |
| 特色外设 | 两轴舵机、机身 RGB 灯带、电容摸头、扬声器 | 宽屏触控、扬声器 |
| 固件目录 | [`firmware-corep4x/`](firmware-corep4x/README.md) | [`firmware-d1001/`](firmware-d1001/README.md) |
| App 镜像体积 | ~9.0 MB（12 MB 分区，余 26%） | ~13.7 MB（24 MB 分区，余 43%） |

## 仓库目录结构

```text
esp32-p4-ai-desk-companion/
├── bridge/                  # Mac 局域网只读桥接服务（Python 3.9+ 标准库）与网页预览
│   ├── server.py            # HTTP API（:8747 设备鉴权接口 / :8746 浏览器预览）
│   ├── work_status.py       # 多智能体本地状态提取、防抖与扩窗解析
│   ├── web/                 # 网页端预览与提示音试听资源
│   ├── device/              # 历史 UIFlow2 版本参考代码
│   └── tests/               # 99 项单元测试
├── firmware-corep4x/        # M5Stack CoreP4X + StackChan 原生 PocketJS 固件
├── firmware-d1001/          # Seeed Studio reTerminal D1001 原生 PocketJS 固件
└── docs/images/             # README 展示图与系统架构图
```

## 快速开始

### 1. 启动 Mac 桥接服务

环境要求：Python 3.9+（仅依赖标准库），本机已安装并运行 [Magpie](https://usemagpie.ai/docs/zh/quota)（默认端口 `3425`）。

```bash
cd bridge
cp .env.example .env
python3 -c 'import secrets; print(secrets.token_urlsafe(32))'
```

将生成的配对码写入 `bridge/.env` 的 `COMPANION_TOKEN`，然后启动设备只读接口（将示例 IP 替换为 Mac 的局域网 IPv4）：

```bash
python3 server.py --device-only --device-bind 192.168.1.20
```

如需同时在浏览器里预览与试听提示音：

```bash
python3 server.py --port 8746 --device-bind 192.168.1.20
```

### 2. 编译并烧录固件

环境要求：[Bun](https://bun.sh)、ESP-IDF 6.1、以及对应板卡的 `esp-hosted-mcu` 组件（可通过环境变量 `ESP_HOSTED_COMPONENT` 指定，或放置于仓库根目录 `vendor/esp-hosted-mcu`）。

以 **CoreP4X** 为例（**reTerminal D1001** 将目录替换为 `firmware-d1001`）：

```bash
cd firmware-corep4x
bun install
cp .env.example .env
# 在 .env 中填入 BRIDGE_HOST、COMPANION_TOKEN（可选填入默认 WIFI_SSID / WIFI_PASSWORD）

bun run check && bun run build
```

首次烧录请刷写完整工程（含分区表与引导程序）；日常迭代推荐使用 `app-flash` 仅更新应用分区，保留已保存的 Wi-Fi、亮度与音量配置：

```bash
source /path/to/esp-idf/export.sh
idf.py -C dist/runtime/idf-project -B dist/runtime/idf-build -p /dev/cu.usbmodem<PORT> app-flash
```

### 3. 首次开机与常用手势

- **配网**：从屏幕顶部向下滑动打开控制中心 → 点击「Wi-Fi 设置」选择网络并输入密码，连接成功后自动存入 NVS 断电保留。
- **浏览额度**：左右滑动切换分页（CoreP4X），点击任意账号或今日 Token 卡片进入详情页。
- **返回手势**：点击左上角箭头或从屏幕左右边缘向内滑动返回上一页。
- **互动（CoreP4X）**：轻摸 StackChan 顶部感应区或点按左上角团团头像触发互动表情与舵机动作。

## 测试与离线界面预览

运行 Mac 桥接服务全部单元测试（99 项用例）：

```bash
cd bridge && python3 -m unittest discover -s tests -v
```

离线渲染 CoreP4X 全套模拟器截图（需先完成 `bun run build`）：

```bash
cd firmware-corep4x && bun scripts/render-screens.ts
```

## 更多文档

- [bridge/README.md](bridge/README.md) — Mac 桥接接口、Antigravity 双池刷新与浏览器预览说明
- [firmware-corep4x/README.md](firmware-corep4x/README.md) — M5Stack CoreP4X + StackChan 固件与硬件特性说明
- [firmware-d1001/README.md](firmware-d1001/README.md) — Seeed Studio reTerminal D1001 宽屏固件说明
