import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import { LIGHT_MODES } from "../lightsMeta.ts";
import { COLORS } from "../theme.ts";

export function ControlCenter(props: {
  openProgress: Accessor<number>;
  wifiState: Accessor<string>;
  wifiSsid: Accessor<string>;
  syncTime: Accessor<string>;
  syncing: Accessor<boolean>;
  brightness: Accessor<number>;
  volume: Accessor<number>;
  lightMode: Accessor<number>;
  bodyState: Accessor<string>;
  onOpenWifi: () => void;
  onSyncNow: () => void;
  onOpenServo: () => void;
  onOpenLights: () => void;
  onClose: () => void;
}) {
  const y = () => (props.openProgress() - 1) * 480;
  const wifiLabel = () => {
    if (props.wifiState() === "online") return props.wifiSsid() || "已连接";
    if (props.wifiState() === "connecting" || props.wifiState() === "dhcp") return "连接中";
    if (props.wifiState() === "hw_error") return "模块异常";
    return "未连接";
  };
  const syncNote = () => {
    if (props.syncing()) return "同步中";
    if (props.syncTime() !== "—") return `上次同步 ${props.syncTime()}`;
    return "等待同步";
  };
  const servoNote = () => {
    const s = props.bodyState();
    if (s === "unavailable" || s === "fault") return "设备暂时不可用";
    if (s === "warming") return "正在读取位置";
    return "调整机头朝向";
  };
  const lightLabel = () => LIGHT_MODES[props.lightMode()] ?? LIGHT_MODES[0]!;

  const brFillW = () => Math.round((448 * props.brightness()) / 100);
  const volFillW = () => Math.round((448 * props.volume()) / 100);

  return (
    <View
      class="absolute w-[480px] h-[480px] bg-[#111329] px-[16px] flex-col"
      style={{
        insetL: 0,
        insetT: 0,
        translateY: y(),
        opacity: Math.min(1, props.openProgress() * 1.4),
        zIndex: 30,
      }}
    >
      <View class="w-[448px] h-[70px] px-[6px] flex-row items-center justify-between">
        <Text class="text-[28px] font-bold text-[#f9f9ff]">控制中心</Text>
        <View
          class="w-[75px] h-[50px] overflow-hidden relative active:opacity-80"
          focusable
          onPress={props.onClose}
        >
          <Image src={ICONS.mascot} class="absolute w-[128px] h-[64px]" style={{ insetL: 0, insetT: 0 }} />
        </View>
      </View>

      <View class="flex-row gap-[12px] w-[448px] mb-[12px]">
        <View
          class="w-[218px] h-[112px] rounded-[24px] bg-[#94cbff] px-[17px] py-[10px] flex-col justify-between relative active:opacity-80"
          focusable
          onPress={props.onOpenWifi}
        >
          <Image src={ICONS.wifiDark} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <View class="absolute" style={{ insetR: 10, insetT: 10 }}>
            <Image src={ICONS.rightDark} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          </View>
          <View class="flex-col">
            <Text class="text-2xl font-bold text-[#162c48]">Wi-Fi 设置</Text>
            <Text class="text-base text-[#162c48] mt-[2px]">
              {wifiLabel().length > 13 ? wifiLabel().slice(0, 12) + "…" : wifiLabel()}
            </Text>
          </View>
        </View>

        <View
          class="w-[218px] h-[112px] rounded-[24px] bg-[#94f1d2] px-[17px] py-[10px] flex-col justify-between relative active:opacity-80"
          focusable
          onPress={props.onSyncNow}
        >
          <Image src={ICONS.refreshDark} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <View class="flex-col">
            <Text class="text-2xl font-bold text-[#0b3838]">
              {props.syncing() ? "同步中" : "立即同步"}
            </Text>
            <Text class="text-base text-[#0b3838] mt-[2px]">{syncNote()}</Text>
          </View>
        </View>
      </View>

      <View class="flex-row gap-[12px] w-[448px] mb-[12px]">
        <View
          class="w-[218px] h-[112px] rounded-[24px] bg-[#242840] px-[17px] py-[10px] flex-col justify-between relative active:opacity-80"
          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
          focusable
          onPress={props.onOpenServo}
        >
          <Image src={ICONS.aim} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <View class="absolute" style={{ insetR: 10, insetT: 10 }}>
            <Image src={ICONS.right} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          </View>
          <View class="flex-col">
            <Text class="text-2xl font-bold text-[#f9f9ff]">舵机校准</Text>
            <Text class="text-base text-[#c0c4de] mt-[2px]">{servoNote()}</Text>
          </View>
        </View>

        <View
          class="w-[218px] h-[112px] rounded-[24px] bg-[#242840] px-[17px] py-[10px] flex-col justify-between relative active:opacity-80"
          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
          focusable
          onPress={props.onOpenLights}
        >
          <Image src={ICONS.spectrum} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <View class="absolute" style={{ insetR: 10, insetT: 10 }}>
            <Image src={ICONS.right} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          </View>
          <View class="flex-col">
            <Text class="text-2xl font-bold text-[#f9f9ff]">机身灯效</Text>
            <Text class="text-base text-[#c0c4de] mt-[2px]">{lightLabel()}</Text>
          </View>
        </View>
      </View>

      {/* Brightness slider (y = 318..376) */}
      <View
        class="w-[448px] h-[58px] rounded-[29px] bg-[#242840] overflow-hidden justify-center relative"
        debugName="brightness-slider"
      >
        <View
          class="absolute h-[58px] rounded-[29px] bg-[#ffdda1]"
          style={{ insetL: 0, insetT: 0, width: Math.max(0, brFillW()) }}
        />
        <View class="w-[448px] px-[19px] flex-row items-center justify-between">
          <View class="flex-row items-center gap-[8px]">
            <Image
              src={props.brightness() >= 10 ? ICONS.sun : ICONS.sunLight}
              class="w-[32px] h-[32px]"
              style={{ shrink: 0 }}
            />
            <Text
              class="text-xl font-bold"
              style={{ textColor: props.brightness() >= 28 ? COLORS.sunInk : COLORS.text }}
            >
              屏幕亮度
            </Text>
          </View>
          <View
            class="px-[12px] h-[36px] rounded-[18px] items-center justify-center"
            style={{
              bgColor: props.brightness() >= 90 ? "transparent" : COLORS.night,
              opacity: props.brightness() >= 90 ? 1 : 0.85,
            }}
          >
            <Text
              class="text-xl font-bold"
              style={{ textColor: props.brightness() >= 90 ? COLORS.sunInk : COLORS.sun }}
            >
              {props.brightness()}%
            </Text>
          </View>
        </View>
      </View>

      {/* Volume slider (y = 386..444) */}
      <View
        class="w-[448px] h-[58px] rounded-[29px] bg-[#242840] overflow-hidden justify-center relative mt-[10px]"
        debugName="volume-slider"
      >
        <View
          class="absolute h-[58px] rounded-[29px] bg-[#cdbdff]"
          style={{ insetL: 0, insetT: 0, width: Math.max(0, volFillW()) }}
        />
        <View class="w-[448px] px-[19px] flex-row items-center justify-between">
          <View class="flex-row items-center gap-[8px]">
            <Image
              src={props.volume() > 0 ? ICONS.speaker : ICONS.silent}
              class="w-[32px] h-[32px]"
              style={{ shrink: 0 }}
            />
            <Text
              class="text-xl font-bold"
              style={{ textColor: props.volume() >= 28 ? COLORS.sunInk : COLORS.text }}
            >
              提示音量
            </Text>
          </View>
          <View
            class="px-[12px] h-[36px] rounded-[18px] items-center justify-center"
            style={{
              bgColor: props.volume() >= 90 ? "transparent" : COLORS.night,
              opacity: props.volume() >= 90 ? 1 : 0.85,
            }}
          >
            <Text
              class="text-xl font-bold"
              style={{ textColor: props.volume() >= 90 ? COLORS.sunInk : COLORS.lilac }}
            >
              {props.volume()}%
            </Text>
          </View>
        </View>
      </View>

      <View
        class="w-[448px] h-[36px] items-center justify-center active:opacity-80"
        focusable
        onPress={props.onClose}
      >
        <View class="w-[88px] h-[6px] rounded-[3px] bg-[#c0c4de]" />
      </View>
    </View>
  );
}
