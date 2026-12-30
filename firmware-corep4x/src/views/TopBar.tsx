import { Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import { COLORS } from "../theme.ts";
import type { FacePose } from "../tuantuanMotion.ts";

export function TopBar(props: {
  title: string;
  syncState: Accessor<string>;
  syncTime: Accessor<string>;
  syncing: Accessor<boolean>;
  pose: Accessor<FacePose>;
  workReturnSec?: Accessor<number>;
  onReturnWork?: () => void;
  onTapAvatar: () => void;
  onOpenCenter: () => void;
}) {
  const isLive = () => props.syncState() === "live";
  const hasTime = () => props.syncTime() !== "—" && !props.syncing();
  const showReturn = () => (props.workReturnSec?.() ?? 0) > 0;

  const statusLabel = () => {
    if (props.syncing()) return "同步中";
    switch (props.syncState()) {
      case "live":
        return "已同步";
      case "stale":
        return "上次";
      case "offline":
        return "等待电脑";
      case "auth":
        return "校验失败";
      case "config":
        return "待配置";
      default:
        return "连接中";
    }
  };

  const blinkShift = () => (props.pose().opening < 0.35 ? 2 : 0);

  return (
    <View class="w-[480px] h-[66px] pl-[16px] pr-[17px] flex-row items-center justify-between relative">
      <View class="flex-row items-center gap-[11px]">
        <View
          class="w-[75px] h-[50px] overflow-hidden relative active:opacity-80"
          style={{ translateY: blinkShift() }}
          focusable
          onPress={props.onTapAvatar}
        >
          <Image
            src={ICONS.mascot}
            class="absolute w-[128px] h-[64px]"
            style={{ insetL: 0, insetT: 0 }}
          />
        </View>
        <Text class="text-[28px] font-bold text-[#f9f9ff]">{props.title}</Text>
      </View>

      <View
        class="absolute w-[48px] h-[52px] items-center justify-center active:opacity-80"
        style={{ insetL: 216, insetT: 7 }}
        focusable
        onPress={props.onOpenCenter}
      >
        <Image src={ICONS.down} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
      </View>

      <Show
        when={!showReturn()}
        fallback={
          <View
            class="h-[40px] px-[12px] rounded-[20px] bg-[#242840] flex-row items-center gap-[6px] active:opacity-80"
            style={{ borderColor: COLORS.leaf, borderWidth: 1 }}
            focusable
            onPress={() => props.onReturnWork?.()}
          >
            <View class="w-[8px] h-[8px] rounded-[4px] bg-[#7defc3]" />
            <Text class="text-base font-bold text-[#7defc3]">
              工作台 {props.workReturnSec?.()}s
            </Text>
          </View>
        }
      >
        <View
          class="flex-row items-center gap-[3px] h-[52px] active:opacity-80"
          focusable
          onPress={props.onOpenCenter}
        >
          <Show when={isLive() || props.syncState() === "stale" || props.syncState() === "offline"}>
            <Image
              src={isLive() ? ICONS.wifi : ICONS.wifiWarn}
              class="w-[32px] h-[32px]"
              style={{ shrink: 0 }}
            />
          </Show>
          <Text
            class="text-base"
            style={{ textColor: isLive() ? COLORS.soft : COLORS.amber }}
          >
            {statusLabel()}
          </Text>
          <Show when={hasTime()}>
            <Text class="text-lg font-bold text-[#f9f9ff] ml-[3px]">{props.syncTime()}</Text>
          </Show>
        </View>
      </Show>
    </View>
  );
}
