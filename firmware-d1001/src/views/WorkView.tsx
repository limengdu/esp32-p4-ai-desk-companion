import { For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { agentIcon, ICONS, workStateIcon } from "../icons.ts";
import { formatBjEpoch, formatDuration } from "../parser.ts";
import { COLORS } from "../theme.ts";
import type { WorkTask } from "../types.ts";

function stateStyle(state: string) {
  switch (state) {
    case "waiting":
      return { label: "等你确认", bg: "#49332c", border: "#ae754a", bw: 2, color: COLORS.amber, sub: "#ffe1be" };
    case "failed":
      return { label: "出错", bg: "#482938", border: "#aa5969", bw: 2, color: "#ffa3ac", sub: "#ffd1d4" };
    case "done":
      return { label: "已完成", bg: COLORS.surface, border: COLORS.edge, bw: 1, color: COLORS.lilac, sub: COLORS.soft };
    default:
      return { label: "进行中", bg: "#272b46", border: COLORS.edge, bw: 1, color: COLORS.leaf, sub: COLORS.soft };
  }
}

const isActive = (t: WorkTask) => t.state === "running" || t.state === "waiting";
const headline = (t: WorkTask) => (t.lines.length >= 2 ? t.lines[1]! : t.lines[0] || "正在处理任务");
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

const progress = (t: WorkTask) => (t.lines.length >= 2 ? t.lines[0]! : t.project ? `项目 ${formatProjectTag(t.project, 18)}` : "实时监控中");

function WorkTile(props: {
  task: WorkTask;
  elapsed: number;
  width: number;
  height: number;
  pulse: Accessor<number>;
  onTap: () => void;
}) {
  const st = () => stateStyle(props.task.state);
  return (
    <View
      class="rounded-[20px] px-[14px] py-[12px] flex-col justify-between overflow-hidden active:opacity-80"
      style={{
        width: props.width,
        height: props.height,
        bgColor: st().bg,
        borderColor: st().border,
        borderWidth: st().bw,
      }}
      focusable
      onPress={props.onTap}
    >
      <View class="flex-col">
        <View class="flex-row items-center justify-between gap-[6px]">
          <View class="flex-1 overflow-hidden flex-row items-center gap-[6px]">
            <Image src={agentIcon(props.task.icon)} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
            <Text class="text-[18px] font-bold text-[#f9f9ff]">{props.task.agent}</Text>
            <Show when={props.width >= 500 && props.task.project.length > 0}>
              <View class="px-[8px] h-[22px] rounded-[11px] bg-[#161a33] items-center justify-center overflow-hidden">
                <Text class="text-[14px] text-[#c0c4de]">{formatProjectTag(props.task.project, 16)}</Text>
              </View>
            </Show>
          </View>
          <Text class="text-[16px] font-bold text-[#f9f9ff]" style={{ shrink: 0 }}>
            {formatDuration(props.elapsed)}
          </Text>
        </View>
        <Show when={props.width < 500 && props.task.project.length > 0}>
          <Text class="text-[14px] text-[#c0c4de] mt-[2px]">
            {formatProjectTag(props.task.project, 18)}
          </Text>
        </Show>
      </View>

      <View class="flex-col gap-[3px]">
        <Text class="text-[14px] font-bold" style={{ textColor: st().color }}>{progress(props.task)}</Text>
        <Text class="text-[18px] font-bold text-[#f9f9ff]">{headline(props.task)}</Text>
      </View>

      <View class="flex-row items-center justify-between">
        <View
          class="flex-row items-center gap-[4px]"
          style={{ opacity: props.task.state === "running" ? 0.65 + 0.35 * props.pulse() : 1 }}
        >
          <Image src={workStateIcon(props.task.state)} class="w-[22px] h-[22px]" style={{ shrink: 0 }} />
          <Text class="text-[14px] font-bold" style={{ textColor: st().color }}>{st().label}</Text>
        </View>
        <Show when={props.task.state === "running"}>
          <View class="w-[96px] h-[5px] rounded-[3px] bg-[#161a33] overflow-hidden relative">
            <View
              class="absolute h-[5px] rounded-[3px]"
              style={{ insetT: 0, width: 34, translateX: Math.round(props.pulse() * 62), bgColor: st().color }}
            />
          </View>
        </Show>
      </View>
    </View>
  );
}

function SingleTaskSplit(props: {
  task: WorkTask;
  elapsed: number;
  pulse: Accessor<number>;
  onTap: () => void;
}) {
  const st = () => stateStyle(props.task.state);
  const events = () => props.task.events.slice(-6).reverse();

  return (
    <View class="w-[620px] h-[342px] flex-row gap-[8px]">
      {/* Left Hero Progress Card */}
      <View
        class="w-[306px] h-[342px] rounded-[22px] px-[20px] py-[18px] flex-col justify-between overflow-hidden active:opacity-80"
        style={{ bgColor: st().bg, borderColor: st().border, borderWidth: st().bw }}
        focusable
        onPress={props.onTap}
      >
        <View class="flex-col gap-[12px]">
          <View class="flex-row items-center justify-between gap-[6px]">
            <View class="flex-row items-center gap-[6px]" style={{ shrink: 0 }}>
              <Image src={agentIcon(props.task.icon)} class="w-[28px] h-[28px]" style={{ shrink: 0 }} />
              <Text class="text-[22px] font-bold text-[#f9f9ff]">{props.task.agent}</Text>
            </View>
            <Show when={props.task.project.length > 0}>
              <View class="px-[10px] h-[24px] rounded-[12px] bg-[#161a33] items-center justify-center overflow-hidden">
                <Text class="text-[14px] text-[#c0c4de]">{formatProjectTag(props.task.project, 8)}</Text>
              </View>
            </Show>
          </View>

          <Text class="text-[28px] font-bold text-[#f9f9ff] mt-[6px]">
            {formatDuration(props.elapsed)}
          </Text>
          <Text class="text-[22px] font-bold text-[#f9f9ff]">{headline(props.task)}</Text>
          <Text class="text-[16px] font-bold" style={{ textColor: st().color }}>
            {progress(props.task)}
          </Text>
        </View>

        <View class="flex-col gap-[10px]">
          <Show when={props.task.state === "running"}>
            <View class="w-[266px] h-[6px] rounded-[3px] bg-[#161a33] overflow-hidden relative">
              <View
                class="absolute h-[6px] rounded-[3px]"
                style={{ insetT: 0, width: 84, translateX: Math.round(props.pulse() * 182), bgColor: st().color }}
              />
            </View>
          </Show>
          <View class="flex-row items-center justify-between">
            <View class="flex-row items-center gap-[5px]">
              <Image src={workStateIcon(props.task.state)} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
              <Text class="text-[16px] font-bold" style={{ textColor: st().color }}>{st().label}</Text>
            </View>
            <Show when={props.task.updated > 0}>
              <Text class="text-[14px] text-[#c0c4de]">
                更新 {formatBjEpoch(props.task.updated).slice(0, 5)}
              </Text>
            </Show>
          </View>
        </View>
      </View>

      {/* Right Live Timeline Card */}
      <View
        class="w-[306px] h-[342px] rounded-[22px] px-[18px] py-[16px] bg-[#272b46] flex-col justify-between active:opacity-80"
        style={{ borderColor: COLORS.edge, borderWidth: 1 }}
        focusable
        onPress={props.onTap}
      >
        <View class="flex-col">
          <View class="w-[270px] h-[26px] flex-row items-center justify-between">
            <Text class="text-[16px] font-bold text-[#c0c4de]">最近进展</Text>
            <View class="flex-row items-center">
              <Text class="text-[14px] font-bold text-[#cdbdff]">详情</Text>
              <Image src={ICONS.right} class="w-[20px] h-[20px]" style={{ shrink: 0 }} />
            </View>
          </View>
          <View class="w-[270px] h-[1px] bg-[#3a405f] my-[8px]" />
          <Show
            when={events().length > 0}
            fallback={
              <View class="w-[270px] h-[180px] items-center justify-center">
                <Text class="text-[16px] text-[#c0c4de]">暂无进展记录</Text>
              </View>
            }
          >
            <For each={events()}>
              {(ev, idx) => (
                <View class="w-[270px] h-[38px] flex-row items-center justify-between">
                  <View class="flex-row items-center gap-[8px]">
                    <View
                      class="w-[8px] h-[8px] rounded-[4px]"
                      style={{ bgColor: idx() === 0 ? st().color : "#555c82" }}
                    />
                    <Text
                      class={idx() === 0 ? "text-[14px] font-bold text-[#f9f9ff]" : "text-[14px] text-[#c0c4de]"}
                    >
                      {ev[1]}
                    </Text>
                  </View>
                  <Text class="text-[14px] text-[#9da4c8]">{formatBjEpoch(ev[0])}</Text>
                </View>
              )}
            </For>
          </Show>
        </View>

        <View class="w-[270px] flex-row items-center justify-between">
          <Text class="text-[14px] text-[#9da4c8]">点击查看完整详情</Text>
          <Text class="text-[14px] font-bold text-[#94f1d2]">实时监控中</Text>
        </View>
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
    if (!isActive(t)) return t.seconds;
    return t.seconds + Math.max(0, Math.floor((props.nowMs() - props.workReceivedMs()) / 1000));
  };

  return (
    <View
      class="absolute w-[640px] h-[400px] bg-[#111329] flex-col"
      style={{ insetL: 0, insetT: 0, zIndex: 15 }}
    >
      <View class="w-[640px] h-[48px] px-[14px] flex-row items-center justify-between relative">
        <View class="flex-row items-center gap-[8px]">
          <View class="w-[54px] h-[36px] overflow-hidden relative">
            <Image src={ICONS.mascot} class="absolute w-[92px] h-[46px]" style={{ insetL: 0, insetT: 0 }} />
          </View>
          <Text class="text-[22px] font-bold text-[#f9f9ff]">工作台</Text>
        </View>

        <View
          class="absolute w-[56px] h-[44px] items-center justify-center active:opacity-80"
          style={{ insetL: 292, insetT: 2 }}
          focusable
          onPress={props.onOpenCenter}
        >
          <Image src={ICONS.down} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
        </View>

        <View class="flex-row items-center gap-[6px]">
          <Show when={pageCount() > 1}>
            <View
              class="h-[32px] px-[10px] rounded-[16px] bg-[#242840] items-center justify-center active:opacity-80"
              style={{ borderColor: COLORS.edge, borderWidth: 1 }}
              focusable
              onPress={props.onTogglePage}
            >
              <Text class="text-[14px] font-bold text-[#f9f9ff]">
                {props.page() + 1}/{pageCount()}
              </Text>
            </View>
          </Show>
          <View
            class="h-[32px] px-[14px] rounded-[16px] bg-[#242840] items-center justify-center active:opacity-80"
            style={{ borderColor: COLORS.ice, borderWidth: 1 }}
            focusable
            onPress={props.onDismiss}
          >
            <Text class="text-[14px] font-bold text-[#94f1d2]">查看额度</Text>
          </View>
        </View>
      </View>

      <View class="w-[640px] h-[352px] px-[10px] pb-[10px] flex-col gap-[8px]">
        <Show when={count() === 1}>
          <SingleTaskSplit
            task={slice()[0]!}
            elapsed={elapsedOf(slice()[0]!)}
            pulse={props.pulse}
            onTap={() => props.onSelectTask(slice()[0]!.id)}
          />
        </Show>

        <Show when={count() === 2}>
          <View class="flex-row gap-[8px]">
            <WorkTile task={slice()[0]!} elapsed={elapsedOf(slice()[0]!)} width={306} height={342} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[0]!.id)} />
            <WorkTile task={slice()[1]!} elapsed={elapsedOf(slice()[1]!)} width={306} height={342} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[1]!.id)} />
          </View>
        </Show>

        <Show when={count() === 3}>
          <View class="flex-row gap-[8px]">
            <WorkTile task={slice()[0]!} elapsed={elapsedOf(slice()[0]!)} width={306} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[0]!.id)} />
            <WorkTile task={slice()[1]!} elapsed={elapsedOf(slice()[1]!)} width={306} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[1]!.id)} />
          </View>
          <WorkTile task={slice()[2]!} elapsed={elapsedOf(slice()[2]!)} width={620} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[2]!.id)} />
        </Show>

        <Show when={count() >= 4}>
          <View class="flex-row gap-[8px]">
            <WorkTile task={slice()[0]!} elapsed={elapsedOf(slice()[0]!)} width={306} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[0]!.id)} />
            <WorkTile task={slice()[1]!} elapsed={elapsedOf(slice()[1]!)} width={306} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[1]!.id)} />
          </View>
          <View class="flex-row gap-[8px]">
            <WorkTile task={slice()[2]!} elapsed={elapsedOf(slice()[2]!)} width={306} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[2]!.id)} />
            <WorkTile task={slice()[3]!} elapsed={elapsedOf(slice()[3]!)} width={306} height={167} pulse={props.pulse} onTap={() => props.onSelectTask(slice()[3]!.id)} />
          </View>
        </Show>
      </View>
    </View>
  );
}
