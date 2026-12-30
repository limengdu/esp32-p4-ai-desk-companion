import { createSignal, For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import { COLORS } from "../theme.ts";
import type { WifiAp } from "../types.ts";

const LOWER_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];
const UPPER_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M"],
];
const SYM_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["-", "_", ".", "@", "#", "!", "?", "/", ":"],
  ["+", "=", "*", "&", "%", "$", "("],
];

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
  const [selected, setSelected] = createSignal<WifiAp | null>(null);
  const [password, setPassword] = createSignal("");
  const [layer, setLayer] = createSignal<"lower" | "upper" | "sym">("lower");

  const rows = () => (layer() === "lower" ? LOWER_ROWS : layer() === "upper" ? UPPER_ROWS : SYM_ROWS);

  const openAp = (ap: WifiAp) => {
    if (!props.canTap()) return;
    if (ap.a === 0) {
      props.onConnect(ap.s, "");
      props.onModeChange(false);
      props.onClose();
      return;
    }
    setPassword("");
    setLayer("lower");
    setSelected(ap);
    props.onModeChange(true);
  };

  const backToList = () => {
    setSelected(null);
    props.onModeChange(false);
  };

  const apPairs = () => {
    const list = props.aps();
    const out: [WifiAp, WifiAp | null][] = [];
    for (let i = 0; i < list.length; i += 2) {
      out.push([list[i]!, list[i + 1] ?? null]);
    }
    return out;
  };

  const maxScroll = () => Math.max(0, apPairs().length * 76 - 8 - 332);
  const thumbH = () => {
    const ms = maxScroll();
    if (ms <= 0) return 0;
    return Math.max(28, Math.round((320 * 332) / (332 + ms)));
  };
  const thumbY = () => {
    const ms = maxScroll();
    if (ms <= 0) return 0;
    return Math.round(Math.max(0, Math.min(1, props.scrollY() / ms)) * (320 - thumbH()));
  };

  const renderAp = (ap: WifiAp) => {
    const active = () => props.currentSsid() === ap.s && props.wifiState() === "online";
    return (
      <View
        class="w-[290px] h-[68px] rounded-[18px] px-[16px] flex-row items-center justify-between active:opacity-80"
        style={{
          bgColor: active() ? "#1d3b38" : COLORS.surface,
          borderColor: active() ? COLORS.ice : COLORS.edge,
          borderWidth: active() ? 2 : 1,
          shrink: 0,
        }}
        focusable
        onPress={() => openAp(ap)}
      >
        <View class="flex-col gap-[2px]">
          <Text class="text-[16px] font-bold text-[#f9f9ff]">
            {ap.s.length > 16 ? ap.s.slice(0, 15) + "…" : ap.s}
          </Text>
          <Text class="text-[14px] text-[#c0c4de]">
            {active() ? "已连接" : ap.a === 0 ? "开放网络" : `${ap.r} dBm`}
          </Text>
        </View>
        <Image src={ICONS.right} class="w-[22px] h-[22px]" style={{ shrink: 0 }} />
      </View>
    );
  };

  return (
    <View
      class="absolute w-[640px] h-[400px] bg-[#111329] px-[20px] flex-col"
      style={{ insetL: 0, insetT: 0, zIndex: 35 }}
    >
      <Show
        when={selected() === null}
        fallback={
          /* Widescreen Password + Big-Key Touch Keyboard */
          <View class="w-[600px] h-[400px] flex-col">
            <View class="w-[600px] h-[48px] flex-row items-center justify-between">
              <View class="flex-row items-center gap-[6px]">
                <View class="w-[38px] h-[38px] items-center justify-center active:opacity-80" focusable onPress={backToList}>
                  <Image src={ICONS.back} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
                </View>
                <Text class="text-[22px] font-bold text-[#f9f9ff]">{selected()!.s}</Text>
              </View>
              <View
                class="h-[34px] px-[18px] rounded-[17px] bg-[#94f1d2] items-center justify-center active:opacity-80"
                focusable
                onPress={() => {
                  props.onConnect(selected()!.s, password());
                  backToList();
                  props.onClose();
                }}
              >
                <Text class="text-[16px] font-bold text-[#0b3838]">连接</Text>
              </View>
            </View>

            <View
              class="w-[600px] h-[46px] rounded-[16px] bg-[#242840] px-[16px] flex-row items-center justify-between mt-[4px] mb-[12px]"
              style={{ borderColor: COLORS.wifi, borderWidth: 2 }}
            >
              <Text class="text-[18px] font-bold text-[#f9f9ff]">
                {password().length > 0 ? password() : "请输入密码"}
              </Text>
              <View
                class="w-[46px] h-[34px] rounded-[10px] bg-[#161a33] items-center justify-center active:opacity-80"
                focusable
                onPress={() => setPassword(password().slice(0, -1))}
              >
                <Text class="text-[16px] font-bold text-[#f9f9ff]">⌫</Text>
              </View>
            </View>

            <View class="w-[600px] flex-col gap-[8px]">
              <For each={rows()}>
                {(row) => (
                  <View class="w-[600px] flex-row justify-center gap-[6px]">
                    <For each={row}>
                      {(ch) => (
                        <View
                          class="w-[54px] h-[54px] rounded-[12px] bg-[#242840] items-center justify-center active:opacity-80"
                          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                          focusable
                          onPress={() => setPassword(password() + ch)}
                        >
                          <Text class="text-[22px] font-bold text-[#f9f9ff]">{ch}</Text>
                        </View>
                      )}
                    </For>
                  </View>
                )}
              </For>

              <View class="w-[600px] flex-row justify-center gap-[8px] mt-[2px]">
                <View
                  class="w-[100px] h-[54px] rounded-[12px] bg-[#303556] items-center justify-center active:opacity-80"
                  focusable
                  onPress={() => setLayer(layer() === "lower" ? "upper" : "lower")}
                >
                  <Text class="text-[18px] font-bold text-[#f9f9ff]">
                    {layer() === "upper" ? "abc" : "⇧"}
                  </Text>
                </View>
                <View
                  class="w-[100px] h-[54px] rounded-[12px] bg-[#303556] items-center justify-center active:opacity-80"
                  focusable
                  onPress={() => setLayer(layer() === "sym" ? "lower" : "sym")}
                >
                  <Text class="text-[18px] font-bold text-[#f9f9ff]">
                    {layer() === "sym" ? "abc" : "123"}
                  </Text>
                </View>
                <View
                  class="w-[260px] h-[54px] rounded-[12px] bg-[#242840] items-center justify-center active:opacity-80"
                  style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                  focusable
                  onPress={() => setPassword(password() + " ")}
                >
                  <Text class="text-[18px] font-bold text-[#c0c4de]">空格</Text>
                </View>
                <View
                  class="w-[100px] h-[54px] rounded-[12px] bg-[#303556] items-center justify-center active:opacity-80"
                  focusable
                  onPress={() => setPassword("")}
                >
                  <Text class="text-[16px] font-bold text-[#c0c4de]">清空</Text>
                </View>
              </View>
            </View>
          </View>
        }
      >
        {/* Widescreen 2-Column Scrollable AP List */}
        <View class="w-[600px] h-[400px] flex-col">
          <View class="w-[600px] h-[56px] flex-row items-center justify-between">
            <View class="flex-row items-center gap-[6px]">
              <View class="w-[40px] h-[40px] items-center justify-center active:opacity-80" focusable onPress={props.onClose}>
                <Image src={ICONS.back} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
              </View>
              <Text class="text-[22px] font-bold text-[#f9f9ff]">Wi-Fi 设置</Text>
            </View>
            <View
              class="h-[34px] px-[14px] rounded-[17px] bg-[#242840] items-center justify-center active:opacity-80"
              style={{ borderColor: COLORS.edge, borderWidth: 1 }}
              focusable
              onPress={props.onScan}
            >
              <Text class="text-[14px] font-bold text-[#94f1d2]">
                {props.scanning() ? "扫描中…" : "重新扫描"}
              </Text>
            </View>
          </View>

          <View class="w-[600px] h-[332px] overflow-hidden relative">
            <Show
              when={props.aps().length > 0}
              fallback={
                <View class="w-[600px] h-[280px] items-center justify-center">
                  <Text class="text-[18px] text-[#c0c4de]">
                    {props.scanning() ? "正在扫描附近网络…" : "未发现 Wi-Fi 网络"}
                  </Text>
                </View>
              }
            >
              <View class="w-[588px] flex-col gap-[8px]" style={{ translateY: -props.scrollY() }}>
                <For each={apPairs()}>
                  {([a, b]) => (
                    <View class="w-[588px] flex-row gap-[8px]" style={{ shrink: 0 }}>
                      {renderAp(a)}
                      <Show when={b}>{(ap2) => renderAp(ap2())}</Show>
                    </View>
                  )}
                </For>
              </View>
            </Show>

            <Show when={maxScroll() > 0}>
              <View class="absolute w-[4px] h-[320px] rounded-[2px] bg-[#242840]" style={{ insetR: 0, insetT: 4 }}>
                <View class="w-[4px] rounded-[2px] bg-[#7defc3]" style={{ height: thumbH(), translateY: thumbY() }} />
              </View>
            </Show>
          </View>
        </View>
      </Show>
    </View>
  );
}
