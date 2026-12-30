import { createEffect, createSignal, For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import {
  LIGHT_COLORS,
  LIGHT_GROUP_NAMES,
  LIGHT_GROUPS,
  LIGHT_MODES,
  lightGroupForMode,
} from "../lightsMeta.ts";
import { COLORS } from "../theme.ts";

export function LightPickerView(props: {
  open: Accessor<boolean>;
  savedMode: Accessor<number>;
  lightsReady: Accessor<boolean>;
  onPreview: (mode: number) => void;
  onTouchRipple: () => void;
  onApply: (mode: number) => void;
  onCancel: () => void;
}) {
  const [group, setGroup] = createSignal(0);
  const [draft, setDraft] = createSignal(0);

  // Sync draft and active tab whenever the picker opens.
  createEffect(() => {
    if (props.open()) {
      const m = props.savedMode();
      setDraft(m);
      setGroup(lightGroupForMode(m));
    }
  });

  const groupModes = () => LIGHT_GROUPS[group()] ?? LIGHT_GROUPS[0]!;
  const row0 = () => groupModes().slice(0, 2);
  const row1 = () => groupModes().slice(2, 4);
  const row2 = () => groupModes().slice(4, 6);

  const renderTile = (modeId: number) => {
    const selected = () => draft() === modeId;
    const palette = LIGHT_COLORS[modeId] ?? LIGHT_COLORS[0]!;
    const isSolid = palette.length === 1;

    return (
      <View
        class="w-[219px] h-[82px] rounded-[18px] px-[14px] py-[11px] flex-col justify-between active:opacity-80"
        style={{
          bgColor: selected() ? "#2c3252" : COLORS.surface,
          borderColor: selected() ? COLORS.ice : COLORS.edge,
          borderWidth: selected() ? 2 : 1,
        }}
        focusable
        onPress={() => {
          if (draft() === modeId) {
            props.onTouchRipple();
          } else {
            setDraft(modeId);
            props.onPreview(modeId);
          }
        }}
      >
        <View class="flex-row items-center justify-between">
          <Text class="text-xl font-bold text-[#f9f9ff]">{LIGHT_MODES[modeId]}</Text>
          <Show when={selected()}>
            <Text class="text-xl font-bold text-[#94f1d2]">✓</Text>
          </Show>
        </View>
        <View class="flex-row items-center gap-[5px]">
          <For each={palette}>
            {(hex) => (
              <View
                class="h-[12px] rounded-[6px]"
                style={{
                  width: isSolid ? 187 : 27,
                  bgColor: hex,
                }}
              />
            )}
          </For>
        </View>
      </View>
    );
  };

  return (
    <View
      class="absolute w-[480px] h-[480px] bg-[#111329] px-[16px] flex-col"
      style={{ insetL: 0, insetT: 0, zIndex: 40 }}
    >
      {/* Header */}
      <View class="w-[448px] h-[68px] flex-row items-center justify-between">
        <View class="flex-row items-center gap-[4px]">
          <View
            class="w-[44px] h-[44px] rounded-[22px] items-center justify-center active:opacity-80"
            focusable
            onPress={props.onCancel}
          >
            <Image src={ICONS.back} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          </View>
          <Image src={ICONS.spectrum} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <Text class="text-[28px] font-bold text-[#f9f9ff] ml-[4px]">机身灯效</Text>
        </View>

        <View
          class="h-[38px] px-[14px] rounded-[19px] bg-[#242840] items-center justify-center active:opacity-80"
          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
          focusable
          onPress={props.onTouchRipple}
        >
          <Text class="text-base font-bold text-[#c0c4de]">摸头试试</Text>
        </View>
      </View>

      {/* Group Tabs */}
      <View class="w-[448px] h-[46px] flex-row gap-[8px] mb-[12px]">
        <For each={LIGHT_GROUP_NAMES}>
          {(label, idx) => {
            const active = () => group() === idx();
            return (
              <View
                class="flex-1 h-[46px] rounded-[16px] items-center justify-center active:opacity-80"
                style={{
                  bgColor: active() ? COLORS.ice : COLORS.surface,
                  borderColor: active() ? COLORS.ice : COLORS.edge,
                  borderWidth: 1,
                }}
                focusable
                onPress={() => setGroup(idx())}
              >
                <Text
                  class="text-xl font-bold"
                  style={{ textColor: active() ? COLORS.deep : COLORS.soft }}
                >
                  {label}
                </Text>
              </View>
            );
          }}
        </For>
      </View>

      {/* 2x3 Mode Grid */}
      <View class="w-[448px] flex-col gap-[10px]">
        <View class="w-[448px] flex-row gap-[10px]">
          {renderTile(row0()[0]!)}
          {renderTile(row0()[1]!)}
        </View>
        <View class="w-[448px] flex-row gap-[10px]">
          {renderTile(row1()[0]!)}
          {renderTile(row1()[1]!)}
        </View>
        <View class="w-[448px] flex-row gap-[10px]">
          {renderTile(row2()[0]!)}
          {renderTile(row2()[1]!)}
        </View>
      </View>

      {/* Bottom Action Bar */}
      <View class="w-[448px] h-[56px] flex-row gap-[10px] mt-[16px]">
        <View
          class="w-[126px] h-[56px] rounded-[20px] bg-[#242840] items-center justify-center active:opacity-80"
          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
          focusable
          onPress={props.onCancel}
        >
          <Text class="text-xl font-bold text-[#f9f9ff]">取消</Text>
        </View>
        <View
          class="w-[312px] h-[56px] rounded-[20px] bg-[#94f1d2] items-center justify-center active:opacity-80"
          focusable
          onPress={() => props.onApply(draft())}
        >
          <Text class="text-xl font-bold text-[#0b3838]">
            应用  {LIGHT_MODES[draft()]}
          </Text>
        </View>
      </View>

      {/* Subtle status hint */}
      <View class="w-[448px] h-[22px] items-center justify-center mt-[4px]">
        <Show when={!props.lightsReady()}>
          <Text class="text-base text-[#c0c4de]">设备暂时不可用，设置将保存</Text>
        </Show>
      </View>
    </View>
  );
}
