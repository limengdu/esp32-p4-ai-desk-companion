import { createSignal, For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import { COLORS } from "../theme.ts";
import type { WifiAp } from "../types.ts";

const ROW1_LOWER = ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"];
const ROW2_LOWER = ["a", "s", "d", "f", "g", "h", "j", "k", "l"];
const ROW3_LOWER = ["z", "x", "c", "v", "b", "n", "m"];

const ROW1_UPPER = ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];
const ROW2_UPPER = ["A", "S", "D", "F", "G", "H", "J", "K", "L"];
const ROW3_UPPER = ["Z", "X", "C", "V", "B", "N", "M"];

const ROW1_SYM = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const ROW2_SYM = ["-", "_", "@", "#", ".", "$", "%", "&", "*"];
const ROW3_SYM = ["!", "+", "=", "/", ":", ";", "?"];

export function WifiView(props: {
  aps: Accessor<WifiAp[]>;
  scanning: Accessor<boolean>;
  currentSsid: Accessor<string>;
  wifiState: Accessor<string>;
  scrollY: Accessor<number>;
  canTap: () => boolean;
  onModeChange: (inPassword: boolean) => void;
  onScan: () => void;
  onConnect: (ssid: string, password: string) => void;
  onClose: () => void;
}) {
  const [selectedSsid, setSelectedSsid] = createSignal("");
  const [password, setPassword] = createSignal("");
  const [layer, setLayer] = createSignal<"lower" | "upper" | "sym">("lower");

  const enterPassword = (ssid: string) => {
    setSelectedSsid(ssid);
    setPassword("");
    props.onModeChange(true);
  };

  const leavePassword = () => {
    setSelectedSsid("");
    setPassword("");
    props.onModeChange(false);
  };

  const r1 = () => (layer() === "upper" ? ROW1_UPPER : layer() === "sym" ? ROW1_SYM : ROW1_LOWER);
  const r2 = () => (layer() === "upper" ? ROW2_UPPER : layer() === "sym" ? ROW2_SYM : ROW2_LOWER);
  const r3 = () => (layer() === "upper" ? ROW3_UPPER : layer() === "sym" ? ROW3_SYM : ROW3_LOWER);

  const submit = () => {
    const ssid = selectedSsid();
    if (!ssid) return;
    props.onConnect(ssid, password());
    leavePassword();
    props.onClose();
  };

  const VIEW_H = 398;
  const ROW_STEP = 82;
  const TRACK_H = 386;
  const totalH = () => Math.max(0, props.aps().length * ROW_STEP - 8);
  const maxScroll = () => Math.max(0, totalH() - VIEW_H);
  const thumbH = () =>
    totalH() <= VIEW_H ? TRACK_H : Math.max(44, Math.round((VIEW_H / totalH()) * TRACK_H));
  const thumbY = () => {
    const ms = maxScroll();
    if (ms <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, props.scrollY() / ms));
    return Math.round(ratio * (TRACK_H - thumbH()));
  };

  const ssidLabel = () => {
    const s = selectedSsid();
    return s.length > 13 ? s.slice(0, 12) + "…" : s;
  };

  const displayPassword = () => {
    const p = password();
    if (p.length === 0) return "";
    return p.length > 20 ? "…" + p.slice(-19) + "|" : p + "|";
  };

  return (
    <View
      class="absolute inset-0 w-[480px] h-[480px] bg-[#111329] px-[8px] pt-[10px] pb-[8px] flex-col"
      style={{ zIndex: 35 }}
    >
      <Show
        when={!selectedSsid()}
        fallback={
          <View class="w-[464px] flex-1 flex-col">
            <View class="w-[464px] h-[50px] flex-row items-center justify-between mb-[6px]">
              <View class="flex-row items-center gap-[10px]">
                <View
                  class="w-[44px] h-[44px] rounded-[22px] bg-[#242840] items-center justify-center active:opacity-80"
                  style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                  focusable
                  onPress={leavePassword}
                >
                  <Image src={ICONS.back} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
                </View>
                <Text class="text-xl font-bold text-[#94cbff]">{ssidLabel()}</Text>
              </View>
              <Show when={password().length > 0}>
                <View
                  class="px-[14px] h-[36px] rounded-[18px] bg-[#242840] items-center justify-center"
                  style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                >
                  <Text class="text-lg font-bold text-[#c0c4de]">{password().length}位</Text>
                </View>
              </Show>
            </View>

            <View
              class="w-[464px] h-[56px] rounded-[16px] bg-[#1b2038] px-[14px] mb-[8px] flex-row items-center justify-between"
              style={{ borderColor: COLORS.wifi, borderWidth: 2 }}
            >
              <Show
                when={password().length > 0}
                fallback={
                  <Text class="text-lg text-[#8a92b8]">点下方键盘输入密码</Text>
                }
              >
                <Text class="text-xl font-bold text-[#f9f9ff]">{displayPassword()}</Text>
              </Show>
              <Show when={password().length > 0}>
                <View
                  class="w-[68px] h-[38px] rounded-[12px] bg-[#393e5b] items-center justify-center active:opacity-80"
                  focusable
                  onPress={() => setPassword("")}
                >
                  <Text class="text-lg font-bold text-[#ffbd73]">清空</Text>
                </View>
              </Show>
            </View>

            <View class="w-[464px] flex-col gap-[6px]">
              <View class="w-[464px] h-[80px] flex-row justify-center gap-[2px]">
                <For each={r1()}>
                  {(ch) => (
                    <View
                      class="w-[44px] h-[80px] rounded-[10px] bg-[#2b3152] items-center justify-center active:opacity-80"
                      style={{ borderColor: "#464e78", borderWidth: 1 }}
                      focusable
                      onPress={() => setPassword(password() + ch)}
                    >
                      <Text class="text-2xl font-bold text-[#f9f9ff]">{ch}</Text>
                    </View>
                  )}
                </For>
              </View>

              <View class="w-[464px] h-[80px] flex-row justify-center gap-[2px]">
                <For each={r2()}>
                  {(ch) => (
                    <View
                      class="w-[49px] h-[80px] rounded-[10px] bg-[#2b3152] items-center justify-center active:opacity-80"
                      style={{ borderColor: "#464e78", borderWidth: 1 }}
                      focusable
                      onPress={() => setPassword(password() + ch)}
                    >
                      <Text class="text-2xl font-bold text-[#f9f9ff]">{ch}</Text>
                    </View>
                  )}
                </For>
              </View>

              <View class="w-[464px] h-[80px] flex-row justify-center gap-[2px]">
                <View
                  class="w-[62px] h-[80px] rounded-[10px] items-center justify-center active:opacity-80"
                  style={{
                    bgColor: layer() === "upper" ? COLORS.wifi : "#393e5b",
                    borderColor: "#464e78",
                    borderWidth: 1,
                  }}
                  focusable
                  onPress={() => setLayer(layer() === "upper" ? "lower" : "upper")}
                >
                  <Text
                    class="text-2xl font-bold"
                    style={{ textColor: layer() === "upper" ? COLORS.wifiInk : COLORS.text }}
                  >
                    ⇧
                  </Text>
                </View>
                <For each={r3()}>
                  {(ch) => (
                    <View
                      class="w-[46px] h-[80px] rounded-[10px] bg-[#2b3152] items-center justify-center active:opacity-80"
                      style={{ borderColor: "#464e78", borderWidth: 1 }}
                      focusable
                      onPress={() => setPassword(password() + ch)}
                    >
                      <Text class="text-2xl font-bold text-[#f9f9ff]">{ch}</Text>
                    </View>
                  )}
                </For>
                <View
                  class="w-[62px] h-[80px] rounded-[10px] bg-[#393e5b] items-center justify-center active:opacity-80"
                  style={{ borderColor: "#464e78", borderWidth: 1 }}
                  focusable
                  onPress={() => setPassword(password().slice(0, -1))}
                >
                  <Text class="text-2xl font-bold text-[#ffbd73]">⌫</Text>
                </View>
              </View>

              <View class="w-[464px] h-[78px] flex-row justify-between gap-[6px]">
                <View
                  class="w-[104px] h-[78px] rounded-[12px] bg-[#393e5b] items-center justify-center active:opacity-80"
                  style={{ borderColor: "#4e5682", borderWidth: 1 }}
                  focusable
                  onPress={() => setLayer(layer() === "sym" ? "lower" : "sym")}
                >
                  <Text class="text-xl font-bold text-[#f9f9ff]">
                    {layer() === "sym" ? "abc" : "123"}
                  </Text>
                </View>
                <View
                  class="w-[216px] h-[78px] rounded-[12px] bg-[#2b3152] items-center justify-center active:opacity-80"
                  style={{ borderColor: "#464e78", borderWidth: 1 }}
                  focusable
                  onPress={() => setPassword(password() + " ")}
                >
                  <Text class="text-xl font-bold text-[#c0c4de]">空格</Text>
                </View>
                <View
                  class="w-[132px] h-[78px] rounded-[12px] bg-[#94f1d2] items-center justify-center active:opacity-80"
                  focusable
                  onPress={submit}
                >
                  <Text class="text-2xl font-bold text-[#0b3838]">连接</Text>
                </View>
              </View>
            </View>
          </View>
        }
      >
        <View class="w-[464px] flex-1 flex-col">
          <View class="w-[464px] h-[56px] px-[4px] flex-row items-center justify-between mb-[8px]">
            <View class="flex-row items-center gap-[10px]">
              <View
                class="w-[46px] h-[46px] rounded-[23px] bg-[#242840] items-center justify-center active:opacity-80"
                style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                focusable
                onPress={() => {
                  leavePassword();
                  props.onClose();
                }}
              >
                <Image src={ICONS.back} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
              </View>
              <Text class="text-2xl font-bold text-[#f9f9ff]">
                {props.aps().length > 0 ? `Wi-Fi (${props.aps().length})` : "Wi-Fi 设置"}
              </Text>
            </View>

            <View
              class="w-[100px] h-[44px] rounded-[22px] bg-[#94cbff] items-center justify-center active:opacity-80"
              focusable
              onPress={props.onScan}
            >
              <Text class="text-xl font-bold text-[#162c48]">
                {props.scanning() ? "扫描中" : "刷新"}
              </Text>
            </View>
          </View>

          <View class="w-[464px] h-[398px] overflow-hidden">
            <Show
              when={props.aps().length > 0}
              fallback={
                <View
                  class="w-[464px] rounded-[20px] bg-[#242840] p-[24px] items-center justify-center"
                  style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                >
                  <Text class="text-xl font-bold text-[#c0c4de]">
                    {props.scanning() ? "正在扫描附近网络…" : "点右上角刷新扫描网络"}
                  </Text>
                </View>
              }
            >
              <View
                class="w-[454px] flex-col gap-[8px]"
                style={{ height: totalH(), shrink: 0, translateY: -props.scrollY() }}
              >
                <For each={props.aps()}>
                  {(ap) => {
                    const isCurrent = () => ap.s === props.currentSsid() && props.wifiState() === "online";
                    return (
                      <View
                        class="w-[454px] h-[74px] rounded-[18px] px-[16px] flex-row items-center justify-between active:opacity-80"
                        style={{
                          height: 74,
                          shrink: 0,
                          bgColor: isCurrent() ? COLORS.preview : COLORS.surface,
                          borderColor: isCurrent() ? COLORS.ice : COLORS.edge,
                          borderWidth: isCurrent() ? 2 : 1,
                        }}
                        focusable
                        onPress={() => {
                          if (!props.canTap()) return;
                          if (ap.a === 0) {
                            props.onConnect(ap.s, "");
                            leavePassword();
                            props.onClose();
                          } else {
                            enterPassword(ap.s);
                          }
                        }}
                      >
                        <Text class="text-xl font-bold text-[#f9f9ff]">
                          {ap.s.length > 15 ? ap.s.slice(0, 14) + "…" : ap.s}
                        </Text>
                        <View class="flex-row items-center gap-[8px]">
                          <Show when={isCurrent()}>
                            <Text class="text-lg font-bold text-[#94f1d2]">已连接</Text>
                          </Show>
                          <Text class="text-lg font-bold text-[#c0c4de]">{ap.r} dBm</Text>
                        </View>
                      </View>
                    );
                  }}
                </For>
              </View>
              <Show when={props.aps().length > 5}>
                <View
                  class="absolute w-[4px] h-[386px] rounded-[2px] bg-[#242840]"
                  style={{ insetR: 0, insetT: 6 }}
                >
                  <View
                    class="w-[4px] rounded-[2px] bg-[#94cbff]"
                    style={{
                      height: thumbH(),
                      translateY: thumbY(),
                    }}
                  />
                </View>
              </Show>
            </Show>
          </View>
        </View>
      </Show>
    </View>
  );
}
