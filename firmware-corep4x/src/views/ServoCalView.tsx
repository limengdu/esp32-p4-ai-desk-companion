import { Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { ICONS } from "../icons.ts";
import { COLORS } from "../theme.ts";

export function ServoCalView(props: {
  bodyState: Accessor<string>;
  alignStatus: Accessor<string>;
  onBegin: () => void;
  onSave: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const isAligning = () => props.bodyState() === "aligning";
  const isReady = () => props.bodyState() === "ready";
  const isWarming = () => props.bodyState() === "warming";
  const isDone = () => !isAligning() && props.alignStatus() === "done";
  const isTimeout = () => !isAligning() && props.alignStatus() === "timeout";
  const isError = () => !isAligning() && props.alignStatus() === "error";
  const isRetry = () => isAligning() && props.alignStatus() === "retry";

  const handleBack = () => {
    if (isAligning()) props.onCancel();
    props.onClose();
  };

  return (
    <View
      class="absolute w-[480px] h-[480px] bg-[#111329] px-[16px] flex-col"
      style={{ insetL: 0, insetT: 0, zIndex: 40 }}
    >
      {/* Header */}
      <View class="w-[448px] h-[68px] flex-row items-center gap-[4px]">
        <View
          class="w-[44px] h-[44px] rounded-[22px] items-center justify-center active:opacity-80"
          focusable
          onPress={handleBack}
        >
          <Image src={ICONS.back} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
        </View>
        <Image src={ICONS.aim} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
        <Text class="text-[28px] font-bold text-[#f9f9ff] ml-[4px]">舵机校准</Text>
      </View>

      {/* Main Card */}
      <View
        class="w-[448px] h-[386px] rounded-[24px] bg-[#242840] px-[24px] py-[24px] flex-col justify-between mt-[6px]"
        style={{ borderColor: COLORS.edge, borderWidth: 1 }}
      >
        {/* Aligning State */}
        <Show when={isAligning()}>
          <View class="flex-col gap-[16px]">
            <View
              class="w-[400px] py-[14px] px-[16px] rounded-[18px] bg-[#1d3a6b] flex-row items-center gap-[10px]"
              style={{ borderColor: "#6cb8ff", borderWidth: 2 }}
            >
              <View class="w-[14px] h-[14px] rounded-[7px] bg-[#6cb8ff]" style={{ shrink: 0 }} />
              <Text class="text-xl font-bold text-[#e6f3ff]">
                蓝灯亮起后，轻轻摆正机头。
              </Text>
            </View>
            <Text class="text-2xl font-bold text-[#f9f9ff]">
              松手并保持静止，再点保存。
            </Text>
            <Show when={isRetry()}>
              <View
                class="w-[400px] py-[12px] px-[16px] rounded-[16px] bg-[#49332c]"
                style={{ borderColor: "#ae754a", borderWidth: 1 }}
              >
                <Text class="text-lg font-bold text-[#ffe1be]">
                  请将机头摆正并保持静止
                </Text>
              </View>
            </Show>
          </View>
          <View class="flex-col gap-[10px]">
            <View
              class="w-[400px] h-[58px] rounded-[20px] bg-[#94f1d2] items-center justify-center active:opacity-80"
              focusable
              onPress={props.onSave}
            >
              <Text class="text-xl font-bold text-[#0b3838]">保存正中位置</Text>
            </View>
            <View
              class="w-[400px] h-[54px] rounded-[20px] bg-[#161a33] items-center justify-center active:opacity-80"
              style={{ borderColor: COLORS.edge, borderWidth: 1 }}
              focusable
              onPress={props.onCancel}
            >
              <Text class="text-xl font-bold text-[#f9f9ff]">取消</Text>
            </View>
          </View>
        </Show>

        {/* Result Done / Timeout / Error */}
        <Show when={isDone() || isTimeout() || isError()}>
          <View class="flex-col gap-[16px] items-center justify-center mt-[24px]">
            <View
              class="w-[68px] h-[68px] rounded-[34px] items-center justify-center"
              style={{
                bgColor: isDone() ? "#1b443b" : isTimeout() ? "#49332c" : "#482938",
                borderColor: isDone() ? COLORS.ice : isTimeout() ? "#ae754a" : "#aa5969",
                borderWidth: 2,
              }}
            >
              <Text
                class="text-[30px] font-bold"
                style={{
                  textColor: isDone() ? COLORS.ice : isTimeout() ? COLORS.amber : "#ffa3ac",
                }}
              >
                {isDone() ? "✓" : "!"}
              </Text>
            </View>
            <Text class="text-[28px] font-bold text-[#f9f9ff]">
              {isDone() ? "已保存正中位置" : isTimeout() ? "已退出校准" : "设备暂时不可用"}
            </Text>
            <Text class="text-lg text-[#c0c4de]">
              {isDone()
                ? "机头已恢复保持"
                : isTimeout()
                  ? "超时已自动退出"
                  : "请检查连接后重试"}
            </Text>
          </View>
          <View
            class="w-[400px] h-[58px] rounded-[20px] bg-[#94cbff] items-center justify-center active:opacity-80"
            focusable
            onPress={props.onClose}
          >
            <Text class="text-xl font-bold text-[#162c48]">返回控制中心</Text>
          </View>
        </Show>

        {/* Ready Intro */}
        <Show when={isReady() && !isDone() && !isTimeout() && !isError()}>
          <View class="flex-col gap-[16px]">
            <View class="w-[120px] h-[36px] rounded-[18px] bg-[#161a33] items-center justify-center">
              <Text class="text-base font-bold text-[#94f1d2]">调整机头朝向</Text>
            </View>
            <Text class="text-2xl font-bold text-[#f9f9ff]">
              开始后机头会松开。
            </Text>
            <View class="flex-col gap-[8px]">
              <Text class="text-xl text-[#c0c4de]">
                等蓝灯常亮，轻轻将机头摆正。
              </Text>
              <Text class="text-xl text-[#c0c4de]">
                如有阻力请停手。
              </Text>
            </View>
          </View>
          <View class="flex-col gap-[10px]">
            <View
              class="w-[400px] h-[58px] rounded-[20px] bg-[#94f1d2] items-center justify-center active:opacity-80"
              focusable
              onPress={props.onBegin}
            >
              <Text class="text-xl font-bold text-[#0b3838]">开始校准</Text>
            </View>
            <View
              class="w-[400px] h-[54px] rounded-[20px] bg-[#161a33] items-center justify-center active:opacity-80"
              style={{ borderColor: COLORS.edge, borderWidth: 1 }}
              focusable
              onPress={props.onClose}
            >
              <Text class="text-xl font-bold text-[#f9f9ff]">返回控制中心</Text>
            </View>
          </View>
        </Show>

        {/* Unavailable / Fault / Warming */}
        <Show when={!isAligning() && !isReady() && !isDone() && !isTimeout() && !isError()}>
          <View class="flex-col gap-[16px] items-center justify-center mt-[28px]">
            <Image src={ICONS.aim} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
            <Text class="text-[28px] font-bold text-[#f9f9ff]">
              {isWarming() ? "正在读取位置" : "设备暂时不可用"}
            </Text>
            <Text class="text-lg text-[#c0c4de]">
              {isWarming() ? "请等待舵机自检完成" : "未检测到可用的舵机"}
            </Text>
          </View>
          <View
            class="w-[400px] h-[58px] rounded-[20px] bg-[#94cbff] items-center justify-center active:opacity-80"
            focusable
            onPress={props.onClose}
          >
            <Text class="text-xl font-bold text-[#162c48]">返回控制中心</Text>
          </View>
        </Show>
      </View>
    </View>
  );
}
