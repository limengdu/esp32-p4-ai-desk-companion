import { For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { agentIcon, ICONS, workStateIcon } from "../icons.ts";
import { formatBjEpoch, formatDuration } from "../parser.ts";
import { COLORS } from "../theme.ts";
import type { WorkTask } from "../types.ts";

function stateStyle(state: string): {
  label: string;
  bg: string;
  border: string;
  borderW: number;
  stateColor: string;
  subColor: string;
} {
  switch (state) {
    case "waiting":
      return {
        label: "等你确认",
        bg: "#49332c",
        border: "#ae754a",
        borderW: 2,
        stateColor: COLORS.amber,
        subColor: "#ffe1be",
      };
    case "failed":
      return {
        label: "出错",
        bg: "#482938",
        border: "#aa5969",
        borderW: 2,
        stateColor: "#ffa3ac",
        subColor: "#ffd1d4",
      };
    case "done":
      return {
        label: "已完成",
        bg: COLORS.surface,
        border: COLORS.edge,
        borderW: 1,
        stateColor: COLORS.lilac,
        subColor: COLORS.soft,
      };
    default:
      return {
        label: "进行中",
        bg: "#272b46",
        border: COLORS.edge,
        borderW: 1,
        stateColor: COLORS.leaf,
        subColor: COLORS.soft,
      };
  }
}

function isTaskActive(task: WorkTask): boolean {
  return task.state === "running" || task.state === "waiting";
}

function headlineText(task: WorkTask): string {
  if (task.lines.length >= 2) return task.lines[1]!;
  return task.lines[0] || "正在处理任务";
}

function formatProjectTag(raw: string, maxUnits: number): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) {
    const keep = Math.min(8, Math.max(4, maxUnits - 1));
    return `${s.slice(0, keep)}…`;
  }
  let units = 0;
  let out = "";
  for (const ch of s) {
    const w = ch.charCodeAt(0) > 0x7f ? 2 : 1;
    if (units + w > maxUnits) {
      return `${out}…`;
    }
    out += ch;
    units += w;
  }
  return out;
}

function progressText(task: WorkTask): string {
  if (task.lines.length >= 2) return task.lines[0]!;
  if (task.project) return `项目 ${formatProjectTag(task.project, 18)}`;
  return "实时监控中";
}

function WorkTile(props: {
  task: WorkTask;
  elapsed: number;
  width: number;
  height: number;
  wide: boolean;
  pulse: Accessor<number>;
  onTap: () => void;
}) {
  const st = () => stateStyle(props.task.state);

  return (
    <View
      class="rounded-[24px] px-[15px] py-[13px] flex-col justify-between overflow-hidden active:opacity-80"
      style={{
        width: props.width,
        height: props.height,
        bgColor: st().bg,
        borderColor: st().border,
        borderWidth: st().borderW,
      }}
      focusable
      onPress={props.onTap}
    >
      <View class="flex-col">
        <View class="flex-row items-center justify-between gap-[8px]">
          <View class="flex-1 overflow-hidden flex-row items-center gap-[4px]">
            <Image src={agentIcon(props.task.icon)} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
            <Text class="text-[22px] font-bold text-[#f9f9ff]">{props.task.agent}</Text>
            <Show when={props.wide && props.task.project.length > 0}>
              <View class="px-[10px] h-[26px] rounded-[13px] bg-[#161a33] items-center justify-center ml-[6px] overflow-hidden">
                <Text class="text-base text-[#c0c4de]">{formatProjectTag(props.task.project, 11)}</Text>
              </View>
            </Show>
          </View>
          <Show when={props.wide}>
            <Text class="text-xl font-bold text-[#f9f9ff]" style={{ shrink: 0 }}>
              {formatDuration(props.elapsed)}
            </Text>
          </Show>
        </View>
        <Show when={!props.wide && props.task.project.length > 0}>
          <Text class="text-base mt-[2px]" style={{ textColor: st().subColor }}>
            {formatProjectTag(props.task.project, 16)}
          </Text>
        </Show>
      </View>

      <View class="flex-col gap-[3px]">
        <Text class="text-lg font-bold" style={{ textColor: st().stateColor }}>
          {progressText(props.task)}
        </Text>
        <Text class={props.wide ? "text-[22px] font-bold text-[#f9f9ff]" : "text-lg font-bold text-[#f9f9ff]"}>
          {headlineText(props.task)}
        </Text>
      </View>

      <View class="flex-row items-center justify-between">
        <View
          class="flex-row items-center gap-[2px]"
          style={{ opacity: props.task.state === "running" ? 0.65 + 0.35 * props.pulse() : 1 }}
        >
          <Image src={workStateIcon(props.task.state)} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <Text class="text-lg font-bold" style={{ textColor: st().stateColor }}>
            {st().label}
          </Text>
        </View>
        <Show
          when={props.wide}
          fallback={
            <Text class="text-base font-bold" style={{ textColor: st().subColor }}>
              {formatDuration(props.elapsed)}
            </Text>
          }
        >
          <Show
            when={props.task.state === "running"}
            fallback={
              <Show when={props.task.updated > 0}>
                <Text class="text-base" style={{ textColor: st().subColor }}>
                  更新 {formatBjEpoch(props.task.updated).slice(0, 5)}
                </Text>
              </Show>
            }
          >
            <View class="w-[110px] h-[6px] rounded-[3px] bg-[#161a33] overflow-hidden relative">
              <View
                class="absolute h-[6px] rounded-[3px]"
                style={{
                  insetT: 0,
                  width: 40,
                  translateX: Math.round(props.pulse() * 70),
                  bgColor: st().stateColor,
                }}
              />
            </View>
          </Show>
        </Show>
      </View>
    </View>
  );
}

function SingleTaskView(props: {
  task: WorkTask;
  elapsed: number;
  pulse: Accessor<number>;
  onTap: () => void;
}) {
  const st = () => stateStyle(props.task.state);
  const events = () => props.task.events.slice(-4).reverse();

  return (
    <View class="w-[460px] h-[404px] flex-col gap-[10px]">
      {/* Top Hero Progress Card */}
      <View
        class="w-[460px] h-[184px] rounded-[24px] px-[18px] py-[14px] flex-col justify-between overflow-hidden active:opacity-80"
        style={{
          bgColor: st().bg,
          borderColor: st().border,
          borderWidth: st().borderW,
        }}
        focusable
        onPress={props.onTap}
      >
        <View class="flex-row items-center justify-between gap-[8px]">
          <View class="flex-1 overflow-hidden flex-row items-center gap-[5px]">
            <Image src={agentIcon(props.task.icon)} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
            <Text class="text-2xl font-bold text-[#f9f9ff]">{props.task.agent}</Text>
            <Show when={props.task.project.length > 0}>
              <View class="px-[10px] h-[28px] rounded-[14px] bg-[#161a33] items-center justify-center ml-[4px] overflow-hidden">
                <Text class="text-base text-[#c0c4de]">{formatProjectTag(props.task.project, 11)}</Text>
              </View>
            </Show>
          </View>
          <Text class="text-2xl font-bold text-[#f9f9ff]" style={{ shrink: 0 }}>
            {formatDuration(props.elapsed)}
          </Text>
        </View>

        <View class="flex-col gap-[5px]">
          <Text class="text-2xl font-bold text-[#f9f9ff]">
            {headlineText(props.task)}
          </Text>
          <Text class="text-lg font-bold" style={{ textColor: st().stateColor }}>
            {progressText(props.task)}
          </Text>
        </View>

        <View class="flex-row items-center justify-between">
          <View
            class="flex-row items-center gap-[2px]"
            style={{ opacity: props.task.state === "running" ? 0.65 + 0.35 * props.pulse() : 1 }}
          >
            <Image src={workStateIcon(props.task.state)} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
            <Text class="text-lg font-bold" style={{ textColor: st().stateColor }}>
              {st().label}
            </Text>
          </View>

          <View class="flex-row items-center gap-[10px]">
            <Show when={props.task.updated > 0}>
              <Text class="text-base text-[#c0c4de]">
                更新 {formatBjEpoch(props.task.updated).slice(0, 5)}
              </Text>
            </Show>
            <Show when={props.task.state === "running"}>
              <View class="w-[116px] h-[6px] rounded-[3px] bg-[#161a33] overflow-hidden relative">
                <View
                  class="absolute h-[6px] rounded-[3px]"
                  style={{
                    insetT: 0,
                    width: 42,
                    translateX: Math.round(props.pulse() * 74),
                    bgColor: st().stateColor,
                  }}
                />
              </View>
            </Show>
          </View>
        </View>
      </View>

      {/* Bottom Live Timeline Card */}
      <View
        class="w-[460px] h-[210px] rounded-[24px] px-[18px] py-[12px] bg-[#272b46] flex-col justify-between active:opacity-80"
        style={{ borderColor: COLORS.edge, borderWidth: 1 }}
        focusable
        onPress={props.onTap}
      >
        <View class="flex-col">
          <View class="w-[424px] h-[28px] flex-row items-center justify-between">
            <Text class="text-lg font-bold text-[#c0c4de]">最近进展</Text>
            <View class="flex-row items-center">
              <Text class="text-base font-bold text-[#cdbdff]">详情</Text>
              <Image src={ICONS.right} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
            </View>
          </View>

          <View class="w-[424px] h-[1px] bg-[#3a405f] my-[6px]" />

          <Show
            when={events().length > 0}
            fallback={
              <View class="w-[424px] h-[100px] items-center justify-center">
                <Text class="text-lg text-[#c0c4de]">暂无进展记录</Text>
              </View>
            }
          >
            <For each={events()}>
              {(ev, idx) => (
                <View class="w-[424px] h-[34px] flex-row items-center justify-between">
                  <View class="flex-row items-center gap-[10px]">
                    <View
                      class="w-[8px] h-[8px] rounded-[4px]"
                      style={{ bgColor: idx() === 0 ? st().stateColor : "#555c82" }}
                    />
                    <Text
                      class={idx() === 0 ? "text-lg font-bold text-[#f9f9ff]" : "text-lg text-[#c0c4de]"}
                    >
                      {ev[1]}
                    </Text>
                  </View>
                  <Text class="text-base text-[#c0c4de]">{formatBjEpoch(ev[0])}</Text>
                </View>
              )}
            </For>
          </Show>
        </View>

        <Show when={events().length <= 2}>
          <View class="flex-col">
            <View class="w-[424px] h-[1px] bg-[#3a405f] mb-[8px]" />
            <View class="w-[424px] flex-row items-center justify-between">
              <Text class="text-base text-[#c0c4de]">
                {props.task.project ? `项目 ${formatProjectTag(props.task.project, 16)}` : "实时任务监控"}
              </Text>
              <Text class="text-base font-bold text-[#cdbdff]">点击查看完整详情</Text>
            </View>
          </View>
        </Show>
      </View>
    </View>
  );
}

export function WorkView(props: {
  tasks: Accessor<WorkTask[]>;
  workReceivedMs: Accessor<number>;
  nowMs: Accessor<number>;
  pulse: Accessor<number>;
  page: Accessor<number>;
  onTogglePage: () => void;
  onOpenCenter: () => void;
  onSelectTask: (taskId: string) => void;
  onDismiss: () => void;
}) {
  const pageCount = () => Math.max(1, Math.ceil(props.tasks().length / 4));
  const slice = () => props.tasks().slice(props.page() * 4, props.page() * 4 + 4);
  const count = () => slice().length;

  const elapsedOf = (t: WorkTask): number => {
    if (!isTaskActive(t)) return t.seconds;
    const delta = Math.max(0, Math.floor((props.nowMs() - props.workReceivedMs()) / 1000));
    return t.seconds + delta;
  };

  return (
    <View
      class="absolute w-[480px] h-[480px] bg-[#111329] flex-col"
      style={{ insetL: 0, insetT: 0, zIndex: 15 }}
    >
      <View class="w-[480px] h-[66px] pl-[16px] pr-[12px] flex-row items-center justify-between relative">
        <View class="flex-row items-center gap-[10px]">
          <View class="w-[75px] h-[50px] overflow-hidden relative">
            <Image src={ICONS.mascot} class="absolute w-[128px] h-[64px]" style={{ insetL: 0, insetT: 0 }} />
          </View>
          <Text class="text-[28px] font-bold text-[#f9f9ff]">工作台</Text>
        </View>

        <View
          class="absolute w-[48px] h-[52px] items-center justify-center active:opacity-80"
          style={{ insetL: 216, insetT: 7 }}
          focusable
          onPress={props.onOpenCenter}
        >
          <Image src={ICONS.down} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
        </View>

        <View class="flex-row items-center gap-[6px]">
          <Show when={pageCount() > 1}>
            <View
              class="h-[38px] px-[10px] rounded-[19px] bg-[#242840] items-center justify-center active:opacity-80"
              style={{ borderColor: COLORS.edge, borderWidth: 1 }}
              focusable
              onPress={props.onTogglePage}
            >
              <Text class="text-base font-bold text-[#f9f9ff]">
                {props.page() + 1}/{pageCount()}
              </Text>
            </View>
          </Show>
          <View
            class="h-[40px] px-[14px] rounded-[20px] bg-[#242840] items-center justify-center active:opacity-80"
            style={{ borderColor: COLORS.ice, borderWidth: 1 }}
            focusable
            onPress={props.onDismiss}
          >
            <Text class="text-base font-bold text-[#94f1d2]">查看额度</Text>
          </View>
        </View>
      </View>

      <View class="w-[480px] h-[414px] px-[10px] pb-[10px] flex-col gap-[10px]">
        <Show when={count() === 1}>
          <SingleTaskView
            task={slice()[0]!}
            elapsed={elapsedOf(slice()[0]!)}
            pulse={props.pulse}
            onTap={() => props.onSelectTask(slice()[0]!.id)}
          />
        </Show>

        <Show when={count() === 2}>
          <WorkTile
            task={slice()[0]!}
            elapsed={elapsedOf(slice()[0]!)}
            width={460}
            height={197}
            wide={true}
            pulse={props.pulse}
            onTap={() => props.onSelectTask(slice()[0]!.id)}
          />
          <WorkTile
            task={slice()[1]!}
            elapsed={elapsedOf(slice()[1]!)}
            width={460}
            height={197}
            wide={true}
            pulse={props.pulse}
            onTap={() => props.onSelectTask(slice()[1]!.id)}
          />
        </Show>

        <Show when={count() === 3}>
          <View class="flex-row gap-[10px]">
            <WorkTile
              task={slice()[0]!}
              elapsed={elapsedOf(slice()[0]!)}
              width={225}
              height={197}
              wide={false}
              pulse={props.pulse}
              onTap={() => props.onSelectTask(slice()[0]!.id)}
            />
            <WorkTile
              task={slice()[1]!}
              elapsed={elapsedOf(slice()[1]!)}
              width={225}
              height={197}
              wide={false}
              pulse={props.pulse}
              onTap={() => props.onSelectTask(slice()[1]!.id)}
            />
          </View>
          <WorkTile
            task={slice()[2]!}
            elapsed={elapsedOf(slice()[2]!)}
            width={460}
            height={197}
            wide={true}
            pulse={props.pulse}
            onTap={() => props.onSelectTask(slice()[2]!.id)}
          />
        </Show>

        <Show when={count() >= 4}>
          <View class="flex-row gap-[10px]">
            <WorkTile
              task={slice()[0]!}
              elapsed={elapsedOf(slice()[0]!)}
              width={225}
              height={197}
              wide={false}
              pulse={props.pulse}
              onTap={() => props.onSelectTask(slice()[0]!.id)}
            />
            <WorkTile
              task={slice()[1]!}
              elapsed={elapsedOf(slice()[1]!)}
              width={225}
              height={197}
              wide={false}
              pulse={props.pulse}
              onTap={() => props.onSelectTask(slice()[1]!.id)}
            />
          </View>
          <View class="flex-row gap-[10px]">
            <WorkTile
              task={slice()[2]!}
              elapsed={elapsedOf(slice()[2]!)}
              width={225}
              height={197}
              wide={false}
              pulse={props.pulse}
              onTap={() => props.onSelectTask(slice()[2]!.id)}
            />
            <WorkTile
              task={slice()[3]!}
              elapsed={elapsedOf(slice()[3]!)}
              width={225}
              height={197}
              wide={false}
              pulse={props.pulse}
              onTap={() => props.onSelectTask(slice()[3]!.id)}
            />
          </View>
        </Show>
      </View>
    </View>
  );
}
