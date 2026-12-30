import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { mount } from "@pocketjs/framework/solid";
import { Image, Text, View } from "@pocketjs/framework/solid/components";
import { onFrame } from "@pocketjs/framework/solid/lifecycle";
import {
  alignStatus,
  bodyState,
  bridgeHost,
  brightness,
  headTouchKind,
  headTouchRev,
  hostAttached,
  lightMode,
  lightsReady,
  pointer,
  pollDeviceBridge,
  quotas,
  requestBodyPose,
  requestBrightness,
  requestCancelLight,
  requestPlayChime,
  requestPreviewLight,
  requestSaveLight,
  requestServoBeginAlign,
  requestServoCancelAlign,
  requestServoSaveAlign,
  requestSyncNow,
  requestToggleMute,
  requestTouchLight,
  requestVolume,
  requestWifiConnect,
  requestWifiScan,
  syncing,
  syncState,
  volume,
  wifiAps,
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
import { LightPickerView } from "./src/views/LightPickerView.tsx";
import { ServoCalView } from "./src/views/ServoCalView.tsx";
import { TopBar } from "./src/views/TopBar.tsx";
import { TuantuanFaceOverlay } from "./src/views/TuantuanAvatar.tsx";
import { WifiView } from "./src/views/WifiView.tsx";
import { WorkView } from "./src/views/WorkView.tsx";

function TuantuanApp() {
  const [page, setPage] = createSignal(0);
  const [workPage, setWorkPage] = createSignal(0);
  const [workDismissed, setWorkDismissed] = createSignal(false);
  const [workReturnSec, setWorkReturnSec] = createSignal(0);
  const [workReceivedMs, setWorkReceivedMs] = createSignal(Date.now());
  const [selection, setSelection] = createSignal<DetailSelection>(null);
  const [openEst, setOpenEst] = createSignal<Record<string, boolean>>({});
  const [centerOpen, setCenterOpen] = createSignal(false);
  const [wifiOpen, setWifiOpen] = createSignal(false);
  const [lightPickerOpen, setLightPickerOpen] = createSignal(false);
  const [servoCalOpen, setServoCalOpen] = createSignal(false);
  const [wifiInPassword, setWifiInPassword] = createSignal(false);
  const [faceOpen, setFaceOpen] = createSignal(false);
  const [nowMs, setNowMs] = createSignal(Date.now());

  // 60 fps spring-driven motion signals
  const [pagerX, setPagerX] = createSignal(0);
  const [drawerP, setDrawerP] = createSignal(0);
  const [detailX, setDetailX] = createSignal(480);
  const [scrollY, setScrollY] = createSignal(0);
  const [wifiScrollY, setWifiScrollY] = createSignal(0);
  const [faceP, setFaceP] = createSignal(0);
  const [barScale, setBarScale] = createSignal(0.05);
  const [pulse, setPulse] = createSignal(0);
  const [pose, setPose] = createSignal<FacePose>({
    gazeX: 0,
    gazeY: 0,
    opening: 1,
    yaw: 0,
    pitch: 0,
    mood: "idle",
  });

  const motion = new TuantuanMotion();
  let startMs = Date.now();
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
  let lastTouchSeenRev = 0;
  let lastPoseSentMs = 0;
  let lastSentYawTenths = 9999;
  let lastSentPitchTenths = 9999;
  let seededWorkStates = false;
  let prevTaskStates: Record<string, string> = {};
  const missingPolls: Record<string, number> = {};
  let wasBlinking = false;
  let lastInteractionMs = Date.now();

  // Spring physics states
  let pagerPos = 0;
  let pagerVel = 0;
  let drawerPos = 0;
  let drawerVel = 0;
  let detailPos = 480;
  let detailVel = 0;
  let scrollPos = 0;
  let scrollVel = 0;
  let wifiScrollPos = 0;
  let wifiScrollVel = 0;
  let facePos = 0;
  let faceVel = 0;
  let barPos = 0.05;
  let barVel = 0;

  // Touch drag tracking
  let dragMode: "" | "pager" | "drawer-open" | "drawer-close" | "brightness" | "volume" | "detail-scroll" | "edge-back" | "wifi-scroll" = "";
  let dragStartX = 0;
  let dragStartY = 0;
  let dragLastY = 0;
  let dragBaseVal = 0;
  let swipeGuardUntil = 0;

  const cards = createMemo(() => quotas()?.cards ?? []);
  const pageCount = createMemo(() => (cards().length > 3 ? 2 : 1));
  const syncTime = createMemo(() => formatBjTime(quotas()?.syncedAt));
  const activeTasks = createMemo<WorkTask[]>(() => work()?.tasks ?? []);
  const showWork = createMemo(
    () =>
      activeTasks().length > 0 &&
      !workDismissed() &&
      !centerOpen() &&
      !wifiOpen() &&
      !lightPickerOpen() &&
      !servoCalOpen() &&
      !faceOpen() &&
      selection() === null,
  );

  const selectedCard = createMemo<QuotaCard | null>(() => {
    const sel = selection();
    if (!sel || sel.kind !== "card") return null;
    return cards().find((c) => c.id === sel.cardId) ?? null;
  });

  const selectedTask = createMemo<WorkTask | null>(() => {
    const sel = selection();
    if (!sel || sel.kind !== "work") return null;
    return activeTasks().find((t) => t.id === sel.taskId) ?? null;
  });

  // Trigger entrance bar fill spring and align wall clock from server time.
  createEffect(() => {
    const q = quotas();
    if (q) {
      barPos = 0.25;
      barVel = 0;
      const srv = q.servedAt ?? q.syncedAt;
      if (srv) applyClockOffset(Date.parse(srv));
    }
  });

  const wifiMaxScroll = () => Math.max(0, Math.max(0, wifiAps().length * 82 - 8) - 398);

  // Reset Wi-Fi scroll when AP list changes or view re-opens.
  createEffect(() => {
    const _aps = wifiAps();
    const _open = wifiOpen();
    void _aps;
    void _open;
    wifiScrollPos = 0;
    wifiScrollVel = 0;
    setWifiScrollY(0);
  });

  const detailMaxScroll = () =>
    computeDetailMaxScroll(
      selection(),
      selectedCard(),
      quotas()?.todayUsage ?? null,
      selectedTask(),
      openEst(),
    );

  const touchActivity = () => {
    lastInteractionMs = Date.now();
  };

  const dismissWorkToQuotas = () => {
    setWorkDismissed(true);
    lastInteractionMs = Date.now();
    setWorkReturnSec(20);
  };

  const returnToWork = () => {
    closeDetail();
    setWorkDismissed(false);
    setWorkReturnSec(0);
    lastInteractionMs = Date.now();
  };

  const toggleEst = (key: string) => {
    touchActivity();
    setOpenEst((prev) => ({ ...prev, [key]: !prev[key] }));
    const maxS = detailMaxScroll();
    if (scrollPos > maxS) {
      scrollPos = maxS;
      scrollVel = 0;
      setScrollY(scrollPos);
    }
  };

  // Track arrival time and fire transition alert chimes (silent on initial seed).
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
        if (t.state === "failed" && prev !== "failed") {
          chime = "failed";
          break;
        }
        if (t.state === "waiting" && prev !== "waiting") {
          chime = "waiting";
        }
      }
      if (!chime) {
        for (const t of tasks) {
          const prev = prevTaskStates[t.id];
          if (t.state === "done" && (prev === "running" || prev === "waiting")) {
            chime = "finished";
            break;
          }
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

  // React to StackChan capacitive head touch sensor events.
  createEffect(() => {
    const rev = headTouchRev();
    if (rev <= 0 || rev === lastTouchSeenRev) return;
    lastTouchSeenRev = rev;
    const kind = headTouchKind();
    const t = Date.now() - startMs;
    if (kind === "swipe-forward") {
      motion.pet(t, "nod");
    } else if (kind === "swipe-backward") {
      motion.pet(t, "bounce");
    } else {
      motion.pet(t);
    }
    touchActivity();
    if (!servoCalOpen() && !lightPickerOpen()) {
      setFaceOpen(true);
      faceCloseAt = t + 4200;
    }
  });

  // Re-surface work view whenever new tasks appear; clear countdown when none remain.
  createEffect(() => {
    const count = activeTasks().length;
    if (count > 0 && lastWorkCount === 0) {
      setWorkDismissed(false);
      setWorkReturnSec(0);
    } else if (count === 0) {
      setWorkDismissed(false);
      setWorkReturnSec(0);
    }
    lastWorkCount = count;
  });

  const openFace = () => {
    touchActivity();
    const t = Date.now() - startMs;
    motion.pet(t);
    setFaceOpen(true);
    faceCloseAt = t + 4200;
  };

  const petFace = () => {
    touchActivity();
    const t = Date.now() - startMs;
    motion.pet(t);
    faceCloseAt = t + 4200;
  };

  const closeDetail = () => {
    touchActivity();
    setSelection(null);
    setOpenEst({});
    scrollPos = 0;
    scrollVel = 0;
    setScrollY(0);
  };

  const openDetail = (sel: DetailSelection) => {
    if (Date.now() < swipeGuardUntil) return;
    touchActivity();
    setOpenEst({});
    scrollPos = 0;
    scrollVel = 0;
    setScrollY(0);
    setSelection(sel);
  };

  onFrame(() => {
    pollDeviceBridge();
    const now = Date.now();
    const tMs = now - startMs;
    const clockInterval =
      showWork() || (workDismissed() && activeTasks().length > 0) || selection()?.kind === "work"
        ? 1000
        : 10000;
    if (now - lastClockTick >= clockInterval) {
      lastClockTick = now;
      setNowMs(wallNowMs());
    }

    // Auto-return to WorkView after 20s of inactivity when user went back to quotas.
    if (activeTasks().length > 0 && workDismissed()) {
      if (wifiOpen() || centerOpen() || lightPickerOpen() || servoCalOpen() || faceOpen()) {
        lastInteractionMs = now;
      } else {
        const remain = Math.max(0, Math.ceil((20000 - (now - lastInteractionMs)) / 1000));
        if (remain !== workReturnSec()) {
          setWorkReturnSec(remain);
        }
        if (remain <= 0) {
          returnToWork();
        }
      }
    } else if (workReturnSec() !== 0) {
      setWorkReturnSec(0);
    }

    // Gentle pulse only while work dashboard is visible.
    if (showWork()) {
      setPulse(0.5 + 0.5 * Math.sin(tMs * 0.005));
    }

    // Update full pose every frame when face overlay is open; when idle on home,
    // only notify reactive UI on blink edge transitions to eliminate wasted redraws.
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

    // Stream physical head pose to StackChan servos at ~12.5 Hz when ready.
    if (hostAttached() && bodyState() === "ready" && now - lastPoseSentMs >= 80) {
      const yT = Math.round(nextPose.yaw * 10);
      const pT = Math.round(nextPose.pitch * 10);
      if (yT !== lastSentYawTenths || pT !== lastSentPitchTenths) {
        lastSentYawTenths = yT;
        lastSentPitchTenths = pT;
        lastPoseSentMs = now;
        requestBodyPose(nextPose.yaw, nextPose.pitch);
      }
    }

    // Handle live touch gestures from hardware pointer bridge.
    if (pointer.down && !pointer.wasDown) {
      lastInteractionMs = now;
      dragStartX = pointer.x;
      dragStartY = pointer.y;
      dragLastY = pointer.y;
      dragMode = "";

      if (faceOpen() || lightPickerOpen() || servoCalOpen()) {
        // Handled by tap callbacks inside overlays.
      } else if (wifiOpen()) {
        if (!wifiInPassword() && pointer.y >= 70 && wifiMaxScroll() > 0) {
          dragMode = "wifi-scroll";
          dragBaseVal = wifiScrollPos;
          wifiScrollVel = 0;
        }
      } else if (centerOpen()) {
        if (pointer.y >= 314 && pointer.y <= 380) {
          dragMode = "brightness";
          const pct = clamp(((pointer.x - 16) / 448) * 100, 0, 100);
          requestBrightness(pct);
        } else if (pointer.y >= 384 && pointer.y <= 446) {
          dragMode = "volume";
          const pct = Math.round(clamp(((pointer.x - 16) / 448) * 100, 0, 100));
          requestVolume(pct, false);
        } else if (pointer.y >= 446) {
          dragMode = "drawer-close";
          dragBaseVal = drawerPos;
        }
      } else if (selection() !== null) {
        if (pointer.x <= 26 || pointer.x >= 454) {
          dragMode = "edge-back";
          dragBaseVal = detailPos;
        } else if (pointer.y >= 69 && detailMaxScroll() > 0) {
          dragMode = "detail-scroll";
          dragBaseVal = scrollPos;
          scrollVel = 0;
        }
      } else if (pointer.y <= 44) {
        dragMode = "drawer-open";
        dragBaseVal = drawerPos;
      } else if (!showWork() && pageCount() > 1) {
        dragMode = "pager";
        dragBaseVal = pagerPos;
      }
    } else if (pointer.down && dragMode) {
      lastInteractionMs = now;
      const dx = pointer.x - dragStartX;
      const dy = pointer.y - dragStartY;
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) swipeGuardUntil = now + 220;

      if (dragMode === "brightness") {
        const pct = clamp(((pointer.x - 16) / 448) * 100, 0, 100);
        requestBrightness(pct);
      } else if (dragMode === "volume") {
        const pct = Math.round(clamp(((pointer.x - 16) / 448) * 100, 0, 100));
        requestVolume(pct, false);
      } else if (dragMode === "drawer-open") {
        drawerPos = clamp(dy / 420, 0, 1);
        drawerVel = 0;
      } else if (dragMode === "drawer-close") {
        drawerPos = clamp(1 + dy / 420, 0, 1);
        drawerVel = 0;
      } else if (dragMode === "pager") {
        const minX = -(pageCount() - 1) * 480;
        let next = dragBaseVal + dx;
        if (next > 0) next *= 0.35;
        if (next < minX) next = minX + (next - minX) * 0.35;
        pagerPos = next;
        pagerVel = 0;
      } else if (dragMode === "detail-scroll") {
        const step = dragLastY - pointer.y;
        dragLastY = pointer.y;
        const maxS = detailMaxScroll();
        scrollPos = clamp(scrollPos + step, -32, maxS + 32);
        scrollVel = step * 0.85;
      } else if (dragMode === "wifi-scroll") {
        const step = dragLastY - pointer.y;
        dragLastY = pointer.y;
        const maxS = wifiMaxScroll();
        wifiScrollPos = clamp(wifiScrollPos + step, -32, maxS + 32);
        wifiScrollVel = step * 0.85;
      } else if (dragMode === "edge-back") {
        detailPos = clamp(dx > 0 ? dx : -dx, 0, 480);
        detailVel = 0;
      }
    } else if (!pointer.down && pointer.wasDown) {
      const dx = pointer.x - dragStartX;
      const dy = pointer.y - dragStartY;
      if (dragMode === "drawer-open") {
        if (dy > 90) setCenterOpen(true);
      } else if (dragMode === "drawer-close") {
        if (dy < -70) setCenterOpen(false);
      } else if (dragMode === "pager") {
        if (dx < -65 && page() < pageCount() - 1) setPage(page() + 1);
        else if (dx > 65 && page() > 0) setPage(page() - 1);
      } else if (dragMode === "volume") {
        if (Math.abs(dx) < 10 && pointer.x <= 72) {
          requestToggleMute();
        } else {
          requestVolume(volume(), true);
        }
      } else if (dragMode === "edge-back") {
        if (Math.abs(dx) > 95) closeDetail();
      }
      if (Math.abs(dx) > 12 || Math.abs(dy) > 12) swipeGuardUntil = now + 220;
      dragMode = "";
    }

    // Advance springs smoothly at 60 Hz
    if (dragMode !== "pager") {
      [pagerPos, pagerVel] = springStep(pagerPos, pagerVel, -page() * 480, 260, 28);
    }
    setPagerX(pagerPos);

    if (dragMode !== "drawer-open" && dragMode !== "drawer-close") {
      [drawerPos, drawerVel] = springStep(drawerPos, drawerVel, centerOpen() ? 1 : 0, 260, 26);
    }
    setDrawerP(clamp(drawerPos, 0, 1));

    if (dragMode !== "edge-back") {
      [detailPos, detailVel] = springStep(detailPos, detailVel, selection() !== null ? 0 : 480, 280, 30);
    }
    setDetailX(detailPos);

    if (dragMode !== "detail-scroll") {
      const maxS = detailMaxScroll();
      if (scrollPos < 0) {
        [scrollPos, scrollVel] = springStep(scrollPos, Math.min(0, scrollVel), 0, 260, 36);
        if (scrollPos >= 0) {
          scrollPos = 0;
          scrollVel = 0;
        }
      } else if (scrollPos > maxS) {
        [scrollPos, scrollVel] = springStep(scrollPos, Math.max(0, scrollVel), maxS, 260, 36);
        if (scrollPos <= maxS) {
          scrollPos = maxS;
          scrollVel = 0;
        }
      } else if (Math.abs(scrollVel) > 0.2) {
        const next = scrollPos + scrollVel;
        if (next <= 0) {
          scrollPos = 0;
          scrollVel = 0;
        } else if (next >= maxS) {
          scrollPos = maxS;
          scrollVel = 0;
        } else {
          scrollPos = next;
          scrollVel *= 0.90;
        }
      } else {
        scrollVel = 0;
      }
    }
    setScrollY(scrollPos);

    if (dragMode !== "wifi-scroll") {
      const maxS = wifiMaxScroll();
      if (wifiScrollPos < 0) {
        [wifiScrollPos, wifiScrollVel] = springStep(wifiScrollPos, Math.min(0, wifiScrollVel), 0, 260, 36);
        if (wifiScrollPos >= 0) {
          wifiScrollPos = 0;
          wifiScrollVel = 0;
        }
      } else if (wifiScrollPos > maxS) {
        [wifiScrollPos, wifiScrollVel] = springStep(wifiScrollPos, Math.max(0, wifiScrollVel), maxS, 260, 36);
        if (wifiScrollPos <= maxS) {
          wifiScrollPos = maxS;
          wifiScrollVel = 0;
        }
      } else if (Math.abs(wifiScrollVel) > 0.2) {
        const next = wifiScrollPos + wifiScrollVel;
        if (next <= 0) {
          wifiScrollPos = 0;
          wifiScrollVel = 0;
        } else if (next >= maxS) {
          wifiScrollPos = maxS;
          wifiScrollVel = 0;
        } else {
          wifiScrollPos = next;
          wifiScrollVel *= 0.90;
        }
      } else {
        wifiScrollVel = 0;
      }
    }
    setWifiScrollY(wifiScrollPos);

    [facePos, faceVel] = springStep(facePos, faceVel, faceOpen() ? 1 : 0, 260, 26);
    setFaceP(clamp(facePos, 0, 1));

    const prevBar = barPos;
    [barPos, barVel] = springStep(barPos, barVel, 1, 180, 22);
    if (barPos !== prevBar) {
      setBarScale(clamp(barPos, 0.02, 1.04));
    }
  });

  const c0 = () => cards()[0] ?? null;
  const c1 = () => cards()[1] ?? null;
  const c2 = () => cards()[2] ?? null;
  const c3 = () => cards()[3] ?? null;
  const c4 = () => cards()[4] ?? null;
  const c5 = () => cards()[5] ?? null;

  const renderSlot = (card: QuotaCard | null) =>
    card ? (
      <AccountCard
        card={card}
        stale={syncState() === "stale"}
        barScale={barScale}
        nowMs={nowMs}
        onTap={() => openDetail({ kind: "card", cardId: card.id })}
        onRetry={requestSyncNow}
      />
    ) : (
      <EmptyCard />
    );

  return (
    <View class="w-[480px] h-[480px] bg-[#111329] overflow-hidden flex-col">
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

      {/* Main 2-column grid area: top row & bottom-left glide between pages; bottom-right TodayCard stays fixed. */}
      <View class="w-[480px] h-[414px] overflow-hidden">
        <View
          class="flex-row"
          style={{ width: 960, height: 414, translateX: pagerX() }}
        >
          {/* Page 1 */}
          <View class="w-[480px] h-[414px] px-[10px] pb-[10px] flex-col gap-[10px]">
            <Show when={page() === 0 || pagerX() > -478}>
              <View class="flex-row gap-[10px]">
                {renderSlot(c0())}
                {renderSlot(c1())}
              </View>
              <View class="flex-row gap-[10px]">
                {renderSlot(c2())}
                <View class="w-[225px] h-[197px]" />
              </View>
            </Show>
          </View>

          {/* Page 2 */}
          <View class="w-[480px] h-[414px] px-[10px] pb-[10px] flex-col gap-[10px]">
            <Show when={page() === 1 || pagerX() < -2}>
              <View class="flex-row gap-[10px]">
                {renderSlot(c3())}
                {renderSlot(c4())}
              </View>
              <View class="flex-row gap-[10px]">
                {renderSlot(c5())}
                <View class="w-[225px] h-[197px]" />
              </View>
            </Show>
          </View>
        </View>

        {/* Stationary mint Today Token card anchored bottom-right across both pages. */}
        <View
          class="absolute"
          style={{ insetR: 10, insetB: 10, zIndex: 5 }}
        >
          <TodayCard
            usage={quotas()?.todayUsage ?? null}
            onTap={() => openDetail({ kind: "today" })}
          />
        </View>
      </View>

      {/* Auto-surfacing Work Dashboard */}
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

      {/* Slide-in Detail View */}
      <Show when={selection() !== null || detailX() < 475}>
        <DetailView
          selection={selection}
          card={selectedCard}
          today={() => quotas()?.todayUsage ?? null}
          task={selectedTask}
          openEst={openEst}
          onToggleEst={toggleEst}
          slideX={detailX}
          scrollY={scrollY}
          nowMs={nowMs}
          workReceivedMs={workReceivedMs}
          onBack={closeDetail}
        />
      </Show>

      {/* Pull-down Control Center */}
      <Show when={centerOpen() || drawerP() > 0.01}>
        <ControlCenter
          openProgress={drawerP}
          wifiState={wifiState}
          wifiSsid={wifiSsid}
          syncTime={syncTime}
          syncing={syncing}
          brightness={brightness}
          volume={volume}
          lightMode={lightMode}
          bodyState={bodyState}
          onOpenWifi={() => {
            setWifiOpen(true);
            requestWifiScan();
          }}
          onSyncNow={requestSyncNow}
          onOpenServo={() => setServoCalOpen(true)}
          onOpenLights={() => setLightPickerOpen(true)}
          onClose={() => setCenterOpen(false)}
        />
      </Show>

      {/* Body Light Picker Overlay */}
      <Show when={lightPickerOpen()}>
        <LightPickerView
          open={lightPickerOpen}
          savedMode={lightMode}
          lightsReady={lightsReady}
          onPreview={requestPreviewLight}
          onTouchRipple={requestTouchLight}
          onApply={(m) => {
            requestSaveLight(m);
            setLightPickerOpen(false);
          }}
          onCancel={() => {
            requestCancelLight();
            setLightPickerOpen(false);
          }}
        />
      </Show>

      {/* Servo Calibration Overlay */}
      <Show when={servoCalOpen()}>
        <ServoCalView
          bodyState={bodyState}
          alignStatus={alignStatus}
          onBegin={requestServoBeginAlign}
          onSave={requestServoSaveAlign}
          onCancel={requestServoCancelAlign}
          onClose={() => {
            if (bodyState() === "aligning") requestServoCancelAlign();
            setServoCalOpen(false);
          }}
        />
      </Show>

      {/* Touch Wi-Fi Setup Overlay */}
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
          onClose={() => {
            setWifiInPassword(false);
            setWifiOpen(false);
          }}
        />
      </Show>

      {/* Full-screen Tuantuan Face Interaction Overlay */}
      <Show when={faceOpen() || faceP() > 0.02}>
        <TuantuanFaceOverlay
          pose={pose}
          progress={faceP}
          onPet={petFace}
          onClose={() => setFaceOpen(false)}
        />
      </Show>

      {/* Initial setup / offline state covering body below TopBar */}
      <Show when={!quotas() && !showWork() && !centerOpen() && !wifiOpen() && !lightPickerOpen() && !servoCalOpen() && !faceOpen()}>
        <View
          class="absolute w-[480px] h-[414px] bg-[#111329] flex-col items-center justify-center"
          style={{ insetT: 66, insetL: 0, zIndex: 10 }}
        >
          <View
            class="w-[420px] px-[28px] py-[28px] rounded-[28px] bg-[#242840] flex-col items-center gap-[14px]"
            style={{ borderColor: "#48517c", borderWidth: 2 }}
          >
            <View class="w-[75px] h-[50px] overflow-hidden relative">
              <Image src={ICONS.mascot} class="absolute w-[128px] h-[64px]" style={{ insetL: 0, insetT: 0 }} />
            </View>
            <Text class="text-2xl font-bold text-[#f9f9ff]">
              {wifiState() === "unconfigured"
                ? "请先设置 Wi-Fi"
                : syncState() === "auth"
                  ? "令牌校验失败"
                  : "正在连接电脑…"}
            </Text>
            <Text class="text-lg text-[#c0c4de]">
              {wifiState() === "unconfigured"
                ? "连接网络后自动同步额度"
                : `${bridgeHost()}:8747`}
            </Text>
            <View
              class="w-[320px] h-[58px] rounded-[29px] bg-[#94cbff] items-center justify-center active:opacity-80 mt-[4px]"
              focusable
              onPress={() => {
                setCenterOpen(true);
                if (wifiState() === "unconfigured") {
                  setWifiOpen(true);
                  requestWifiScan();
                }
              }}
            >
              <Text class="text-xl font-bold text-[#162c48]">
                {wifiState() === "unconfigured" ? "去连接 Wi-Fi" : "打开控制中心"}
              </Text>
            </View>
          </View>
        </View>
      </Show>
    </View>
  );
}

mount(() => <TuantuanApp />);
