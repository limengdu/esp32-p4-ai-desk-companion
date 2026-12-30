import { For, Show } from "solid-js";
import type { Accessor } from "solid-js";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { cardIcon, ICONS } from "../icons.ts";
import {
  cardShortName,
  compactTokens,
  formatBjDateTime,
  formatBjTime,
  formatCardReset,
  formatMoney,
  formatResetDate,
  formatShortEta,
  formatWeekLabel,
  isAntigravityCard,
  isSingleRingCard,
} from "../parser.ts";
import { COLORS, formatPct, isLowPct } from "../theme.ts";
import type { QuotaCard, TodayUsage } from "../types.ts";

function cardStyleClass(provider: string): string {
  if (provider === "deepseek") {
    return "w-[225px] h-[197px] rounded-[24px] px-[14px] pt-[12px] pb-[10px] flex-col bg-[#253659] contain-strict active:opacity-80";
  }
  if (provider === "ccmax") {
    return "w-[225px] h-[197px] rounded-[24px] px-[14px] pt-[12px] pb-[10px] flex-col bg-[#382f57] contain-strict active:opacity-80";
  }
  return "w-[225px] h-[197px] rounded-[24px] px-[14px] pt-[12px] pb-[10px] flex-col bg-[#272b46] contain-strict active:opacity-80";
}

function cardBorderColor(provider: string): string {
  if (provider === "deepseek") return "#38537c";
  if (provider === "ccmax") return "#514471";
  return COLORS.edge;
}

function CardHeader(props: { card: QuotaCard; cached: boolean }) {
  return (
    <View class="w-[197px] h-[29px] flex-row items-center justify-between">
      <View class="flex-row items-center gap-[5px]">
        <Image src={cardIcon(props.card.provider, props.card.name)} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
        <Text class="text-[22px] font-bold text-[#f9f9ff]">
          {cardShortName(props.card)}
        </Text>
      </View>
      <Show when={props.cached}>
        <Text class="text-base font-bold text-[#ffbd73]">上次</Text>
      </Show>
    </View>
  );
}

function MultiBarBody(props: {
  card: QuotaCard;
  barScale: Accessor<number>;
  nowMs: Accessor<number>;
}) {
  const shown = () => props.card.windows.slice(0, 4);
  const primaryReset = () =>
    props.card.windows.find((w) => !w.aside && w.resetsAt)?.resetsAt ??
    props.card.windows.find((w) => w.resetsAt)?.resetsAt ??
    null;

  return (
    <View class="w-[197px] flex-1 flex-col justify-between pt-[4px]">
      <View class="w-[197px] flex-col gap-[2px]">
        <For each={shown()}>
          {(win) => {
            const pct = Math.max(0, Math.min(100, win.remaining ?? 0));
            const low = isLowPct(win.remaining);
            const barW = () => Math.max(3, Math.round(197 * (pct / 100) * props.barScale()));
            const label = win.name.length > 14 ? win.name.slice(0, 13) + "…" : win.name;
            return (
              <View class="w-[197px] h-[28px] flex-col justify-center gap-[2px]">
                <View class="w-[197px] flex-row items-center justify-between">
                  <Text class="text-base text-[#f9f9ff]">{label}</Text>
                  <Text
                    class="text-base font-bold"
                    style={{ textColor: low ? COLORS.amber : COLORS.text }}
                  >
                    {formatPct(win.remaining)}
                  </Text>
                </View>
                <View class="w-[197px] h-[4px] rounded-[2px] bg-[#444966] overflow-hidden">
                  <View
                    class="h-[4px] rounded-[2px]"
                    style={{
                      width: barW(),
                      bgColor: low ? COLORS.amber : COLORS.lilac,
                    }}
                  />
                </View>
              </View>
            );
          }}
        </For>
      </View>

      <Show when={primaryReset()}>
        <View class="w-[197px] h-[24px] flex-row items-center justify-center">
          <Image src={ICONS.clock} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
          <Text class="text-base text-[#c0c4de]">
            {formatResetDate(primaryReset(), props.nowMs())}
          </Text>
        </View>
      </Show>
    </View>
  );
}

function SingleRingBody(props: {
  card: QuotaCard;
  barScale: Accessor<number>;
  nowMs: Accessor<number>;
}) {
  const win = () => props.card.windows[0];
  const pct = () => Math.max(0, Math.min(100, win()?.remaining ?? 0));
  const low = () => isLowPct(win()?.remaining);
  const sweep = () => Math.max(2, pct() * 3.6 * props.barScale());

  return (
    <View class="w-[197px] flex-1 flex-col justify-between pt-[8px]">
      <View class="w-[197px] flex-row items-center justify-between">
        <View class="w-[100px] h-[100px] items-center justify-center relative">
          <View
            class="absolute w-[100px] h-[100px] overflow-hidden"
            style={{ insetL: 0, insetT: 0 }}
          >
            <Image
              src={ICONS.ringTrack}
              class="absolute w-[128px] h-[128px]"
              style={{ insetL: -14, insetT: -14 }}
            />
          </View>
          <View
            class="absolute w-[100px] h-[100px]"
            style={{
              insetL: 0,
              insetT: 0,
              bgColor: low() ? COLORS.amber : COLORS.leaf,
              arcStart: -90,
              arcSweep: sweep(),
              arcWidth: 9,
            }}
          />
          <Text
            class="text-[30px] font-bold"
            style={{ textColor: low() ? COLORS.amber : COLORS.text }}
          >
            {formatPct(win()?.remaining)}
          </Text>
        </View>

        <View class="w-[88px] flex-col gap-[6px]">
          <Text class="text-lg font-bold text-[#f9f9ff]">
            {formatWeekLabel(win()?.name ?? "")}
          </Text>
          <Show when={props.card.resets !== null}>
            <Text class="text-base text-[#c0c4de]">可重置 {props.card.resets} 次</Text>
          </Show>
        </View>
      </View>

      <View class="w-[197px] h-[24px] flex-row items-center justify-center">
        <Image src={ICONS.clock} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
        <Text class="text-base text-[#c0c4de]">
          {formatCardReset(win()?.resetsAt, props.nowMs())}
        </Text>
      </View>
    </View>
  );
}

function AntigravityBody(props: { card: QuotaCard; nowMs: Accessor<number> }) {
  const findWin = (pool: string, span: string) =>
    props.card.windows.find((w) => w.pool === pool && w.name.includes(span));

  const Group = (g: { title: string; pool: string }) => {
    const w7 = findWin(g.pool, "7 days");
    const w5 = findWin(g.pool, "5 hours");
    const etaLabel = () => {
      if (w5?.resetsAt) return `5h ${formatShortEta(w5.resetsAt, props.nowMs())}`;
      if (w7?.resetsAt) return formatShortEta(w7.resetsAt, props.nowMs());
      return "";
    };
    const etaAccent = () => (w5?.resetsAt ? COLORS.ice : "#9da4c8");
    const resetLine = () => {
      if (w7?.resetsAt) return `7天 ${formatResetDate(w7.resetsAt, props.nowMs())}`;
      if (w5?.resetsAt) return `5h ${formatResetDate(w5.resetsAt, props.nowMs())}`;
      return "暂无恢复时间";
    };

    return (
      <View class="w-[197px] h-[64px] flex-col justify-between">
        <View class="w-[197px] h-[20px] flex-row items-center justify-between">
          <Text class="text-base font-bold text-[#c0c4de]">{g.title}</Text>
          <Show when={etaLabel().length > 0}>
            <Text class="text-base font-bold" style={{ textColor: etaAccent() }}>
              {etaLabel()}
            </Text>
          </Show>
        </View>
        <View class="w-[197px] h-[22px] flex-row items-center">
          <View class="w-[88px] flex-row items-center justify-between">
            <Text class="text-base text-[#c0c4de]">7天</Text>
            <Text
              class="text-lg font-bold"
              style={{ textColor: isLowPct(w7?.remaining) ? COLORS.amber : COLORS.text }}
            >
              {formatPct(w7?.remaining)}
            </Text>
          </View>
          <View class="w-[1px] h-[15px] bg-[#444966] mx-[5px]" />
          <View class="w-[98px] flex-row items-center justify-between">
            <Text class="text-base text-[#c0c4de]">5小时</Text>
            <Text
              class="text-lg font-bold"
              style={{ textColor: isLowPct(w5?.remaining) ? COLORS.amber : COLORS.text }}
            >
              {formatPct(w5?.remaining)}
            </Text>
          </View>
        </View>
        <View class="w-[197px] h-[19px] flex-row items-center">
          <Text class="text-base text-[#9da4c8]">{resetLine()}</Text>
        </View>
      </View>
    );
  };

  return (
    <View class="w-[197px] flex-1 flex-col justify-center pt-[2px]">
      <Group title="Gemini" pool="Gemini" />
      <View class="w-[197px] h-[1px] bg-[#3a405f] my-[5px]" />
      <Group title="Claude/GPT" pool="Claude & GPT" />
    </View>
  );
}

function BalanceBody(props: { card: QuotaCard }) {
  const bal = () => props.card.balances[0];
  return (
    <View class="w-[197px] flex-1 flex-col justify-between pt-[10px]">
      <View class="flex-col gap-[3px]">
        <Text class="text-lg text-[#c0c4de]">可用余额</Text>
        <Text class="text-4xl font-bold text-[#f9f9ff]">{bal()?.display ?? "—"}</Text>
      </View>
      <View class="w-[197px] flex-col gap-[3px]">
        <Show when={props.card.readAt}>
          <View class="w-[197px] flex-row items-center justify-between">
            <Text class="text-base text-[#c0c4de]">读取时间</Text>
            <Text class="text-base font-bold text-[#f9f9ff]">
              {formatBjTime(props.card.readAt)}
            </Text>
          </View>
        </Show>
        <Show when={props.card.lastServedAt}>
          <View class="w-[197px] flex-row items-center justify-between">
            <Text class="text-base text-[#c0c4de]">最近使用</Text>
            <Text class="text-base font-bold text-[#f9f9ff]">
              {formatBjDateTime(props.card.lastServedAt)}
            </Text>
          </View>
        </Show>
      </View>
    </View>
  );
}

export function AccountCard(props: {
  card: QuotaCard;
  stale?: boolean;
  barScale: Accessor<number>;
  nowMs: Accessor<number>;
  onTap: () => void;
  onRetry: () => void;
}) {
  const hasData = () => props.card.windows.length > 0 || props.card.balances.length > 0;
  // Per-card 上次 badge is reserved for individual account read errors; global stale lives in TopBar.
  const cached = () => props.card.readError && hasData();

  return (
    <View
      class={cardStyleClass(props.card.provider)}
      style={{
        borderColor: cardBorderColor(props.card.provider),
        borderWidth: 1,
      }}
      focusable
      onPress={props.onTap}
    >
      <CardHeader card={props.card} cached={cached()} />

      <Show
        when={hasData()}
        fallback={
          <View class="w-[197px] flex-1 flex-col pt-[16px]">
            <Text class="text-[22px] font-bold text-[#f9f9ff]">
              {props.card.readError ? "额度读取失败" : "暂无可用读数"}
            </Text>
            <Show when={props.card.readError}>
              <Text class="text-base text-[#c0c4de] mt-[4px]">暂无可用读数</Text>
            </Show>
            <View
              class="flex-row items-center gap-[7px] h-[44px] mt-[12px] active:opacity-80"
              focusable
              onPress={props.onRetry}
            >
              <Image src={ICONS.refreshWarn} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
              <Text class="text-lg font-bold text-[#ffbd73]">重新读取</Text>
            </View>
          </View>
        }
      >
        <Show when={props.card.kind === "balance"}>
          <BalanceBody card={props.card} />
        </Show>
        <Show when={props.card.kind !== "balance" && isAntigravityCard(props.card)}>
          <AntigravityBody card={props.card} nowMs={props.nowMs} />
        </Show>
        <Show when={props.card.kind !== "balance" && isSingleRingCard(props.card)}>
          <SingleRingBody card={props.card} barScale={props.barScale} nowMs={props.nowMs} />
        </Show>
        <Show
          when={
            props.card.kind !== "balance" &&
            !isAntigravityCard(props.card) &&
            !isSingleRingCard(props.card)
          }
        >
          <MultiBarBody card={props.card} barScale={props.barScale} nowMs={props.nowMs} />
        </Show>
      </Show>
    </View>
  );
}

export function EmptyCard() {
  return (
    <View
      class="w-[225px] h-[197px] rounded-[24px] bg-[#181b33] items-center justify-center"
      style={{ borderColor: "#282e4d", borderWidth: 1 }}
    >
      <Text class="text-xl font-bold text-[#586085]">暂无账号</Text>
    </View>
  );
}

export function TodayCard(props: {
  usage: TodayUsage | null;
  onTap: () => void;
}) {
  const hit = () => {
    const v = props.usage?.cacheHitRate;
    if (v === null || v === undefined || !Number.isFinite(v)) return "—";
    return `${v.toFixed(1).replace(/\.0$/, "")}%`;
  };

  return (
    <View
      class="w-[225px] h-[197px] rounded-[24px] px-[14px] pt-[12px] pb-[10px] flex-col bg-[#94f1d2] contain-strict active:opacity-80"
      focusable
      onPress={props.onTap}
    >
      <View class="w-[197px] h-[26px] flex-row items-center gap-[3px]">
        <Image src={ICONS.token} class="w-[32px] h-[32px]" style={{ shrink: 0 }} />
        <Text class="text-[22px] font-bold text-[#0b3838]">今日 Token</Text>
      </View>

      <Text class="text-4xl font-bold text-[#0b3838] mt-[1px] mb-[2px]">
        {props.usage ? compactTokens(props.usage.tokens) : "—"}
      </Text>

      <Show
        when={props.usage}
        fallback={<Text class="text-lg font-bold text-[#285a56] mt-[10px]">等待今日统计</Text>}
      >
        {(u) => (
          <View class="w-[197px] flex-col gap-[1px]">
            <View class="w-[197px] h-[20px] flex-row items-center justify-between">
              <Text class="text-base text-[#285a56]">费用</Text>
              <Text class="text-lg font-bold text-[#0b3838]">{formatMoney(u().cost)}</Text>
            </View>
            <View class="w-[197px] h-[20px] flex-row items-center justify-between">
              <Text class="text-base text-[#285a56]">请求</Text>
              <Text class="text-lg font-bold text-[#0b3838]">{u().requests ?? "—"}</Text>
            </View>
            <View class="w-[197px] h-[20px] flex-row items-center justify-between">
              <Text class="text-base text-[#285a56]">缓存命中</Text>
              <Text class="text-lg font-bold text-[#0b3838]">{hit()}</Text>
            </View>
            <View class="w-[197px] h-[20px] flex-row items-center justify-between">
              <Text class="text-base text-[#285a56]">输入</Text>
              <Text class="text-lg font-bold text-[#0b3838]">{compactTokens(u().input)}</Text>
            </View>
            <View class="w-[197px] h-[20px] flex-row items-center justify-between">
              <Text class="text-base text-[#285a56]">输出</Text>
              <Text class="text-lg font-bold text-[#0b3838]">{compactTokens(u().output)}</Text>
            </View>
          </View>
        )}
      </Show>
    </View>
  );
}
