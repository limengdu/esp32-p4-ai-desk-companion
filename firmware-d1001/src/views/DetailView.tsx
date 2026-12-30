import { For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { agentIcon, cardIcon, ICONS, workStateIcon } from "../icons.ts";
import {
  cardShortName,
  exactNumber,
  formatBjDateTime,
  formatBjEpoch,
  formatDetailPeriod,
  formatDuration,
  formatMoney,
  formatResetDate,
} from "../parser.ts";
import { COLORS, formatPct, isLowPct } from "../theme.ts";
import type { DetailSelection, QuotaCard, QuotaWindow, TodayUsage, WorkTask } from "../types.ts";

export const DETAIL_VIEW_H = 350;

const ROW_H = 32;
const DIVIDER_H = 9;
const GROUP_HEADER_H = 38;
const WINDOW_ROW_H = 68;
const BALANCE_HERO_H = 80;
const BOTTOM_PAD = 18;
const WORK_SUMMARY_H = 44;
const WORK_EVENT_H = 34;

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

function cardMetaCount(card: QuotaCard): number {
  if (card.balances.length > 0 && card.windows.length === 0) {
    let n = 2;
    if (card.readAt) n++;
    if (card.lastServedAt) n++;
    return n;
  }
  let n = 1;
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
): number {
  if (!selection) return DETAIL_VIEW_H;
  if (selection.kind === "today") return DETAIL_VIEW_H; // 2-column grid fits cleanly on 1 screen.
  if (selection.kind === "card" && card) {
    let h = 6;
    if (card.balances.length > 0 && card.windows.length === 0) {
      return h + BALANCE_HERO_H + DIVIDER_H + cardMetaCount(card) * ROW_H + BOTTOM_PAD;
    }
    if (card.balances.length > 0) h += BALANCE_HERO_H + DIVIDER_H;
    if (card.windows.length > 0) {
      const groups = groupWindows(card);
      groups.forEach(([, windows], idx) => {
        if (idx > 0) h += DIVIDER_H;
        h += GROUP_HEADER_H + windows.length * WINDOW_ROW_H;
      });
      h += DIVIDER_H;
    }
    return h + cardMetaCount(card) * ROW_H + BOTTOM_PAD;
  }
  if (selection.kind === "work" && task) {
    let h = 8 + WORK_SUMMARY_H + ROW_H;
    if (task.lines.length > 0) h += ROW_H;
    if (task.lines.length > 1) h += ROW_H;
    h += DIVIDER_H + 34;
    const evCount = Math.min(8, task.events.length);
    return h + (evCount > 0 ? evCount * WORK_EVENT_H : ROW_H) + BOTTOM_PAD;
  }
  return DETAIL_VIEW_H;
}

export function computeDetailMaxScroll(
  selection: DetailSelection,
  card: QuotaCard | null,
  today: TodayUsage | null,
  task: WorkTask | null,
): number {
  return Math.max(0, computeDetailContentHeight(selection, card, today, task) - DETAIL_VIEW_H);
}

function FlatRow(props: { label: string; value: string; accent?: string; width?: number }) {
  return (
    <View
      class="flex-row items-center justify-between"
      style={{ width: props.width ?? 596, height: ROW_H, shrink: 0 }}
    >
      <Text class="text-[14px] text-[#c0c4de]">{props.label}</Text>
      <Text class="text-[16px] font-bold" style={{ textColor: props.accent ?? COLORS.text }}>
        {props.value}
      </Text>
    </View>
  );
}

function HDivider() {
  return (
    <View class="w-[596px] items-center justify-center" style={{ height: DIVIDER_H, shrink: 0 }}>
      <View class="w-[596px] h-[1px] bg-[#3a405f]" />
    </View>
  );
}

export function DetailView(props: {
  selection: Accessor<DetailSelection>;
  card: Accessor<QuotaCard | null>;
  today: Accessor<TodayUsage | null>;
  task: Accessor<WorkTask | null>;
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
    return props.card() ? cardShortName(props.card()!) : "账号详情";
  };

  const maxScroll = () =>
    computeDetailMaxScroll(props.selection(), props.card(), props.today(), props.task());

  const thumbH = () => {
    const maxS = maxScroll();
    if (maxS <= 0) return 0;
    return Math.max(28, Math.round((330 * DETAIL_VIEW_H) / (DETAIL_VIEW_H + maxS)));
  };
  const thumbY = () => {
    const maxS = maxScroll();
    if (maxS <= 0) return 0;
    const p = Math.max(0, Math.min(1, props.scrollY() / maxS));
    return Math.round(p * (330 - thumbH()));
  };

  const elapsedOf = (t: WorkTask) => {
    if (t.state !== "running" && t.state !== "waiting") return t.seconds;
    return t.seconds + Math.max(0, Math.floor((props.nowMs() - props.workReceivedMs()) / 1000));
  };

  return (
    <View
      class="absolute w-[640px] h-[400px] bg-[#111329] flex-col"
      style={{ insetL: 0, insetT: 0, translateX: props.slideX(), zIndex: 20 }}
    >
      {/* Fixed Header */}
      <View class="w-[640px] h-[50px] px-[12px] flex-row items-center justify-between bg-[#111329]">
        <View class="flex-row items-center gap-[6px]">
          <View
            class="w-[40px] h-[40px] rounded-[20px] items-center justify-center active:opacity-80"
            focusable
            onPress={props.onBack}
          >
            <Image src={ICONS.back} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
          </View>
          <Show when={props.selection()?.kind === "today"}>
            <Image src={ICONS.tokenLight} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
          </Show>
          <Show when={props.selection()?.kind === "card" && props.card()}>
            {(c) => (
              <Image src={cardIcon(c().provider, c().name)} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
            )}
          </Show>
          <Show when={props.selection()?.kind === "work" && props.task()}>
            {(t) => (
              <Image src={agentIcon(t().icon)} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
            )}
          </Show>
          <Text class="text-[22px] font-bold text-[#f9f9ff]">{title()}</Text>
        </View>
        <View
          class="h-[30px] px-[12px] rounded-[15px] bg-[#242840] items-center justify-center active:opacity-80"
          style={{ borderColor: COLORS.edge, borderWidth: 1 }}
          focusable
          onPress={props.onBack}
        >
          <Text class="text-[14px] font-bold text-[#c0c4de]">返回</Text>
        </View>
      </View>

      {/* Scrollable Content Viewport */}
      <View class="w-[640px] h-[350px] overflow-hidden relative px-[22px]">
        <View class="w-[596px] flex-col" style={{ translateY: -props.scrollY() }}>
          {/* Today Token 2-Column Overview (zero scroll) */}
          <Show when={props.selection()?.kind === "today" && props.today()}>
            {(u) => {
              const hit = () =>
                u().cacheHitRate !== null && u().cacheHitRate !== undefined
                  ? `${u().cacheHitRate!.toFixed(1).replace(/\.0$/, "")}%`
                  : "—";
              return (
                <View class="w-[596px] flex-col pt-[4px] gap-[10px]">
                  <View
                    class="w-[596px] h-[86px] rounded-[20px] bg-[#94f1d2] px-[22px] flex-row items-center justify-between"
                  >
                    <View class="flex-col gap-[2px]">
                      <Text class="text-[14px] font-bold text-[#285a56]">统计日期 {u().day}</Text>
                      <Text class="text-[28px] font-bold text-[#0b3838]">{exactNumber(u().tokens)}</Text>
                    </View>
                    <View class="flex-col items-end gap-[2px]">
                      <Text class="text-[14px] text-[#285a56]">预估费用</Text>
                      <Text class="text-[28px] font-bold text-[#0b3838]">{formatMoney(u().cost)}</Text>
                    </View>
                  </View>

                  <View class="w-[596px] flex-row gap-[10px]">
                    <View
                      class="w-[293px] rounded-[18px] bg-[#242840] px-[16px] py-[10px] flex-col"
                      style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                    >
                      <FlatRow width={261} label="输入" value={exactNumber(u().input)} />
                      <FlatRow width={261} label="输出" value={exactNumber(u().output)} />
                      <FlatRow width={261} label="缓存读取" value={exactNumber(u().cacheRead)} />
                      <FlatRow width={261} label="缓存写入" value={exactNumber(u().cacheWrite)} />
                    </View>
                    <View
                      class="w-[293px] rounded-[18px] bg-[#242840] px-[16px] py-[10px] flex-col"
                      style={{ borderColor: COLORS.edge, borderWidth: 1 }}
                    >
                      <FlatRow width={261} label="请求" value={exactNumber(u().requests)} />
                      <FlatRow width={261} label="缓存命中率" value={hit()} accent={COLORS.leaf} />
                      <FlatRow width={261} label="失败请求" value={exactNumber(u().errors)} accent={(u().errors ?? 0) > 0 ? COLORS.amber : COLORS.text} />
                      <FlatRow width={261} label="未计价请求" value={exactNumber(u().unpriced)} />
                    </View>
                  </View>
                </View>
              );
            }}
          </Show>

          {/* Card Detail */}
          <Show when={props.selection()?.kind === "card" && props.card()}>
            {(c) => (
              <View class="w-[596px] flex-col pt-[4px] pb-[18px]">
                <Show when={c().balances.length > 0}>
                  <View
                    class="w-[596px] rounded-[18px] bg-[#242840] px-[20px] flex-row items-center justify-between"
                    style={{ height: BALANCE_HERO_H, borderColor: COLORS.edge, borderWidth: 1, shrink: 0 }}
                  >
                    <Text class="text-[16px] text-[#c0c4de]">可用余额</Text>
                    <Text class="text-[28px] font-bold text-[#f9f9ff]">
                      {c().balances[0]?.display ?? "—"}
                    </Text>
                  </View>
                  <HDivider />
                </Show>

                <For each={groupWindows(c())}>
                  {([groupName, windows], idx) => (
                    <View class="w-[596px] flex-col">
                      <Show when={idx() > 0}><HDivider /></Show>
                      <View class="w-[596px] flex-row items-center justify-between" style={{ height: GROUP_HEADER_H, shrink: 0 }}>
                        <Text class="text-[18px] font-bold text-[#f9f9ff]">{groupName}</Text>
                      </View>
                      <For each={windows}>
                        {(w) => {
                          const pct = Math.max(0, Math.min(100, w.remaining ?? 0));
                          const low = isLowPct(w.remaining);
                          return (
                            <View class="w-[596px] flex-col justify-center gap-[6px]" style={{ height: WINDOW_ROW_H, shrink: 0 }}>
                              <View class="w-[596px] flex-row items-center justify-between">
                                <Text class="text-[16px] text-[#f9f9ff]">{formatDetailPeriod(w.name)}</Text>
                                <Text class="text-[14px] text-[#c0c4de]">
                                  {formatResetDate(w.resetsAt, props.nowMs())}
                                </Text>
                                <Text class="text-[18px] font-bold" style={{ textColor: low ? COLORS.amber : COLORS.text }}>
                                  {formatPct(w.remaining)}
                                </Text>
                              </View>
                              <View class="w-[596px] h-[7px] rounded-[4px] bg-[#444966] overflow-hidden">
                                <View
                                  class="h-[7px] rounded-[4px]"
                                  style={{ width: Math.max(4, Math.round(596 * (pct / 100))), bgColor: low ? COLORS.amber : COLORS.leaf }}
                                />
                              </View>
                            </View>
                          );
                        }}
                      </For>
                    </View>
                  )}
                </For>

                <Show when={c().windows.length > 0}><HDivider /></Show>
                <FlatRow label="账号类型" value={c().plan || (c().kind === "balance" ? "余额账户" : "订阅")} />
                <Show when={c().balances.length > 0 && c().windows.length === 0}>
                  <FlatRow label="服务" value={c().provider} />
                </Show>
                <Show when={c().resets !== null}>
                  <FlatRow label="可用重置次数" value={`${c().resets} 次`} />
                </Show>
                <Show when={c().readAt}>
                  <FlatRow label="读取时间" value={formatBjDateTime(c().readAt)} />
                </Show>
                <Show when={c().lastServedAt}>
                  <FlatRow label="最近使用" value={formatBjDateTime(c().lastServedAt)} />
                </Show>
                <Show when={c().last}>
                  <FlatRow label="最近使用的账号" value="是" accent={COLORS.ice} />
                </Show>
              </View>
            )}
          </Show>

          {/* Work Task Detail */}
          <Show when={props.selection()?.kind === "work" && props.task()}>
            {(t) => (
              <View class="w-[596px] flex-col pt-[4px] pb-[18px]">
                <View class="w-[596px] flex-row items-center justify-between" style={{ height: WORK_SUMMARY_H, shrink: 0 }}>
                  <View class="flex-row items-center gap-[8px]">
                    <Image src={workStateIcon(t().state)} class="w-[24px] h-[24px]" style={{ shrink: 0 }} />
                    <Text class="text-[22px] font-bold text-[#f9f9ff]">{t().agent}</Text>
                  </View>
                  <Text class="text-[22px] font-bold text-[#94f1d2]">{formatDuration(elapsedOf(t()))}</Text>
                </View>
                <FlatRow
                  label="项目"
                  value={
                    !t().project
                      ? "—"
                      : t().project.length > 24
                        ? `${t().project.slice(0, 23)}…`
                        : t().project
                  }
                />
                <Show when={t().lines.length > 0}>
                  <FlatRow label="当前进度" value={t().lines[0]!} />
                </Show>
                <Show when={t().lines.length > 1}>
                  <FlatRow label="当前状态" value={t().lines[1]!} />
                </Show>
                <HDivider />
                <View class="w-[596px] justify-center" style={{ height: 34, shrink: 0 }}>
                  <Text class="text-[16px] font-bold text-[#c0c4de]">最近进展</Text>
                </View>
                <For each={t().events.slice(-8).reverse()}>
                  {(ev) => (
                    <View class="w-[596px] flex-row items-center justify-between" style={{ height: WORK_EVENT_H, shrink: 0 }}>
                      <Text class="text-[14px] text-[#f9f9ff]">{ev[1]}</Text>
                      <Text class="text-[14px] text-[#c0c4de]">{formatBjEpoch(ev[0])}</Text>
                    </View>
                  )}
                </For>
              </View>
            )}
          </Show>
        </View>

        {/* Conditional Right Scrollbar */}
        <Show when={maxScroll() > 0}>
          <View
            class="absolute w-[4px] h-[330px] rounded-[2px] bg-[#242840]"
            style={{ insetR: 6, insetT: 8 }}
          >
            <View
              class="w-[4px] rounded-[2px] bg-[#7defc3]"
              style={{ height: thumbH(), translateY: thumbY() }}
            />
          </View>
        </Show>
      </View>
    </View>
  );
}
