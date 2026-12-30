---
name: 团团 · Magpie Companion
description: CoreP4X 方屏的常驻额度面板与网页机身预览。
colors:
  ice: "#94f1d2"
  leaf: "#7defc3"
  deep: "#0b3838"
  shade: "#285a56"
  lilac: "#cdbdff"
  wifi: "#94cbff"
  wifi-ink: "#162c48"
  amber: "#ffbd73"
  sun: "#ffdda1"
  sun-ink: "#000000"
  night: "#111329"
  surface: "#242840"
  preview: "#263e4b"
  strip: "#202235"
  strip-inset: "#0e1220"
  edge: "#393e5b"
  track: "#444966"
  divider: "#3a405f"
  text: "#f9f9ff"
  soft: "#c0c4de"
  paper: "#f5f5ee"
  ink: "#253338"
  muted: "#58686b"
  line: "#d5dbd4"
  mat: "#e0e9e4"
typography:
  display:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "40px"
    fontWeight: 730
    lineHeight: 1.04
    letterSpacing: "-0.04em"
  balance:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "40px"
    fontWeight: 710
    lineHeight: 1.1
    letterSpacing: "-0.04em"
  dial:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "31px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.04em"
  headline:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "28px"
    fontWeight: 680
    lineHeight: 1.2
    letterSpacing: "0.01em"
  title:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "22px"
    fontWeight: 670
    lineHeight: "29px"
    letterSpacing: "-0.025em"
  slider:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "21px"
    fontWeight: 620
    lineHeight: 1.2
  body:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  reading:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "19px"
    fontWeight: 680
    lineHeight: 1.2
  label:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", sans-serif'
    fontSize: "17.3px"
    fontWeight: 520
    lineHeight: 1.2
    letterSpacing: "-0.022em"
  web-action:
    fontFamily: 'Montserrat, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Helvetica Neue", sans-serif'
    fontSize: "14px"
    fontWeight: 580
rounded:
  swatch: "5px"
  small: "8px"
  effect: "17px"
  option: "18px"
  card: "24px"
  brightness: "29px"
  action: "33px"
spacing:
  gap: "10px"
  tile-gap: "12px"
  card-inline: "14px"
  sheet-inline: "16px"
  detail-inline: "20px"
components:
  card-account:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.title}"
    rounded: "{rounded.card}"
    padding: "13px 14px 11px"
    width: "225px"
    height: "197px"
  card-daily:
    backgroundColor: "{colors.ice}"
    textColor: "{colors.deep}"
    typography: "{typography.display}"
    rounded: "{rounded.card}"
    padding: "13px 14px 11px"
    width: "225px"
    height: "197px"
  quota-meter:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.small}"
    height: "4px"
  quota-meter-low:
    backgroundColor: "{colors.amber}"
    rounded: "{rounded.small}"
    height: "4px"
  weekly-dial:
    textColor: "{colors.text}"
    typography: "{typography.dial}"
    size: "100px"
  nav-detail:
    backgroundColor: "{colors.night}"
    textColor: "{colors.text}"
    padding: "0 14px"
    height: "68px"
  tile-control:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: "10px 17px"
    height: "112px"
    width: "218px"
  tile-wifi:
    backgroundColor: "{colors.wifi}"
    textColor: "{colors.wifi-ink}"
    rounded: "{rounded.card}"
    padding: "10px 17px"
    height: "112px"
    width: "218px"
  tile-sync:
    backgroundColor: "{colors.ice}"
    textColor: "{colors.deep}"
    rounded: "{rounded.card}"
    padding: "10px 17px"
    height: "112px"
    width: "218px"
  slider-brightness:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.slider}"
    rounded: "{rounded.brightness}"
    width: "448px"
    height: "58px"
  slider-volume:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.slider}"
    rounded: "{rounded.brightness}"
    width: "448px"
    height: "58px"
  button-option:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.option}"
    padding: "13px 18px"
    width: "100%"
  button-option-selected:
    backgroundColor: "{colors.ice}"
    textColor: "{colors.deep}"
    rounded: "{rounded.option}"
    padding: "13px 18px"
    width: "100%"
  button-effect:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.effect}"
    padding: "10px 18px 16px"
    width: "218px"
    height: "72px"
  button-effect-selected:
    backgroundColor: "{colors.preview}"
    textColor: "{colors.text}"
    rounded: "{rounded.effect}"
    padding: "10px 18px 16px"
    width: "218px"
    height: "72px"
  web-source:
    textColor: "{colors.muted}"
    typography: "{typography.web-action}"
    rounded: "{rounded.small}"
    padding: "9px 4px"
  web-source-selected:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.web-action}"
    rounded: "{rounded.small}"
    padding: "9px 4px"
---

# Design System: 团团 · Magpie Companion

## Overview

**Creative North Star: "团团的桌面仪表盘"**

团团在屏幕左上角探出头，右侧的同步时间告诉人们读数有多新。夜蓝底上，每个账号占一格，低头一瞥就能看出还有多少额度。

两页共用右下角的薄荷色总量卡。翻页时它留在原位，便于把单个账号与全天用量放在一起看。点开详情后，账号名留在顶端，读数和恢复时间在下面滚动。

**Key Characteristics:**

- 用横条比较多项额度，用圆环读单个周期。
- 用固定的数字列对齐剩余百分比。
- 团团的表情出现在顶栏和互动视图，卡片留给读数。

## Colors

夜蓝方屏嵌在浅灰绿机身里。屏内用亮色突出总量、剩余比例和需要处理的状态。

### Primary

冰薄荷铺在今日总量卡和立即同步按钮上，松绿显示主读数，灰松绿标注费用、请求等明细。青薄荷用于正常的单周期圆环、模型详情进度和同步成功图标。

### Secondary

淡紫标记多项额度横条、舵机校准图标和可展开的周期估算。Wi-Fi 设置以晴蓝为底，配深海蓝文字。

### Tertiary

杏橙提示低额度、上次读数和重新读取操作。屏幕亮度用浅金，提示音量用淡紫。两条滑杆的标题在 0% 时用白字，在 1% 到 100% 时用黑字。

### Neutral

夜蓝作整屏底色，靛蓝承托账号和设置。蓝灰边线勾出轮廓，蓝灰底轨表示额度全长，暮蓝分隔线划分模型。雪白显示主读数，雾紫灰显示周期和时间。网页以米白衬托薄雾绿点阵，青墨和灰青区分标题与说明，浅灰绿分开操作区域。

### Named Rules

**The 低额度提示 Rule.** 按四舍五入后的剩余百分比判断。显示 30% 及以下时，横条和对应读数、双周期读数或圆环弧线转为杏橙。大于零且不足 1% 的读数显示为 `<1%`。

## Typography

英文和等宽排列的数字使用 Montserrat。网页方屏的中文依次选用苹方、冬青黑体和无衬线字体。字号按 480 像素画布计算。

### Hierarchy

- **Display** 今日总量（40 px，730）和可用余额（40 px，710）占据卡片主行。单周期百分比（31 px，700）居中放在圆环内。
- **Headline** 额度池标题（28 px，680）和控制中心标题（27 px，650）标识当前位置。
- **Title** 账号标题（22 px，670）与图标并排。详情顶栏将标题加大到 24 px。
- **Body** 屏幕正文（20 px，行高 1.2）用于常规说明。
- **Label** 横条标签（17.3 px，520）配右侧百分比（19 px，680）。总量明细的标签与数值分别使用 17 px 和 18 px。

**The 数字列对齐 Rule.** 按读数的宽度保留右端空间。网页将超长名称限制在左侧标签区，开启动效时文字在区内往返滚动。

## Layout

方屏（480 × 480 px）顶部留出 66 px。下方两行两列，每格 225 × 197 px，列间、行间、左右和底部留白均为 10 px。账号卡内边距上 13 px、左右 14 px、下 11 px，正文可用宽度为 197 px。

控制中心两侧各留 16 px，四个操作块（218 × 112 px）之间相隔 12 px。详情顶栏高 68 px，正文两侧各留 20 px。

网页工作区居中，最宽 1264 px。桌面左侧呈现机身，右侧放用量来源和操作。宽度降到 800 px 时缩小列距，620 px 时改为机身在上、操作在下，359 px 时再收窄外边距。方屏整体等比缩放，卡片保持两列。

## Elevation & Depth

**The 轮廓分层 Rule.** 深色卡片靠浅色内描边与夜蓝底分开，明亮的总量卡和同步按钮靠底色区分。

账号卡用浅靛蓝向靛蓝过渡，右下角总量卡以浅薄荷向青绿过渡。网页预览用内侧高光、下缘暗部和底座投影表现机身厚度。用量来源的选中项有一层浅阴影。

## Shapes

方形屏幕内，账号卡和控制块共用大圆角（24 px），设置选项用中圆角（18 px）。额度横条在总览高 4 px，在模型详情高 6 px，末端圆润。两条滑轨两端呈半圆（半径 29 px）。

## Components

### 额度池与详情

团团头像、标题和同步状态围绕中央下拉箭头排列。左右滑动切换两页，每页三个账号。点按卡片后，顶栏保留返回箭头、账号名和可用的套餐信息。正文纵向滚动，从任一侧边缘向内滑动或点箭头即可返回原页。

### 账号卡

多项额度按行显示标签、剩余百分比和横条。单周期卡把圆环、可重置次数和恢复时间排在一起。Antigravity 分两组显示 Gemini 和 Claude & GPT，每组并排显示周额度与五小时额度。余额卡以金额或积分为主，下面补充读取时间和最近使用时间。读取失败时在原卡内显示状态和独立的「重新读取」按钮。网页为这个按钮保留至少 45 px 的触控高度。

### 今日 Token

两页的右下角显示同一份今日总量。主行采用紧凑数字，下面按数据可用情况依次列出费用、请求、缓存命中、输入和输出。

### 控制中心

从顶部下拉或点按下拉箭头打开控制中心。上排是 Wi-Fi 设置和立即同步，下排是舵机校准和机身灯效。下方依次是亮度与音量，两条滑杆均为 448 × 58 px，间隔 10 px，读数固定靠右。拖动音量滑杆时更新读数，松手保存并试听，0% 时显示静音图标。向上滑动或点底部横柄收起。网页与设备分别保存音量。

### 机身灯效

顶栏右侧两组光点对应左右灯带，每组 6 颗。分类栏高 48 px，薄荷色标明当前分类。每类六个选项按两列三行排列，每个选项宽 218 px、高 72 px，名称下方有六段色样。预览中的选项用青灰底、薄荷描边和对勾标明。底栏显示「取消」和带灯效名称的「应用」，切换分类时保留当前预览。

### 交互反馈

网页方屏内按钮按下时亮度降至 85%，键盘聚焦时出现内侧杏橙描边（3 px）。亮度和音量滑杆聚焦时显示雪白外框（2 px）。控制中心从顶部滑入（200 ms），团团头像轻微偏转（140 ms）。系统开启减少动态效果时，界面直接显示目标状态。

### 网页用量来源

浅灰绿分段控件以米白底标识当前来源。切换到示例数据后，刷新按钮以较低透明度显示并暂停响应。

## Do's and Don'ts

### Do

- **Do** 翻页时保持今日总量的位置和读数格式。
- **Do** 把同步状态写在总览顶栏，把账号自己的上次读数标记放在账号名旁。
- **Do** 详情保留返回箭头和双侧边缘手势，返回时恢复原页。
