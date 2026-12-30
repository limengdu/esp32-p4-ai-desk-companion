# CoreP4X 屏幕程序

程序运行在 CoreP4X 版 UIFlow2 的 MicroPython 环境中，通过 A172 无线扩展连接 Mac。每页左上、右上和左下显示账号，右下显示今日 Token 总计，顶部显示同步时间。时间以北京时间显示。Mac 暂时断线时，设备会保留本次开机最后收到的数据并自动重连。

## 配对

1. 按[项目说明](../README.md)开启 Mac 的设备只读接口，记下 Mac 的局域网 IPv4 地址及项目专用配对码。
2. 将此目录的 `.env.example` 复制为 `.env`。在 `BRIDGE_HOST` 填 Mac 的地址，在 `COMPANION_TOKEN` 填相同的配对码。默认端口是 `8747`。`WIFI_SSID` 和 `WIFI_PASSWORD` 留空。

## 安装到已有 UIFlow2 的设备

1. 用 USB 数据线连接 CoreP4X 调试口，在 UIFlow2 的控制器列表选 CoreP4X，打开 `WebTerminal`（USB 终端），选择对应设备。
2. 在终端的设备文件管理器打开 `/flash`，将已有的 `boot.py` 和 `main.py` 导出备份，再上传下表中的文件。

   | 本地文件 | 设备位置 |
   | --- | --- |
   | `boot.py` | `/flash/boot.py` |
   | `main.py` | `/flash/main.py` |
   | `panel.py` | `/flash/panel.py` |
   | `panel.bin` | `/flash/panel.bin` |
   | `work.py` | `/flash/work.py` |
   | `work.bin` | `/flash/work.bin` |
   | `../web/sounds/waiting.wav` | `/flash/waiting.wav` |
   | `../web/sounds/failed.wav` | `/flash/failed.wav` |
   | `../web/sounds/finished.wav` | `/flash/finished.wav` |
   | `../web/lights.bin` | `/flash/lights.bin` |
   | `detail_view.py` | `/flash/detail_view.py` |
   | `companion_motion.py` | `/flash/companion_motion.py` |
   | `stackchan_body.py` | `/flash/stackchan_body.py` |
   | `zh-CN.json` | `/flash/zh-CN.json` |
   | `.env` | `/flash/.env` |

   在 Mac 文件选择窗口按 `Command + Shift + .` 可以显示 `.env`。
3. 原厂固件首次安装后，重启设备即可进入配网菜单。已保存 Wi-Fi 的设备可将 **Boot Option** 设为 **Only network setup**（模式 2），保存并重启，直接连接已保存的网络并启动团团。[CoreP4X 官方安装与启动说明](https://docs.m5stack.com/en/uiflow2/corep4x/program)

## 在 CoreP4X 屏幕上连接 Wi-Fi

1. 首次开机，或模式 2 下尚未保存 Wi-Fi 名称时，设备会自动打开原厂菜单。点左下角 **Network**，选 **Wi-Fi**，再点 **Select network**。
2. 选择与 Mac 在同一局域网的 2.4 GHz Wi-Fi，在屏幕键盘输入密码，点 **Connect**。要重新扫描，点 **Refresh**。
3. 看到 **Connected** 后重启设备。团团会用刚保存的 Wi-Fi 自动连接 Mac，立即获取账号和今日用量。正常同步后每 15 分钟更新，连接失败时每分钟重试。恢复时间采用北京时间。[原厂配网页面](https://github.com/m5stack/uiflow-micropython/blob/a61a294/m5stack/modules/startup/corep4x_ui.py) · [原厂连接与保存逻辑](https://github.com/m5stack/uiflow-micropython/blob/a61a294/m5stack/modules/startup/corep4x.py)

日常使用时给团团独立供电即可。设备通过 Wi-Fi 向 Mac 的只读接口请求数据，Mac 需要保持唤醒，运行 Magpie 和设备接口，并能从当前局域网访问。如果 Mac 的局域网地址变化，将设备的 `BRIDGE_HOST` 和 Mac 服务的 `--device-bind` 同步改为新地址。

更换网络时，从额度页顶部向下划，点「Wi-Fi 设置」再点「进入配网」。团团会重启进入系统配网界面。连接完成后再重启一次即可回到额度页。

## 在屏幕上操作

- 额度页左右划动翻页。左上角的团团可以点按，约四秒后自动返回，也可轻点屏幕提前返回。
- Cursor 左侧滚动显示过长的周期名，右侧固定显示剩余比例。ChatGPT 圆环显示周额度。Antigravity 分列 Gemini 和 Claude & GPT 的周额度和 5 小时额度。剩余比例按整数显示，正数不足 1% 时显示「<1%」，显示值为 30% 或更低时使用琥珀色。DeepSeek 位于第二页开头。
- 右下角「今日 Token」汇总全部账号。点开可查看精确用量、缓存读写、计价与失败情况。零用量显示「0」。统计以北京时间的自然日为准。
- 点卡片查看详情，上下拖动阅读。点「周期容量估算」或「各次重置有效期」展开。点左上角箭头，或从左、右侧边缘向内滑动，返回原来的额度页。
- 从顶部向下划或点顶部下箭头打开控制中心。点「立即同步」请求最新读数，点「机身灯效」预览并选择灯光。拖动亮度条调整屏幕亮度。0% 对应最低可见背光，方便在暗处重新调亮。向上划或轻点底部横条返回。
- 显示「校验失败」时，核对设备与项目根目录两个 `.env` 的配对码。显示「等待电脑」时，核对 Mac 地址、设备接口和两端 Wi-Fi。

## 工作台与提示音

有任务运行或等待确认时，工作台自动置前。每页最多显示四个任务，超过四个可左右划动或点右上角的页数。每张卡片显示两条最近的操作和用时。点任务查看带时间的记录，从屏幕侧边向内划返回。正在操作控制中心或额度详情时，返回首页即可查看工作台。

默认提示音是琴铃。等待确认时轻轻上扬再回落，出错时两声短音下行，任务成功时几个音依次叠起、自然收尾。每段都短于半秒。扬声器默认音量为 80%。

从屏幕顶部下拉，在「屏幕亮度」下方点按或拖动紫色「提示音量」滑杆。松手后设备保存音量，并按新音量播放一次完成音。调到 0% 即静音。点工作台右上角的扬声器图标可在静音和最近一次非零音量间切换，重启后保留设置。

每个任务成功完成时都会响一声，同一次刷新里完成的多个任务合并提示一次。同时出现多种状态变化时，优先提示出错，其次是等待确认。确认授权请在 Mac 上操作。

设备每 3 秒通过 Wi-Fi 单独读取工作状态。全部任务结束后保留结果约 3 秒，随后回到之前的额度页。连接中断约 10 秒后显示断线状态，持续约 45 秒则回到额度池，恢复连接后继续同步。

在项目根目录运行 `python3 scripts/build-chimes.py` 可生成琴铃音频。加上 `--style wood` 或 `--style bubble` 可生成木琴或水泡音色。默认输出目录是 `web/sounds/`，可用 `--out` 指定另一个目录。把选定目录中的三个 WAV 文件上传到设备的 `/flash/`，重启后生效。

## 屏幕素材

`panel.bin` 包含背景、图标、团团头像、圆环与界面字形。`work.bin` 包含工作台专用字形、标志和状态图标。使用随程序提供的素材包即可安装。更新字形或图标时，在已有 Playwright 和 Chromium 的 Mac 上从项目根目录运行 `node scripts/build-panel.cjs`，再将生成的 `device/panel.bin`、`device/work.bin` 与对应版本的界面程序一并上传。

## 搭配 StackChan 机身

轻碰机身顶部的三段触摸区，团团会放大表情并带动机头。沿触摸区向两个方向抚摸，分别触发点头和歪头。连续触发歪头时，方向左右交替。松开后，屏幕会回到原来的账号或用量详情。开机点头后，团团每隔 22 到 28 分钟主动做一次动作。每次互动结束后重新计时。待机时左上角的团团会轻轻探头。

固定好机身，让机头正对前方，两侧和上下留出转动空间。设备默认使用 `BODY_MOTION=1`。左右张望的目标角度各为 26°，转到一侧会停留约 0.8 秒。低头最多 10°，抬头最多 13°，随后回中。如需安静使用，设为 `BODY_MOTION=0` 后重启，机身触摸和屏幕表情仍可使用。

在控制中心点「舵机校准」，再点「开始校准」。蓝灯常亮时水平舵机会松开，轻轻将机头摆到正对底座的位置。如有阻力请停手。松手并保持静止后点「保存正中位置」。取消或等待 90 秒会结束校准。屏幕亮度、提示音量、灯效与保存的中位保存在设备上，重启后继续使用。首次校准前采用 `BODY_YAW_CENTER` 配置的水平中位，留空时使用开机位置。俯仰以开机姿态为准。

## 机身灯效

机身左右各有 6 颗彩灯。点「机身灯效」后，顶部左右两组光点与灯带同步。点任一款即可预览。轻摸头顶、再点一次当前灯效或点顶部光点，可以试播动态灯效的触摸反馈。选灯时摸头，屏幕会留在菜单里。点「应用」保存到设备，点「取消」、左上角箭头或从屏幕侧边滑回可恢复上次选择。

| 分类 | 选项 |
| --- | --- |
| 流光 | 彩虹流水、极光漫舞、海浪泡沫、落樱纷飞、双子流星、梦幻星云 |
| 互动 | 夏夜流萤、怦然心动、星空烟花、弹珠追逐、水滴涟漪、霓虹节拍 |
| 日常 | 壁炉余烬、月光呼吸、薄荷常亮、暖光常亮、自动轮播、关闭灯光 |

自动轮播依次播放 14 款动态灯效，每款 30 秒，末尾 1.6 秒逐渐过渡到下一款。两款常亮模式保持固定颜色，关闭灯光时保持熄灭。舵机校准使用独立的蓝色提示。

默认 `BODY_LIGHTS=1`。将其设为 `0` 可以停用灯带驱动。配置修改后将设备的 `.env` 上传到 `/flash` 并重启。

网页和设备共用 `web/lights.bin`。使用项目自带的文件即可。调整配色或动画后，在项目根目录运行 `python3 scripts/build-lights.py` 生成灯效文件，上传到 `/flash/lights.bin` 并重启。

适配按 M5-Bus 的针脚编号核对。CoreP4X 的 17、18 脚接内部 I²C 数据线（GPIO11）和时钟线（GPIO9），21、22 脚分别为舵机串口的发送（GPIO39）和接收（GPIO12），通信速率为 1 Mbps。驱动按机身扩展芯片的默认地址 `0x6F` 控制舵机电源。安装时按实物的朝向、固定孔位、供电和信号位置核对转接方式。[CoreP4X 引脚表](https://docs.m5stack.com/zh_CN/core/CoreP4X) · [StackChan 身体引脚表](https://docs.m5stack.com/zh_CN/StackChan) · [机身转接板原理图与结构文件](https://docs.m5stack.com/zh_CN/base/StackChan_Body)

显示与触摸使用 UIFlow2 自带的板级接口。[CoreP4X 编程指南](https://uiflow-micropython.readthedocs.io/en/stable/controllers/corep4x.html)
