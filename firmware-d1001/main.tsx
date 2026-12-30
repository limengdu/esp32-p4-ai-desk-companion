import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { mount } from "@pocketjs/framework/solid";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { onFrame } from "@pocketjs/framework/solid/lifecycle";
import {
  bridgeHost,
  brightness,
  pointer,
  pollDeviceBridge,
  quotas,
  requestBrightness,
  requestPlayChime,
  requestSyncNow,
  requestToggleMute,
  requestVolume,
  requestWifiConnect,
  requestWifiScan,
  syncing,
  syncState,
  volume,
  wifiAps,
  wifiIp,
  wifiScanning,
  wifiSsid,
  wifiState,
  work,
} from "./src/device.ts";
import { ICONS } from "./src/icons.ts";
import { formatBjTime } from "./src/parser.ts";
import { clamp, springStep } from "./src/theme.ts";
import { TuantuanMotion, type FacePose } from "./src/tuantuanMotion.ts";
import type { DetailSelection, QuotaCard, WorkTask } from "./src/types.ts";
import { AccountCard, EmptyCard, TodayCard } from "./src/views/AccountCard.tsx";
import { ControlCenter } from "./src/views/ControlCenter.tsx";
import { computeDetailMaxScroll, DetailView } from "./src/views/DetailView.tsx";
import { TopBar } from "./src/views/TopBar.tsx";
import { TuantuanFaceOverlay } from "./src/views/TuantuanAvatar.tsx";
import { WifiView } from "./src/views/WifiView.tsx";
import { WorkView } from "./src/views/WorkView.tsx";

function TuantuanD1001App() {
  const [page, setPage] = createSignal(0);
  const [workPage, setWorkPage] = createSignal(0);
  const [workDismissed, setWorkDismissed] = createSignal(false);
  const [workReturnSec, setWorkReturnSec] = createSignal(0);
  const [workReceivedMs, setWorkReceivedMs] = createSignal(Date.now());
  const [selection, setSelection] = createSignal<DetailSelection>(null);
  const [centerOpen, setCenterOpen] = createSignal(false);
  const [wifiOpen, setWifiOpen] = createSignal(false);
  const [wifiInPassword, setWifiInPassword] = createSignal(false);
  const [faceOpen, setFaceOpen] = createSignal(false);
  const [nowMs, setNowMs] = createSignal(Date.now());

  const [pagerX, setPagerX] = createSignal(0);
  const [drawerP, setDrawerP] = createSignal(0);
  const [detailX, setDetailX] = createSignal(640);
  const [scrollY, setScrollY] = createSignal(0);
  const [wifiScrollY, setWifiScrollY] = createSignal(0);
  const [faceP, setFaceP] = createSignal(0);
  const [barScale, setBarScale] = createSignal(0.05);
  const [pulse, setPulse] = createSignal(0);
  const [pose, setPose] = createSignal<FacePose>({
    gazeX: 0, gazeY: 0, opening: 1, yaw: 0, pitch: 0, mood: "idle",
  });

  const motion = new TuantuanMotion();
  const startMs = Date.now();
  let prevFrameMs = startMs;
  let clockOffsetMs = 0;
  const wallNowMs = () => Date.now() + clockOffsetMs;
  const applyClockOffset = (serverMs: number) => {
    if (!Number.isFinite(serverMs) || serverMs <= 1_700_000_000_000) return;
    const nextOffset = serverMs - Date.now();
    const shift = nextOffset - clockOffsetMs;
    clockOffsetMs = nextOffset;
    if (shift !== 0) setWorkReceivedMs((prev) => prev + shift);
    setNowMs(wallNowMs());
  };
  let faceCloseAt = 0;
  let lastClockTick = 0;
  let lastWorkCount = 0;
  let seededWorkStates = false;
  let prevTaskStates: Record<string, string> = {};
  const missingPolls: Record<string, number> = {};
  let wasBlinking = false;
  let lastInteractionMs = Date.now();

  let pagerPos = 0, pagerVel = 0;
  let drawerPos = 0, drawerVel = 0;
  let detailPos = 640, detailVel = 0;
  let scrollPos = 0, scrollVel = 0;
  let wifiScrollPos = 0, wifiScrollVel = 0;
  let facePos = 0, faceVel = 0;
  let barPos = 0.05, barVel = 0;

  let dragMode: "" | "pager" | "drawer-open" | "drawer-close" | "brightness" | "volume" | "detail-scroll" | "edge-back" | "wifi-scroll" = "";
  let dragStartX = 0, dragStartY = 0, dragLastY = 0, dragBaseVal = 0;
  let swipeGuardUntil = 0;

  const cards = createMemo(() => quotas()?.cards ?? []);
  // 3x2 grid holds 5 accounts + stationary TodayCard on page 1.
  const pageCount = createMemo(() => (cards().length > 5 ? 2 : 1));
  const syncTime = createMemo(() => formatBjTime(quotas()?.syncedAt));
  const activeTasks = createMemo<WorkTask[]>(() => work()?.tasks ?? []);
  const showWork = createMemo(
    () => activeTasks().length > 0 && !workDismissed() && !centerOpen() && !wifiOpen() && !faceOpen() && selection() === null,
  );

  const selectedCard = createMemo<QuotaCard | null>(() => {
    const sel = selection();
    return sel && sel.kind === "card" ? cards().find((c) => c.id === sel.cardId) ?? null : null;
  });
  const selectedTask = createMemo<WorkTask | null>(() => {
    const sel = selection();
    return sel && sel.kind === "work" ? activeTasks().find((t) => t.id === sel.taskId) ?? null : null;
  });

  createEffect(() => {
    const q = quotas();
    if (!q) return;
    barPos = 0.25;
    barVel = 0;
    const srv = q.servedAt ?? q.syncedAt;
    if (srv) applyClockOffset(Date.parse(srv));
  });

  const wifiMaxScroll = () => Math.max(0, Math.ceil(wifiAps().length / 2) * 76 - 8 - 332);
  createEffect(() => {
    void wifiAps();
    void wifiOpen();
    wifiScrollPos = 0;
    wifiScrollVel = 0;
    setWifiScrollY(0);
  });

  const detailMaxScroll = () =>
    computeDetailMaxScroll(selection(), selectedCard(), quotas()?.todayUsage ?? null, selectedTask());

  const touchActivity = () => { lastInteractionMs = Date.now(); };
  const dismissWorkToQuotas = () => { setWorkDismissed(true); lastInteractionMs = Date.now(); setWorkReturnSec(20); };
  const returnToWork = () => { closeDetail(); setWorkDismissed(false); setWorkReturnSec(0); lastInteractionMs = Date.now(); };

  createEffect(() => {
    const w = work();
    if (!w) return;
    if (w.now > 1_700_000_000) applyClockOffset(w.now * 1000);
    setWorkReceivedMs(wallNowMs());

    const tasks = w.tasks ?? [];
    const nextMap: Record<string, string> = {};
    for (const t of tasks) {
      nextMap[t.id] = t.state;
      delete missingPolls[t.id];
    }
    if (seededWorkStates) {
      let chime: "" | "failed" | "waiting" | "finished" = "";
      for (const t of tasks) {
        const prev = prevTaskStates[t.id];
        if (t.state === "failed" && prev !== "failed") { chime = "failed"; break; }
        if (t.state === "waiting" && prev !== "waiting") chime = "waiting";
      }
      if (!chime) {
        for (const t of tasks) {
          const prev = prevTaskStates[t.id];
          if (t.state === "done" && (prev === "running" || prev === "waiting")) { chime = "finished"; break; }
        }
      }
      const hasUnavailable = (w.unavailable?.length ?? 0) > 0;
      for (const id of Object.keys(prevTaskStates)) {
        const prev = prevTaskStates[id];
        if ((prev === "running" || prev === "waiting") && !(id in nextMap)) {
          if (hasUnavailable) {
            nextMap[id] = prev;
          } else {
            const misses = (missingPolls[id] ?? 0) + 1;
            if (misses < 2) {
              missingPolls[id] = misses;
              nextMap[id] = prev;
            } else {
              delete missingPolls[id];
              if (!chime) chime = "finished";
            }
          }
        }
      }
      if (chime) requestPlayChime(chime);
    } else {
      seededWorkStates = true;
    }
    prevTaskStates = nextMap;
  });

  createEffect(() => {
    const count = activeTasks().length;
    if ((count > 0 && lastWorkCount === 0) || count === 0) {
      setWorkDismissed(false);
      setWorkReturnSec(0);
    }
    lastWorkCount = count;
  });

  const openFace = () => { touchActivity(); const t = Date.now() - startMs; motion.pet(t); setFaceOpen(true); faceCloseAt = t + 4200; };
  const petFace = () => { touchActivity(); const t = Date.now() - startMs; motion.pet(t); faceCloseAt = t + 4200; };
  const closeDetail = () => { touchActivity(); setSelection(null); scrollPos = 0; scrollVel = 0; setScrollY(0); };
  const openDetail = (sel: DetailSelection) => {
    if (Date.now() < swipeGuardUntil) return;
    touchActivity();
    scrollPos = 0;
    scrollVel = 0;
    setScrollY(0);
    setSelection(sel);
  };

  onFrame(() => {
    pollDeviceBridge();
    const now = Date.now();
    const dt = clamp((now - prevFrameMs) / 1000, 1 / 120, 1 / 20);
    prevFrameMs = now;
    const tMs = now - startMs;
    const clockInterval =
      showWork() || (workDismissed() && activeTasks().length > 0) || selection()?.kind === "work"
        ? 1000
        : 10000;
    if (now - lastClockTick >= clockInterval) {
      lastClockTick = now;
      setNowMs(wallNowMs());
    }

    if (activeTasks().length > 0 && workDismissed()) {
      if (wifiOpen() || centerOpen() || faceOpen()) {
        lastInteractionMs = now;
      } else {
        const remain = Math.max(0, Math.ceil((20000 - (now - lastInteractionMs)) / 1000));
        if (remain !== workReturnSec()) setWorkReturnSec(remain);
        if (remain <= 0) returnToWork();
      }
    } else if (workReturnSec() !== 0) {
      setWorkReturnSec(0);
    }

    if (showWork()) setPulse(0.5 + 0.5 * Math.sin(tMs * 0.005));

    const nextPose = motion.update(tMs);
    if (faceOpen()) {
      setPose(nextPose);
    } else {
      const isBlinking = nextPose.opening < 0.35;
      if (isBlinking !== wasBlinking) {
        wasBlinking = isBlinking;
        setPose(nextPose);
      }
    }
    if (faceOpen() && faceCloseAt > 0 && tMs >= faceCloseAt) {
      setFaceOpen(false);
      faceCloseAt = 0;
    }

    if (pointer.down && !pointer.wasDown) {
      lastInteractionMs = now;
      dragStartX = pointer.x; dragStartY = pointer.y; dragLastY = pointer.y; dragMode = "";
      if (faceOpen()) {
        // Handled by tap callbacks.
      } else if (wifiOpen()) {
        if (!wifiInPassword() && pointer.y >= 56 && wifiMaxScroll() > 0) {
          dragMode = "wifi-scroll"; dragBaseVal = wifiScrollPos; wifiScrollVel = 0;
        }
      } else if (centerOpen()) {
        if (pointer.y >= 192 && pointer.y <= 258) {
          dragMode = "brightness";
          requestBrightness(clamp(((pointer.x - 20) / 600) * 100, 0, 100));
        } else if (pointer.y >= 274 && pointer.y <= 340) {
          dragMode = "volume";
          requestVolume(Math.round(clamp(((pointer.x - 20) / 600) * 100, 0, 100)), false);
        } else if (pointer.y >= 344) {
          dragMode = "drawer-close"; dragBaseVal = drawerPos;
        }
      } else if (selection() !== null) {
        if (pointer.x <= 24 || pointer.x >= 616) {
          dragMode = "edge-back"; dragBaseVal = detailPos;
        } else if (pointer.y >= 50 && detailMaxScroll() > 0) {
          dragMode = "detail-scroll"; dragBaseVal = scrollPos; scrollVel = 0;
        }
      } else if (pointer.y <= 36) {
        dragMode = "drawer-open"; dragBaseVal = drawerPos;
      } else if (!showWork() && pageCount() > 1) {
        dragMode = "pager"; dragBaseVal = pagerPos;
      }
    } else if (pointer.down && dragMode) {
      lastInteractionMs = now;
      const dx = pointer.x - dragStartX;
      const dy = pointer.y - dragStartY;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) swipeGuardUntil = now + 220;

      if (dragMode === "brightness") {
        requestBrightness(clamp(((pointer.x - 20) / 600) * 100, 0, 100));
      } else if (dragMode === "volume") {
        requestVolume(Math.round(clamp(((pointer.x - 20) / 600) * 100, 0, 100)), false);
      } else if (dragMode === "drawer-open") {
        drawerPos = clamp(dy / 360, 0, 1); drawerVel = 0;
      } else if (dragMode === "drawer-close") {
        drawerPos = clamp(1 + dy / 360, 0, 1); drawerVel = 0;
      } else if (dragMode === "pager") {
        const minX = -(pageCount() - 1) * 640;
        let next = dragBaseVal + dx;
        if (next > 0) next *= 0.35;
        if (next < minX) next = minX + (next - minX) * 0.35;
        pagerPos = next; pagerVel = 0;
      } else if (dragMode === "detail-scroll") {
        const step = dragLastY - pointer.y; dragLastY = pointer.y;
        scrollPos = clamp(scrollPos + step, -28, detailMaxScroll() + 28);
        scrollVel = step * 0.85;
      } else if (dragMode === "wifi-scroll") {
        const step = dragLastY - pointer.y; dragLastY = pointer.y;
        wifiScrollPos = clamp(wifiScrollPos + step, -28, wifiMaxScroll() + 28);
        wifiScrollVel = step * 0.85;
      } else if (dragMode === "edge-back") {
        detailPos = clamp(dx > 0 ? dx : -dx, 0, 640); detailVel = 0;
      }
    } else if (!pointer.down && pointer.wasDown) {
      const dx = pointer.x - dragStartX;
      const dy = pointer.y - dragStartY;
      if (dragMode === "drawer-open" && dy > 70) setCenterOpen(true);
      else if (dragMode === "drawer-close" && dy < -60) setCenterOpen(false);
      else if (dragMode === "pager") {
        if (dx < -80 && page() < pageCount() - 1) setPage(page() + 1);
        else if (dx > 80 && page() > 0) setPage(page() - 1);
      } else if (dragMode === "brightness") {
        requestBrightness(brightness(), true);
      } else if (dragMode === "volume") {
        if (Math.abs(dx) < 10 && pointer.x <= 80) requestToggleMute();
        else requestVolume(volume(), true);
      } else if (dragMode === "edge-back" && Math.abs(dx) > 120) {
        closeDetail();
      }
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) swipeGuardUntil = now + 220;
      dragMode = "";
    }

    if (dragMode !== "pager") [pagerPos, pagerVel] = springStep(pagerPos, pagerVel, -page() * 640, 380, 36, dt, 0.8, 2.0);
    setPagerX(Math.round(pagerPos));

    if (dragMode !== "drawer-open" && dragMode !== "drawer-close") {
      [drawerPos, drawerVel] = springStep(drawerPos, drawerVel, centerOpen() ? 1 : 0, 380, 36, dt, 0.008, 0.04);
    }
    setDrawerP(clamp(drawerPos, 0, 1));

    if (dragMode !== "edge-back") [detailPos, detailVel] = springStep(detailPos, detailVel, selection() !== null ? 0 : 640, 380, 36, dt, 0.8, 2.0);
    setDetailX(Math.round(detailPos));

    if (dragMode !== "detail-scroll") {
      const maxS = detailMaxScroll();
      if (scrollPos < 0) {
        [scrollPos, scrollVel] = springStep(scrollPos, Math.min(0, scrollVel), 0, 260, 36, dt, 0.8, 2.0);
        if (scrollPos >= 0) { scrollPos = 0; scrollVel = 0; }
      } else if (scrollPos > maxS) {
        [scrollPos, scrollVel] = springStep(scrollPos, Math.max(0, scrollVel), maxS, 260, 36, dt, 0.8, 2.0);
        if (scrollPos <= maxS) { scrollPos = maxS; scrollVel = 0; }
      } else if (Math.abs(scrollVel) > 0.2) {
        const next = scrollPos + scrollVel;
        if (next <= 0) { scrollPos = 0; scrollVel = 0; }
        else if (next >= maxS) { scrollPos = maxS; scrollVel = 0; }
        else { scrollPos = next; scrollVel *= 0.90; }
      } else scrollVel = 0;
    }
    setScrollY(Math.round(scrollPos));

    if (dragMode !== "wifi-scroll") {
      const maxS = wifiMaxScroll();
      if (wifiScrollPos < 0) {
        [wifiScrollPos, wifiScrollVel] = springStep(wifiScrollPos, Math.min(0, wifiScrollVel), 0, 260, 36, dt, 0.8, 2.0);
        if (wifiScrollPos >= 0) { wifiScrollPos = 0; wifiScrollVel = 0; }
      } else if (wifiScrollPos > maxS) {
        [wifiScrollPos, wifiScrollVel] = springStep(wifiScrollPos, Math.max(0, wifiScrollVel), maxS, 260, 36, dt, 0.8, 2.0);
        if (wifiScrollPos <= maxS) { wifiScrollPos = maxS; wifiScrollVel = 0; }
      } else if (Math.abs(wifiScrollVel) > 0.2) {
        const next = wifiScrollPos + wifiScrollVel;
        if (next <= 0) { wifiScrollPos = 0; wifiScrollVel = 0; }
        else if (next >= maxS) { wifiScrollPos = maxS; wifiScrollVel = 0; }
        else { wifiScrollPos = next; wifiScrollVel *= 0.90; }
      } else wifiScrollVel = 0;
    }
    setWifiScrollY(Math.round(wifiScrollPos));

    [facePos, faceVel] = springStep(facePos, faceVel, faceOpen() ? 1 : 0, 380, 36, dt, 0.008, 0.04);
    setFaceP(clamp(facePos, 0, 1));

    const prevBar = barPos;
    [barPos, barVel] = springStep(barPos, barVel, 1, 240, 26, dt, 0.006, 0.03);
    if (barPos !== prevBar) setBarScale(clamp(barPos, 0.02, 1.04));
  });

  const renderSlot = (idx: number) => {
    const c = cards()[idx] ?? null;
    return c ? (
      <AccountCard
        card={c}
        stale={syncState() === "stale"}
        barScale={barScale}
        nowMs={nowMs}
        onTap={() => openDetail({ kind: "card", cardId: c.id })}
        onRetry={requestSyncNow}
      />
    ) : (
      <EmptyCard />
    );
  };

  return (
    <View class="w-[640px] h-[400px] bg-[#111329] overflow-hidden flex-col">
      <TopBar
        title="额度池"
        syncState={syncState}
        syncTime={syncTime}
        syncing={syncing}
        pose={pose}
        workReturnSec={workReturnSec}
        onReturnWork={returnToWork}
        onTapAvatar={openFace}
        onOpenCenter={() => setCenterOpen(true)}
      />

      {/* 3x2 Widescreen Bento Grid: 5 accounts + stationary TodayCard bottom-right */}
      <View class="w-[640px] h-[352px] overflow-hidden relative">
        <View class="flex-row" style={{ width: 1280, height: 352, translateX: pagerX() }}>
          {/* Page 1 */}
          <View class="w-[640px] h-[352px] px-[10px] pb-[10px] flex-col gap-[8px]">
            <Show when={page() === 0 || pagerX() > -638}>
              <View class="flex-row gap-[8px]">
                {renderSlot(0)}
                {renderSlot(1)}
                {renderSlot(2)}
              </View>
              <View class="flex-row gap-[8px]">
                {renderSlot(3)}
                {renderSlot(4)}
                <View class="w-[201px] h-[167px]" />
              </View>
            </Show>
          </View>

          {/* Page 2 (overflow > 5 accounts) */}
          <View class="w-[640px] h-[352px] px-[10px] pb-[10px] flex-col gap-[8px]">
            <Show when={page() === 1 || pagerX() < -2}>
              <View class="flex-row gap-[8px]">
                {renderSlot(5)}
                {renderSlot(6)}
                {renderSlot(7)}
              </View>
              <View class="flex-row gap-[8px]">
                {renderSlot(8)}
                {renderSlot(9)}
                <View class="w-[201px] h-[167px]" />
              </View>
            </Show>
          </View>
        </View>

        <View class="absolute" style={{ insetR: 11, insetB: 10, zIndex: 5 }}>
          <TodayCard usage={quotas()?.todayUsage ?? null} onTap={() => openDetail({ kind: "today" })} />
        </View>
      </View>

      <Show when={showWork()}>
        <WorkView
          tasks={activeTasks}
          workReceivedMs={workReceivedMs}
          nowMs={nowMs}
          pulse={pulse}
          page={workPage}
          onTogglePage={() => setWorkPage((workPage() + 1) % Math.max(1, Math.ceil(activeTasks().length / 4)))}
          onOpenCenter={() => setCenterOpen(true)}
          onSelectTask={(id) => openDetail({ kind: "work", taskId: id })}
          onDismiss={dismissWorkToQuotas}
        />
      </Show>

      <Show when={selection() !== null || detailX() < 635}>
        <DetailView
          selection={selection}
          card={selectedCard}
          today={() => quotas()?.todayUsage ?? null}
          task={selectedTask}
          slideX={detailX}
          scrollY={scrollY}
          nowMs={nowMs}
          workReceivedMs={workReceivedMs}
          onBack={closeDetail}
        />
      </Show>

      <Show when={!wifiOpen()}>
        <ControlCenter
          openProgress={drawerP}
          wifiState={wifiState}
          wifiSsid={wifiSsid}
          wifiIp={wifiIp}
          bridgeHost={bridgeHost}
          syncTime={syncTime}
          syncing={syncing}
          brightness={brightness}
          volume={volume}
          onOpenWifi={() => { setWifiOpen(true); requestWifiScan(); }}
          onSyncNow={requestSyncNow}
          onClose={() => setCenterOpen(false)}
        />
      </Show>

      <Show when={wifiOpen()}>
        <WifiView
          aps={wifiAps}
          scanning={wifiScanning}
          currentSsid={wifiSsid}
          wifiState={wifiState}
          scrollY={wifiScrollY}
          canTap={() => Date.now() >= swipeGuardUntil}
          onModeChange={(inPwd) => setWifiInPassword(inPwd)}
          onScan={requestWifiScan}
          onConnect={requestWifiConnect}
          onClose={() => { setWifiInPassword(false); setWifiOpen(false); }}
        />
      </Show>

      <Show when={faceOpen() || faceP() > 0.02}>
        <TuantuanFaceOverlay pose={pose} progress={faceP} onPet={petFace} onClose={() => setFaceOpen(false)} />
      </Show>

      <Show when={!quotas() && !showWork() && !centerOpen() && !wifiOpen() && !faceOpen()}>
        <View
          class="absolute w-[640px] h-[352px] bg-[#111329] items-center justify-center"
          style={{ insetT: 48, insetL: 0, zIndex: 10 }}
        >
          <View
            class="w-[420px] px-[28px] py-[26px] rounded-[26px] bg-[#242840] flex-col items-center gap-[12px]"
            style={{ borderColor: "#48517c", borderWidth: 2 }}
          >
            <View class="w-[54px] h-[36px] overflow-hidden relative">
              <Image src={ICONS.mascot} class="absolute w-[92px] h-[46px]" style={{ insetL: 0, insetT: 0 }} />
            </View>
            <Text class="text-[22px] font-bold text-[#f9f9ff]">
              {wifiState() === "unconfigured" ? "请先设置 Wi-Fi" : syncState() === "auth" ? "令牌校验失败" : "正在连接电脑…"}
            </Text>
            <Text class="text-[16px] text-[#c0c4de]">
              {wifiState() === "unconfigured" ? "连接网络后自动同步额度" : `${bridgeHost()}:8747`}
            </Text>
            <View
              class="w-[280px] h-[48px] rounded-[24px] bg-[#94cbff] items-center justify-center active:opacity-80 mt-[4px]"
              focusable
              onPress={() => {
                setCenterOpen(true);
                if (wifiState() === "unconfigured") { setWifiOpen(true); requestWifiScan(); }
              }}
            >
              <Text class="text-[18px] font-bold text-[#162c48]">
                {wifiState() === "unconfigured" ? "去连接 Wi-Fi" : "打开控制中心"}
              </Text>
            </View>
          </View>
        </View>
      </Show>
    </View>
  );
}

mount(() => <TuantuanD1001App />);
