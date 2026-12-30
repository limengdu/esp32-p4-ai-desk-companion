import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import { COLORS } from "../theme.ts";

export function ControlCenter(props: {
  openProgress: Accessor<number>;
  wifiState: Accessor<string>;
  wifiSsid: Accessor<string>;
  wifiIp: Accessor<string>;
  bridgeHost: Accessor<string>;
  syncTime: Accessor<string>;
  syncing: Accessor<boolean>;
  brightness: Accessor<number>;
  volume: Accessor<number>;
  onOpenWifi: () => void;
  onSyncNow: () => void;
  onClose: () => void;
}) {
  const y = () =>
    props.openProgress() <= 0.005
      ? -420
      : Math.round((props.openProgress() - 1) * 400);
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

  const brFillW = () => Math.round((600 * props.brightness()) / 100);
  const volFillW = () => Math.round((600 * props.volume()) / 100);

  return (
    <View
      class="absolute w-[640px] h-[400px] bg-[#111329] px-[20px] flex-col"
      style={{
        insetL: 0,
        insetT: 0,
        translateY: y(),
        zIndex: 30,
      }}
    >
      <View class="w-[600px] h-[56px] flex-row items-center justify-between">
        <Text class="text-[22px] font-bold text-[#f9f9ff]">控制中心</Text>
        <View
          class="w-[54px] h-[36px] overflow-hidden relative active:opacity-80"
          focusable
          onPress={props.onClose}
        >
          <Image src={ICONS.mascot} class="absolute w-[92px] h-[46px]" style={{ insetL: 0, insetT: 0 }} />
        </View>
      </View>

      {/* Top 3-Column Quick Action Cards */}
      <View class="flex-row gap-[12px] w-[600px] mb-[18px]">
        <View
          class="w-[192px] h-[118px] rounded-[22px] bg-[#94cbff] px-[16px] py-[14px] flex-col justify-between relative active:opacity-80"
          focusable
          onPress={props.onOpenWifi}
        >
          <Image src={ICONS.wifiDark} class="w-[26px] h-[26px]" style={{ shrink: 0 }} />
          <View class="absolute" style={{ insetR: 12, insetT: 12 }}>
            <Image src={ICONS.rightDark} class="w-[22px] h-[22px]" style={{ shrink: 0 }} />
          </View>
          <View class="flex-col">
            <Text class="text-[18px] font-bold text-[#162c48]">Wi-Fi 设置</Text>
            <Text class="text-[14px] text-[#162c48] mt-[2px]">
              {wifiLabel().length > 13 ? wifiLabel().slice(0, 12) + "…" : wifiLabel()}
            </Text>
          </View>
        </View>

        <View
          class="w-[192px] h-[118px] rounded-[22px] bg-[#94f1d2] px-[16px] py-[14px] flex-col justify-between active:opacity-80"
          focusable
          onPress={props.onSyncNow}
        >
          <Image src={ICONS.refreshDark} class="w-[26px] h-[26px]" style={{ shrink: 0 }} />
          <View class="flex-col">
            <Text class="text-[18px] font-bold text-[#0b3838]">
              {props.syncing() ? "同步中" : "立即同步"}
            </Text>
            <Text class="text-[14px] text-[#0b3838] mt-[2px]">{syncNote()}</Text>
          </View>
        </View>

        <View
          class="w-[192px] h-[118px] rounded-[22px] bg-[#242840] px-[16px] py-[14px] flex-col justify-between"
          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
        >
          <Text class="text-[14px] font-bold text-[#94f1d2]">reTerminal D1001</Text>
          <View class="flex-col gap-[3px]">
            <Text class="text-[14px] text-[#c0c4de]">IP {props.wifiIp() || "—"}</Text>
            <Text class="text-[14px] text-[#c0c4de]">{props.bridgeHost()}:8747</Text>
          </View>
        </View>
      </View>

      {/* Brightness slider (y = 192..258) */}
      <View class="w-[600px] h-[66px] rounded-[33px] bg-[#242840] overflow-hidden justify-center relative">
        <View
          class="absolute h-[66px] rounded-[33px] bg-[#ffdda1]"
          style={{ insetL: 0, insetT: 0, width: Math.max(0, brFillW()) }}
        />
        <View class="w-[600px] px-[22px] flex-row items-center justify-between">
          <View class="flex-row items-center gap-[10px]">
            <Image
              src={props.brightness() >= 10 ? ICONS.sun : ICONS.sunLight}
              class="w-[26px] h-[26px]"
              style={{ shrink: 0 }}
            />
            <Text
              class="text-[18px] font-bold"
              style={{ textColor: props.brightness() >= 28 ? COLORS.sunInk : COLORS.text }}
            >
              屏幕亮度
            </Text>
          </View>
          <View
            class="px-[14px] h-[36px] rounded-[18px] items-center justify-center"
            style={{
              bgColor: props.brightness() >= 90 ? "#00000000" : COLORS.night,
            }}
          >
            <Text
              class="text-[18px] font-bold"
              style={{ textColor: props.brightness() >= 90 ? COLORS.sunInk : COLORS.sun }}
            >
              {props.brightness()}%
            </Text>
          </View>
        </View>
      </View>

      {/* Volume slider (y = 274..340) */}
      <View class="w-[600px] h-[66px] rounded-[33px] bg-[#242840] overflow-hidden justify-center relative mt-[16px]">
        <View
          class="absolute h-[66px] rounded-[33px] bg-[#cdbdff]"
          style={{ insetL: 0, insetT: 0, width: Math.max(0, volFillW()) }}
        />
        <View class="w-[600px] px-[22px] flex-row items-center justify-between">
          <View class="flex-row items-center gap-[10px]">
            <Image
              src={props.volume() > 0 ? ICONS.speaker : ICONS.silent}
              class="w-[26px] h-[26px]"
              style={{ shrink: 0 }}
            />
            <Text
              class="text-[18px] font-bold"
              style={{ textColor: props.volume() >= 28 ? COLORS.sunInk : COLORS.text }}
            >
              提示音量
            </Text>
          </View>
          <View
            class="px-[14px] h-[36px] rounded-[18px] items-center justify-center"
            style={{
              bgColor: props.volume() >= 90 ? "#00000000" : COLORS.night,
            }}
          >
            <Text
              class="text-[18px] font-bold"
              style={{ textColor: props.volume() >= 90 ? COLORS.sunInk : COLORS.lilac }}
            >
              {props.volume()}%
            </Text>
          </View>
        </View>
      </View>

      <View
        class="w-[600px] h-[54px] items-center justify-center active:opacity-80"
        focusable
        onPress={props.onClose}
      >
        <View class="w-[100px] h-[6px] rounded-[3px] bg-[#c0c4de]" />
      </View>
    </View>
  );
}
