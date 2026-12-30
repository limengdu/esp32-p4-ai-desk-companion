import { For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { agentIcon, cardIcon, ICONS, workStateIcon } from "../icons.ts";
import {
  cardShortName,
  exactNumber,
  formatBjDateTime,
  formatBjEpoch,
  formatCardReset,
  formatDetailPeriod,
  formatDuration,
  formatMoney,
} from "../parser.ts";
import { COLORS, formatPct, isLowPct } from "../theme.ts";
import type { DetailSelection, QuotaCard, QuotaWindow, TodayUsage, WorkTask } from "../types.ts";

export const DETAIL_VIEW_H = 411;

const ROW_H = 38;
const DIVIDER_H = 9;
const GROUP_HEADER_H = 46;
const WINDOW_ROW_H = 84;
const BALANCE_HERO_H = 96;
const BOTTOM_PAD_SCROLL = 20;
const BOTTOM_PAD_TODAY = 12;
const WORK_SUMMARY_H = 50;
const WORK_EVENT_H = 42;
const SCROLL_TRACK_H = 395;

function groupWindows(card: QuotaCard): Array<[string, QuotaWindow[]]> {
  const map = new Map<string, QuotaWindow[]>();
  for (const w of card.windows) {
    const key = w.pool || "额度";
    const list = map.get(key) ?? [];
    list.push(w);
    map.set(key, list);
  }
  return Array.from(map.entries());
}

function holdsRowCount(w: QuotaWindow): number {
  if (!w.holds) return 0;
  return 2 + (w.holds.routed ? 1 : 0);
}

function cardMetaCount(card: QuotaCard): number {
  if (card.balances.length > 0 && card.windows.length === 0) {
    let n = 2; // 账号类型, 服务
    if (card.readAt) n++;
    if (card.lastServedAt) n++;
    return n;
  }
  let n = 1; // 账号类型
  if (card.resets !== null) n++;
  if (card.readAt) n++;
  if (card.lastServedAt) n++;
  if (card.last) n++;
  return n;
}

export function computeDetailContentHeight(
  selection: DetailSelection,
  card: QuotaCard | null,
  today: TodayUsage | null,
  task: WorkTask | null,
  openEst: Record<string, boolean>,
): number {
  if (!selection) return DETAIL_VIEW_H;

  if (selection.kind === "today") {
    if (!today) return 120;
    // pt-[8] + 统计日期 + divider + 9 metric rows + pb-[12] = 409px (fits in 411px).
    return 8 + ROW_H + DIVIDER_H + 9 * ROW_H + BOTTOM_PAD_TODAY;
  }

  if (selection.kind === "card" && card) {
    let h = 0;
    if (card.balances.length > 0 && card.windows.length === 0) {
      h += BALANCE_HERO_H + DIVIDER_H + 4 + cardMetaCount(card) * ROW_H + BOTTOM_PAD_SCROLL;
      return h;
    }

    if (card.balances.length > 0) {
      h += BALANCE_HERO_H + DIVIDER_H;
    }

    if (card.windows.length > 0) {
      const groups = groupWindows(card);
      groups.forEach(([groupName, windows], idx) => {
        if (idx > 0) h += DIVIDER_H;
        h += GROUP_HEADER_H;
        for (const w of windows) {
          h += WINDOW_ROW_H;
          if (openEst[groupName] && w.holds) {
            h += 4 + holdsRowCount(w) * ROW_H;
          }
        }
      });
      h += DIVIDER_H;
    }

    h += 4 + cardMetaCount(card) * ROW_H + BOTTOM_PAD_SCROLL;
    return h;
  }

  if (selection.kind === "work" && task) {
    let h = 8 + WORK_SUMMARY_H;
    h += ROW_H; // 项目
    if (task.lines.length > 0) h += ROW_H; // 当前进度
    if (task.lines.length > 1) h += ROW_H; // 当前状态
    h += DIVIDER_H + 40; // 最近进展 header
    const evCount = Math.min(6, task.events.length);
    h += evCount > 0 ? evCount * WORK_EVENT_H : ROW_H;
    h += BOTTOM_PAD_SCROLL;
    return h;
  }

  return DETAIL_VIEW_H;
}

export function computeDetailMaxScroll(
  selection: DetailSelection,
  card: QuotaCard | null,
  today: TodayUsage | null,
  task: WorkTask | null,
  openEst: Record<string, boolean>,
): number {
  return Math.max(0, computeDetailContentHeight(selection, card, today, task, openEst) - DETAIL_VIEW_H);
}

function FlatRow(props: { label: string; value: string; accent?: string }) {
  return (
    <View
      class="w-[436px] flex-row items-center justify-between"
      style={{ height: ROW_H, shrink: 0 }}
    >
      <Text class="text-lg text-[#c0c4de]">{props.label}</Text>
      <Text
        class="text-xl font-bold"
        style={{ textColor: props.accent ?? COLORS.text }}
      >
        {props.value}
      </Text>
    </View>
  );
}

function HDivider(props: { width?: number }) {
  const w = () => props.width ?? 480;
  return (
    <View
      class="items-center justify-center"
      style={{ width: w(), height: DIVIDER_H, shrink: 0 }}
    >
      <View class="h-[1px] bg-[#3a405f]" style={{ width: w() }} />
    </View>
  );
}

function taskStateColor(state: string): string {
  if (state === "waiting") return COLORS.amber;
  if (state === "failed") return "#ffa3ac";
  if (state === "done") return COLORS.lilac;
  return COLORS.leaf;
}

function taskStateLabel(state: string): string {
  switch (state) {
    case "waiting":
      return "等你确认";
    case "failed":
      return "出错";
    case "done":
      return "已完成";
    case "stopped":
      return "已中断";
    default:
      return "进行中";
  }
}

export function DetailView(props: {
  selection: Accessor<DetailSelection>;
  card: Accessor<QuotaCard | null>;
  today: Accessor<TodayUsage | null>;
  task: Accessor<WorkTask | null>;
  openEst: Accessor<Record<string, boolean>>;
  onToggleEst: (key: string) => void;
  slideX: Accessor<number>;
  scrollY: Accessor<number>;
  nowMs: Accessor<number>;
  workReceivedMs: Accessor<number>;
  onBack: () => void;
}) {
  const title = () => {
    const sel = props.selection();
    if (!sel) return "";
    if (sel.kind === "today") return "今日 Token";
    if (sel.kind === "work") return props.task()?.agent ?? "任务详情";
    const c = props.card();
    return c ? cardShortName(c) : "账号详情";
  };

  const subtitle = () => {
    const sel = props.selection();
    if (!sel) return "";
    if (sel.kind === "today") return "";
    if (sel.kind === "work") return props.task()?.project ?? "";
    return props.card()?.plan ?? "";
  };

  const headerIcon = () => {
    const sel = props.selection();
    if (sel?.kind === "today") return ICONS.tokenLight;
    if (sel?.kind === "work") return agentIcon(props.task()?.icon ?? "agy");
    const c = props.card();
    return c ? cardIcon(c.provider, c.name) : ICONS.tokenLight;
  };

  const contentH = () =>
    computeDetailContentHeight(
      props.selection(),
      props.card(),
      props.today(),
      props.task(),
      props.openEst(),
    );

  const maxScroll = () => Math.max(0, contentH() - DETAIL_VIEW_H);

  const thumbH = () =>
    contentH() <= DETAIL_VIEW_H
      ? SCROLL_TRACK_H
      : Math.max(44, Math.round((DETAIL_VIEW_H / contentH()) * SCROLL_TRACK_H));

  const thumbY = () => {
    const ms = maxScroll();
    if (ms <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, props.scrollY() / ms));
    return Math.round(ratio * (SCROLL_TRACK_H - thumbH()));
  };

  const liveTaskSeconds = (t: WorkTask): number => {
    const active = t.state === "running" || t.state === "waiting";
    if (!active) return t.seconds;
    const delta = Math.max(0, Math.floor((props.nowMs() - props.workReceivedMs()) / 1000));
    return t.seconds + delta;
  };

  return (
    <View
      class="absolute w-[480px] h-[480px] bg-[#111329] flex-col"
      style={{ insetL: 0, insetT: 0, translateX: props.slideX(), zIndex: 25 }}
    >
      <View
        class="w-[480px] h-[68px] px-[14px] flex-row items-center justify-between bg-[#111329]"
        style={{ shrink: 0, zIndex: 2 }}
      >
        <View class="flex-row items-center gap-[8px]">
          <View
            class="w-[38px] h-[54px] items-center justify-center active:opacity-80"
            focusable
            onPress={props.onBack}
          >
            <Image src={ICONS.back} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          </View>
          <Image src={headerIcon()} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <Text class="text-2xl font-bold text-[#f9f9ff]">{title()}</Text>
        </View>
        <Show when={subtitle().length > 0}>
          <Text class="text-lg text-[#c0c4de]">{subtitle()}</Text>
        </Show>
      </View>

      <View class="w-[480px] h-[1px] bg-[#3a405f]" style={{ shrink: 0 }} />

      <View class="w-[480px] overflow-hidden relative" style={{ height: DETAIL_VIEW_H, shrink: 0 }}>
        <View
          class="w-[480px] flex-col"
          style={{ height: contentH(), shrink: 0, translateY: -props.scrollY() }}
        >
          {/* Today Token Detail (all 10 rows fit cleanly in 409px <= 411px) */}
          <Show when={props.selection()?.kind === "today" && props.today()}>
            {(u) => (
              <View class="flex-col px-[20px] pt-[8px]">
                <FlatRow label="统计日期" value={u().day || "—"} />
                <HDivider width={436} />
                <FlatRow label="总 Token" value={exactNumber(u().tokens)} accent={COLORS.leaf} />
                <FlatRow label="预估费用" value={formatMoney(u().cost)} accent={COLORS.leaf} />
                <FlatRow label="总请求数" value={exactNumber(u().requests)} />
                <FlatRow
                  label="缓存命中率"
                  value={u().cacheHitRate !== null ? `${u().cacheHitRate!.toFixed(2)}%` : "—"}
                />
                <FlatRow label="输入 Token" value={exactNumber(u().input)} />
                <FlatRow label="输出 Token" value={exactNumber(u().output)} />
                <FlatRow label="缓存读取" value={exactNumber(u().cacheRead)} />
                <FlatRow label="缓存写入" value={exactNumber(u().cacheWrite)} />
                <FlatRow
                  label="失败请求"
                  value={exactNumber(u().errors)}
                  accent={(u().errors ?? 0) > 0 ? COLORS.amber : COLORS.text}
                />
              </View>
            )}
          </Show>

          {/* Quota Account / Balance Detail */}
          <Show when={props.selection()?.kind === "card" && props.card()}>
            {(c) => (
              <View class="flex-col">
                <Show when={c().balances.length > 0}>
                  <View
                    class="w-[480px] px-[20px] flex-col justify-center gap-[4px]"
                    style={{ height: BALANCE_HERO_H, shrink: 0 }}
                  >
                    <Text class="text-lg text-[#c0c4de]">可用余额</Text>
                    <Text class="text-4xl font-bold text-[#f9f9ff]">
                      {c().balances[0]?.display ?? "—"}
                    </Text>
                  </View>
                  <HDivider width={480} />
                </Show>

                <Show when={c().windows.length > 0}>
                  <For each={groupWindows(c())}>
                    {([groupName, windows], idx) => {
                      const hasEst = () => windows.some((w) => w.holds !== null);
                      return (
                        <View class="flex-col">
                          <Show when={idx() > 0}>
                            <HDivider width={480} />
                          </Show>
                          <View
                            class="w-[480px] px-[20px] flex-row items-center justify-between"
                            style={{ height: GROUP_HEADER_H, shrink: 0 }}
                          >
                            <Text class="text-2xl font-bold text-[#f9f9ff]">{groupName}</Text>
                            <Show when={hasEst()}>
                              <View
                                class="flex-row items-center gap-[2px] h-[36px] active:opacity-80"
                                focusable
                                onPress={() => props.onToggleEst(groupName)}
                              >
                                <Text class="text-lg text-[#cdbdff]">周期容量估算</Text>
                                <Image
                                  src={ICONS.downLilac}
                                  class="w-[32px] h-[32px]"
                                  style={{ shrink: 0, rotate: props.openEst()[groupName] ? 180 : 0 }}
                                />
                              </View>
                            </Show>
                          </View>

                          <For each={windows}>
                            {(w) => {
                              const low = isLowPct(w.remaining);
                              const pct = Math.max(0, Math.min(100, w.remaining ?? 0));
                              return (
                                <View class="w-[480px] flex-col">
                                  <View
                                    class="w-[480px] px-[20px] flex-col justify-center gap-[6px]"
                                    style={{ height: WINDOW_ROW_H, shrink: 0 }}
                                  >
                                    <View class="w-[436px] flex-row items-center justify-between">
                                      <Text class="text-xl text-[#f9f9ff]">
                                        {formatDetailPeriod(w.name)}
                                      </Text>
                                      <View class="flex-row items-center gap-[8px]">
                                        <Text class="text-lg text-[#c0c4de]">剩余</Text>
                                        <Text
                                          class="text-2xl font-bold"
                                          style={{ textColor: low ? COLORS.amber : COLORS.text }}
                                        >
                                          {formatPct(w.remaining)}
                                        </Text>
                                      </View>
                                    </View>
                                    <View class="w-[436px] h-[6px] rounded-[3px] bg-[#444966] overflow-hidden">
                                      <View
                                        class="h-[6px] rounded-[3px]"
                                        style={{
                                          width: Math.max(4, Math.round(436 * (pct / 100))),
                                          bgColor: low ? COLORS.amber : COLORS.leaf,
                                        }}
                                      />
                                    </View>
                                    <View class="w-[436px] flex-row items-center justify-between">
                                      <Text class="text-lg text-[#c0c4de]">
                                        {w.used !== null ? `已用 ${formatPct(w.used)}` : ""}
                                      </Text>
                                      <Text class="text-lg text-[#c0c4de]">
                                        {formatCardReset(w.resetsAt, props.nowMs())}
                                      </Text>
                                    </View>
                                  </View>

                                  <Show when={props.openEst()[groupName] && w.holds}>
                                    {(h) => (
                                      <View class="w-[480px] px-[20px] pt-[4px] flex-col">
                                        <FlatRow
                                          label="整周期估算 Token"
                                          value={exactNumber(h().tokens)}
                                          accent={COLORS.lilac}
                                        />
                                        <FlatRow
                                          label="折合费用"
                                          value={formatMoney(h().cost)}
                                          accent={COLORS.lilac}
                                        />
                                        <Show when={h().routed}>
                                          {(r) => (
                                            <FlatRow label="网关请求" value={exactNumber(r().calls)} />
                                          )}
                                        </Show>
                                      </View>
                                    )}
                                  </Show>
                                </View>
                              );
                            }}
                          </For>
                        </View>
                      );
                    }}
                  </For>
                  <HDivider width={480} />
                </Show>

                <View class="px-[20px] pt-[4px] flex-col">
                  <Show when={c().balances.length > 0 && c().windows.length === 0}>
                    <FlatRow label="账号类型" value="余额" />
                    <FlatRow label="服务" value={cardShortName(c())} />
                  </Show>
                  <Show when={c().windows.length > 0}>
                    <Show when={c().resets !== null}>
                      <FlatRow label="可用重置次数" value={`${c().resets} 次`} />
                    </Show>
                    <FlatRow label="账号类型" value="订阅" />
                  </Show>
                  <Show when={c().readAt}>
                    <FlatRow label="读取时间" value={formatBjDateTime(c().readAt)} />
                  </Show>
                  <Show when={c().lastServedAt}>
                    <FlatRow label="最近使用" value={formatBjDateTime(c().lastServedAt)} />
                  </Show>
                  <Show when={c().windows.length > 0 && c().last}>
                    <FlatRow label="最近使用账号" value="是" accent={COLORS.leaf} />
                  </Show>
                </View>
              </View>
            )}
          </Show>

          {/* Work Task Detail */}
          <Show when={props.selection()?.kind === "work" && props.task()}>
            {(t) => (
              <View class="flex-col px-[20px] pt-[8px]">
                <View
                  class="w-[436px] flex-row items-center justify-between"
                  style={{ height: WORK_SUMMARY_H, shrink: 0 }}
                >
                  <View class="flex-row items-center gap-[6px]">
                    <Image src={workStateIcon(t().state)} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
                    <Text class="text-xl font-bold" style={{ textColor: taskStateColor(t().state) }}>
                      {taskStateLabel(t().state)}
                    </Text>
                  </View>
                  <Text class="text-2xl font-bold text-[#f9f9ff]">
                    {formatDuration(liveTaskSeconds(t()))}
                  </Text>
                </View>

                <FlatRow
                  label="项目"
                  value={
                    !t().project
                      ? "—"
                      : t().project.length > 20
                        ? `${t().project.slice(0, 19)}…`
                        : t().project
                  }
                />
                <Show when={t().lines.length > 0}>
                  <FlatRow
                    label="当前进度"
                    value={t().lines[0]!}
                    accent={taskStateColor(t().state)}
                  />
                </Show>
                <Show when={t().lines.length > 1}>
                  <FlatRow label="当前状态" value={t().lines[1]!} />
                </Show>

                <HDivider width={436} />
                <View class="w-[436px] flex-row items-center" style={{ height: 40, shrink: 0 }}>
                  <Text class="text-xl font-bold text-[#c0c4de]">最近进展</Text>
                </View>

                <Show
                  when={t().events.length > 0}
                  fallback={
                    <View class="w-[436px] items-center" style={{ height: ROW_H, shrink: 0 }}>
                      <Text class="text-lg text-[#c0c4de]">暂无进展记录</Text>
                    </View>
                  }
                >
                  <For each={t().events.slice(-6).reverse()}>
                    {(ev, idx) => (
                      <View
                        class="w-[436px] flex-row items-center justify-between"
                        style={{ height: WORK_EVENT_H, shrink: 0 }}
                      >
                        <Text class="text-lg text-[#c0c4de]">{formatBjEpoch(ev[0])}</Text>
                        <Text
                          class="text-lg font-bold"
                          style={{
                            textColor: idx() === 0 ? taskStateColor(t().state) : COLORS.text,
                          }}
                        >
                          {ev[1]}
                        </Text>
                      </View>
                    )}
                  </For>
                </Show>
              </View>
            )}
          </Show>
        </View>

        {/* Conditional right-edge scrollbar shown only when content exceeds 411px viewport */}
        <Show when={maxScroll() > 0}>
          <View
            class="absolute w-[4px] rounded-[2px] bg-[#242840]"
            style={{ insetR: 3, insetT: 8, height: SCROLL_TRACK_H }}
          >
            <View
              class="w-[4px] rounded-[2px] bg-[#cdbdff]"
              style={{ height: thumbH(), translateY: thumbY() }}
            />
          </View>
        </Show>
      </View>
    </View>
  );
}
