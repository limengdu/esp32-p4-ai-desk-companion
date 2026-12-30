"use strict";

const byId = (id) => document.getElementById(id);
const screen = byId("screen");
const content = byId("lcd-content");
const currencyNumber = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const rateNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const numeric = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const shortNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
const timeOnly = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const dateTime = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const names = { codex: "Codex", cursor: "Cursor", claude: "Claude", deepseek: "DeepSeek", kiro: "Kiro" };
let labels = {};
let live = { status: "loading", syncedAt: null, cards: [] };
let demo;
let mode = "live";
let selected = null;
let request = null;
let nextRefresh = 0;
const model = document.querySelector(".model");
const head = model.querySelector(".head");
let settlingHead;
const gestures = ["peek-left", "peek-right", "nod", "tilt", "sleepy", "bounce"];
let remainingGestures = [];
let lastGesture = null;
let gestureTimer;
let idleTimer;
let blinkTimer;
let feedbackTimer = null;
const pageSize = 3;
const usageId = "daily-token-summary";
let poolPage = 0;
let paintKey = "";
let paintedDay = "";
const panel = byId("panel");
let ui;
let drawer = "";
let level = 70;
let lightMode = 0;
let lightShow;
let lightGroup = 0;
let work = null;
let syncing = false;
let notice = "";
let noticeTimer;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function node(tag, className, value) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (value !== undefined && value !== null) el.textContent = value;
  return el;
}

function formatTime(value, formatter) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? formatter.format(date) : "—";
}

function current() {
  const snapshot = mode === "demo" ? demo : live;
  if (snapshot.cards.length <= pageSize) return snapshot;
  const index = snapshot.cards.findIndex((card) => /^deepseek\b/i.test(card.provider || card.name));
  if (index < 0 || index === pageSize) return snapshot;
  const cards = [...snapshot.cards];
  const [deepseek] = cards.splice(index, 1);
  cards.splice(pageSize, 0, deepseek);
  return { ...snapshot, cards };
}

function todaysUsage(usage) {
  if (!usage || usage.day !== localDate.format(new Date())) return null;
  if (usage.scope && usage.scope !== "total") return null;
  return Number.isFinite(usage.tokens) && usage.tokens >= 0 ? usage : null;
}

function hasCount(value) {
  return Number.isFinite(value) && value >= 0;
}

function usageCost(usage) {
  if (!hasCount(usage.cost)) return "";
  const unit = usage.costCurrency || "";
  const symbols = { USD: "$", CNY: "¥", EUR: "€", GBP: "£", JPY: "¥" };
  const tiny = usage.cost > 0 && usage.cost < 0.01;
  const amount = currencyNumber.format(tiny ? 0.01 : usage.cost);
  const text = symbols[unit] ? symbols[unit] + amount : [amount, unit].filter(Boolean).join(" ");
  return tiny ? "<" + text : text;
}

function showUsageDetail(usage) {
  const detail = node("article", "lcd-detail usage-detail");
  if (!usage) {
    detail.append(node("p", "detail-sub", labels.noTotalUsage));
    return detail;
  }
  meta(detail, labels.statDay, usage.day);
  for (const key of ["tokens", "input", "output", "cacheRead", "cacheWrite", "requests", "errors", "unpriced"]) {
    if (hasCount(usage[key])) meta(detail, labels[key], numeric.format(usage[key]), key === "tokens");
  }
  if (hasCount(usage.cacheHitRate) && usage.cacheHitRate <= 100) meta(detail, labels.cacheHitRate, rateNumber.format(usage.cacheHitRate) + "%");
  if (hasCount(usage.cost)) meta(detail, labels.estimatedCost, usageCost(usage), true);
  return detail;
}

function displayName(raw) {
  if (!raw) return "";
  const officialName = /^(?:antigravity(?:\s*\(\s*local\s+agy[\s-]+cli\s*\)|\s+cli)|agy-cli)(?=$|\s*#\d+|\s+[·|:(—–-])/i;
  return Object.hasOwn(names, raw) ? names[raw] : raw.replace(officialName, "Antigravity");
}

function cardName(card) {
  return displayName(card.name || card.provider) || labels.noData;
}

function money(balance) {
  if (balance.display) return balance.display;
  const unit = balance.unit || "";
  const symbols = { USD: "$", CNY: "¥", RMB: "¥", EUR: "€", GBP: "£", JPY: "¥", "$": "$", "¥": "¥", "￥": "¥", "€": "€", "£": "£", "₩": "₩", "₹": "₹" };
  const value = Number.isInteger(balance.amount) ? numeric.format(balance.amount) : currencyNumber.format(balance.amount);
  return symbols[unit.toUpperCase()] ? symbols[unit.toUpperCase()] + currencyNumber.format(balance.amount) : [value, unit].filter(Boolean).join(" ");
}

function balanceLabel(balance) {
  return balance.name && balance.name !== "Balance" ? balance.name : labels.balance;
}

function percentText(value) {
  if (value > 0 && value < 1) return "<1%";
  return percentNumber.format(value) + "%";
}

function lowQuota(value) {
  return Number.isFinite(value) && Math.round(value) <= 30;
}

function remaining(window) {
  if (Number.isFinite(window.remaining)) return window.remaining;
  return Number.isFinite(window.used) ? Math.max(0, Number((100 - window.used).toPrecision(15))) : null;
}

function makeDemo() {
  const now = Date.now();
  const day = localDate.format(new Date(now));
  const after = (hours) => new Date(now + hours * 3600000).toISOString();
  const win = (name, value, hours) => ({ name, remaining: value, used: 100 - value, resetsAt: after(hours) });
  const specs = [
    ["Codex", [win(labels.sampleWeek, 94, 144.8)], []],
    ["Antigravity", [win("Gemini · 7 days", 63, 94), win("Gemini · 5 hours", 86, 4), win("Claude & GPT · 7 days", 30, 65), win("Claude & GPT · 5 hours", 45, 2)], []],
    ["Cursor", [win("API", 73, 526), win(labels.sampleMonth, 95, 526)], []],
    ["DeepSeek", [], [{ name: labels.sampleBalance, amount: 4.29, unit: "USD" }]],
    ["Kiro", [], [{ name: labels.sampleBalance, amount: 180, unit: labels.sampleCredits }]],
    ["CCMax", [], [{ name: labels.sampleBalance, amount: 12.5, unit: "USD" }]]
  ];
  return {
    status: "demo", syncedAt: null, todayUsage: {
      day, scope: "total", tokens: 12300000, input: 8700000, output: 900000,
      cacheRead: 2600000, cacheWrite: 100000, requests: 184, errors: 1, cost: 8.26, costCurrency: "USD"
    },
    cards: specs.map(([name, windows, balances], index) => ({
      id: "sample-" + index, name, provider: name, plan: "", windows, balances, readAt: new Date(now).toISOString()
    }))
  };
}

function say(message) {
  byId("feedback").textContent = message;
  window.clearTimeout(feedbackTimer);
  feedbackTimer = window.setTimeout(() => { byId("feedback").textContent = ""; }, 3200);
}

function setSelection(id, focus = false) {
  const old = selected;
  selected = id;
  rest();
  const index = current().cards.findIndex((card) => card.id === (id || old));
  if (index >= 0) poolPage = Math.floor(index / pageSize);
  paintKey = "";
  paint();
  content.scrollTop = 0;
  if (focus && selected) byId("screen-back").focus({ preventScroll: true });
  if (focus && !selected) {
    const target = Array.from(content.querySelectorAll("button[data-id]")).find((card) => card.dataset.id === old);
    target?.focus({ preventScroll: true });
  }
}

function turnPage(direction) {
  if (work?.visible) {
    work.turn(direction);
    return;
  }
  const pages = Math.ceil(current().cards.length / pageSize);
  if (pages <= 1) return;
  rest();
  poolPage = (poolPage + direction + pages) % pages;

  paint();
  content.scrollTop = 0;
}

function windowLabel(part) {
  const name = part.name || labels.window;
  const split = name.indexOf("·");
  const group = split < 0 ? "" : name.slice(0, split).trim();
  const period = split < 0 ? name : name.slice(split + 1).trim();
  const units = /^(\d+)\s+(days?|hours?)$/i.exec(period);
  return { part, group, name, period: units ? units[1] + (units[2].toLowerCase().startsWith("day") ? labels.dayShort : labels.hourShort) : period };
}

function meta(box, name, value, highlight = false) {
  if (!value) return;
  const item = node("div", highlight ? "meta-row highlight" : "meta-row");
  item.append(node("span", "", name), node("span", "", value));
  box.append(item);
}

function explainWindow(part, index) {
  if (!part.holds && !part.holdsWhy) return null;
  const details = node("details", "extra");
  details.dataset.part = String(index);
  details.append(node("summary", "", labels.estimate));
  const estimate = part.holds;
  if (estimate) {
    if (Number.isFinite(estimate.tokens)) meta(details, labels.tokens, numeric.format(estimate.tokens));
    if (Number.isFinite(estimate.cost)) meta(details, labels.cost, "$" + numeric.format(estimate.cost));
    if (estimate.priced) details.append(node("div", "metric-note", labels.priced));
    if (Number.isFinite(estimate.used)) meta(details, labels.usedForEstimate, percentText(estimate.used));
    if (estimate.since) meta(details, labels.since, formatTime(estimate.since, dateTime));
    if (estimate.prevAt) meta(details, labels.prevAt, formatTime(estimate.prevAt, dateTime));
    const routed = estimate.routed || {};
    for (const key of ["calls", "tokens", "cacheRead", "cacheWrite", "cost"]) {
      if (!Number.isFinite(routed[key])) continue;
      meta(details, labels.routed + " " + labels[key], (key === "cost" ? "$" : "") + numeric.format(routed[key]));
    }
  } else {
    details.append(node("p", "detail-sub", labels["why_" + part.holdsWhy]));
  }
  return details;
}

function detailCaption(card) {
  const service = displayName(card.provider);
  return [displayName(card.plan), service.toLowerCase() !== cardName(card).toLowerCase() ? service : "", card.readError ? labels.old : ""].filter(Boolean).join(" / ");
}

function showDetail(card, snapshot, subtitle) {
  const result = node("article", "lcd-detail");
  if (card.windows.length === 1) result.classList.add("single-window");
  if (!card.windows.length && card.balances.length <= 1 && !card.resets) result.classList.add("balance-detail");
  if (subtitle) result.append(node("p", "detail-sub", subtitle));
  for (const [index, part] of card.windows.entries()) {
    const item = node("div", "window");
    const head = node("div", "metric-head");
    const percent = remaining(part);
    const {group, period} = windowLabel(part);
    head.append(node("strong", "", [group, period].filter(Boolean).join(" ")), node("b", "", percent === null ? "—" : labels.remaining + " " + percentText(percent)));
    item.append(head);
    if (lowQuota(percent)) head.lastElementChild.classList.add("warn");
    if (percent !== null) {
      const track = node("div", "track");
      const fill = node("i");
      if (lowQuota(percent)) fill.style.background = "var(--amber)";
      fill.style.width = Math.min(100, Math.max(0, percent)) + "%";
      track.append(fill);
      item.append(track);
    }
    const info = node("div", "metric-note");
    if (Number.isFinite(part.used)) info.append(node("span", "", labels.used + " " + percentText(part.used)));
    if (part.resetsAt) info.append(node("span", "metric-reset", labels.resets + " " + formatTime(part.resetsAt, dateTime)));
    if (info.childElementCount) item.append(info);
    if (part.pool && part.pool !== group) meta(item, labels.pool, part.pool);
    const explanation = explainWindow(part, index);
    if (explanation) item.append(explanation);
    result.append(item);
  }
  for (const balance of card.balances) {
    const head = node("div", "balance metric-head");
    head.append(node("strong", "", balanceLabel(balance)), node("b", "", money(balance)));
    result.append(head);
  }
  if (!card.windows.length && !card.balances.length) result.append(node("p", "detail-empty", labels.noReading));
  if (card.resets?.count != null) meta(result, labels.resetsCount, String(card.resets.count));
  if (card.resets?.until) meta(result, labels.resetsUntil, formatTime(card.resets.until, dateTime));
  if (card.resets?.expiries?.length) {
    const details = node("details", "extra");
    details.dataset.part = "resets";
    details.append(node("summary", "", labels.resetDetails));
    for (const until of card.resets.expiries) meta(details, labels.expiry, formatTime(until, dateTime));
    result.append(details);
  }
  if (card.kind) meta(result, labels.kind, card.kind);
  for (const [key, label] of [["asOf", "asOf"], ["readAt", "readAt"], ["lastServedAt", "lastServed"]]) {
    if (card[key]) meta(result, labels[label], formatTime(card[key], dateTime));
  }
  if (card.last) result.append(node("p", "detail-sub", labels.lastUsed));
  return result;
}

function paint() {
  if (drawer === "center" && content.querySelector(".adjustment input:active")) return;
  const snapshot = current();
  const pages = Math.max(1, Math.ceil(snapshot.cards.length / pageSize));
  poolPage = Math.min(poolPage, Math.max(0, pages - 1));
  paintedDay = localDate.format(new Date());
  const key = JSON.stringify([drawer, level, lightMode, lightGroup, lightShow?.mode, syncing, notice, mode, snapshot.status, snapshot.syncedAt, snapshot.cards,
    snapshot.todayUsage, selected, poolPage, paintedDay, drawer ? null : work?.revision]);
  if (paintKey === key) return;
  paintKey = key;
  const card = snapshot.cards.find((item) => item.id === selected);
  const usageView = selected === usageId;
  if (!card && !usageView && selected) {
    selected = null;
    rest();
  }
  const state = snapshot.status;
  screen.dataset.state = state;
  const connection = byId("connection");
  connection.dataset.state = state;
  connection.lastElementChild.textContent = labels[state];
  byId("count").textContent = state === "offline" || state === "loading" ? "—" : snapshot.cards.length + " " + labels.countUnit;
  const total = todaysUsage(snapshot.todayUsage);
  byId("sync-time").textContent = mode === "demo" ? labels.sample : formatTime(snapshot.syncedAt, dateTime);
  renderPanel(snapshot, card, usageView, total);
}

async function refresh(manual = false) {
  if (manual) endPet(false);
  if (request) return request;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 35000);
  request = (async () => {
    try {
      if (manual) say(labels.working);
      const response = await fetch("/api/quotas", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Request failed");
      const snapshot = await response.json();
      if (!Array.isArray(snapshot.cards) || !["live", "stale", "offline"].includes(snapshot.status)) throw new Error("Invalid snapshot");
      live = snapshot;
      if (manual && mode === "live") say(live.status === "live" ? labels.updated : labels.error);
    } catch {
      live = { ...live, status: live.syncedAt ? "stale" : "offline" };
      if (manual && mode === "live") say(labels.error);
    } finally {
      window.clearTimeout(timeout);
      nextRefresh = Date.now() + (live.status === "live" ? 15 : 1) * 60000;
      request = null;
      byId("refresh").disabled = mode === "demo";
      paint();
    }
  })();
  byId("refresh").disabled = true;
  return request;
}

function setMode(value) {
  if (mode === value) return;
  endPet(false);
  mode = value;
  if (work?.visible) work.restore();
  selected = null;
  if (drawer === "light") lightShow?.choose(lightMode);
  drawer = "";
  rest();
  poolPage = 0;

  paint();
  content.scrollTop = 0;
  if (value === "live") refresh(); else say(labels.demoHint);
}

let returnFocus = null;

function nextGesture() {
  if (!remainingGestures.length) {
    remainingGestures = [...gestures];
    for (let i = remainingGestures.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [remainingGestures[i], remainingGestures[j]] = [remainingGestures[j], remainingGestures[i]];
    }
    if (remainingGestures[0] === lastGesture) {
      [remainingGestures[0], remainingGestures[1]] = [remainingGestures[1], remainingGestures[0]];
    }
  }
  lastGesture = remainingGestures.shift();
  return lastGesture;
}

function clearMotion() {
  settlingHead?.cancel();
  settlingHead = null;
  model.style.removeProperty("--pet-from");
  window.clearTimeout(blinkTimer);
  delete model.dataset.blink;
  window.clearTimeout(idleTimer);
  window.clearTimeout(gestureTimer);
  delete model.dataset.gesture;
  delete model.dataset.motionMode;
}

function canIdle() {
  return !document.hidden && !selected && !drawer && !reducedMotion.matches && byId("expression").hidden;
}

function scheduleBlink() {
  delete model.dataset.blink;
  if (!canIdle() || model.dataset.gesture) return;
  blinkTimer = window.setTimeout(() => {
    if (!canIdle() || model.dataset.gesture) return;
    model.dataset.blink = "true";
    blinkTimer = window.setTimeout(scheduleBlink, 180);
  }, 3000 + Math.random() * 4000);
}

function rest() {
  clearMotion();
  if (!canIdle()) return;
  scheduleBlink();
  const pause = (22 + Math.random() * 6) * 60000;
  idleTimer = window.setTimeout(() => playGesture("idle"), pause);
}

function playGesture(mode, startPose) {
  clearMotion();
  // A second tap starts a new eye cue immediately.
  void model.offsetWidth;
  const gesture = nextGesture();
  model.dataset.gesture = gesture;
  model.dataset.motionMode = mode;
  if (startPose) model.style.setProperty("--pet-from", startPose);
  const durations = { "peek-left": 3320, "peek-right": 3320, nod: 2540, tilt: 2850, sleepy: 2770, bounce: 2580 };
  const duration = durations[gesture];
  model.style.setProperty("--gesture-time", duration + "ms");
  gestureTimer = window.setTimeout(() => {
    if (mode === "pet") endPet();
    else rest();
  }, duration + 160);
  return gesture;
}

function headPose() {
  if (document.hidden || reducedMotion.matches) return null;
  const pose = getComputedStyle(head).transform;
  return pose !== "none" && !new DOMMatrixReadOnly(pose).isIdentity ? pose : null;
}

function endPet(restore = true) {
  const pose = restore && headPose();
  const hadFocus = byId("expression").contains(document.activeElement);
  byId("expression").hidden = true;
  screen.querySelectorAll(".panel").forEach((piece) => { piece.inert = false; });
  if (restore && returnFocus?.isConnected && hadFocus) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
  rest();
  if (pose) {
    settlingHead = head.animate([{ transform: pose }, { transform: "none" }],
      { id: "head-settle", duration: 300, easing: "cubic-bezier(.2,.7,.35,1)" });
  }
}

function pet(event) {
  lightShow?.touch();
  if (drawer === "light") return;
  const pose = headPose();
  const previous = byId("expression").hidden ? event.currentTarget : returnFocus;
  endPet(false);
  returnFocus = previous;
  byId("expression").hidden = false;
  const gesture = playGesture("pet", pose);
  screen.querySelectorAll(".panel").forEach((piece) => { piece.inert = true; });
  byId("exit-face").focus({ preventScroll: true });
  const bounds = screen.getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
    screen.scrollIntoView({ block: "center", behavior: reducedMotion.matches ? "instant" : "smooth" });
  }
  say(labels["gesture_" + gesture]);
}

async function start() {
  const response = await fetch("zh-CN.json");
  labels = await response.json();
  ui = labels.panel;
  fetch("lights.bin").then(res => res.arrayBuffer()).then(buffer => {
    lightShow = new LightShow(buffer, reducedMotion);
    lightShow.mount(document.querySelector(".body-casing"));
    if (drawer === "light") paint();
  }).catch(() => say(ui.hardwareError));
  demo = makeDemo();
  for (const el of document.querySelectorAll("[data-text]")) el.textContent = labels[el.dataset.text];
  document.title = labels.name + " · Magpie Companion";
  screen.setAttribute("aria-label", labels.screen);
  byId("torso").setAttribute("aria-label", labels.pet);
  byId("modes").setAttribute("aria-label", labels.source);
  const exit = node("button", "face-exit", labels.closeFace);
  exit.id = "exit-face";
  exit.addEventListener("click", () => endPet());
  byId("expression").append(exit);
  for (const id of ["pet", "torso"]) byId(id).addEventListener("click", pet);
  byId("live-mode").addEventListener("click", () => setMode("live"));
  byId("demo-mode").addEventListener("click", () => setMode("demo"));
  byId("refresh").addEventListener("click", () => refresh(true));
  const simulate = new URLSearchParams(location.search).get("view") === "agents";
  if (simulate) mode = "demo";
  work = new WorkDisplay(await (await fetch("work-zh-CN.json")).json(), simulate);
  work.setup();
  bindPanel();
  paint();
  rest();
  if (!simulate) refresh();
  const tick = () => {
    if (mode === "live" && !document.hidden && Date.now() >= nextRefresh) refresh();
    if (paintedDay !== localDate.format(new Date())) paint();
  };
  window.setInterval(tick, 15000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) endPet(false);
    else {
      rest();
      tick();
    }
  });
}

function graphic(symbol, className) {
  const template = document.createElement("template");
  template.innerHTML = icon(symbol, className);
  return template.content.firstElementChild;
}

function button(className, title, action) {
  const el = node("button", className);
  el.setAttribute("aria-label", title);
  el.addEventListener("click", action);
  return el;
}

function symbolFor(card) {
  const provider = (card.provider || card.name || "").toLowerCase();
  if (/^(agy|antigravity)/.test(provider)) return "agy";
  if (/^(codex|chatgpt)/.test(provider)) return "gpt";
  for (const symbol of ["cursor", "kiro", "ccmax", "deepseek"]) {
    if (provider.startsWith(symbol)) return symbol === "deepseek" ? "deep" : symbol === "ccmax" ? "cc" : symbol;
  }
  return "token";
}

function accountName(card) {
  const name = cardName(card);
  const brand = symbolFor(card);
  if (brand === "cc" || brand === "kiro") {
    const title = brand === "cc" ? ui.ccName : ui.kiroName;
    if (name.toLowerCase().replaceAll(" ", "") === title.toLowerCase().replaceAll(" ", "")) return title;
  }
  return name;
}

function mascot() {
  const image = node("img", "mascot");
  image.alt = labels.name;
  image.src = "tuantuan.png";
  return image;
}

function topBar(snapshot) {
  const top = node("header", "top");
  const face = button("small-face", labels.pet, pet);
  face.id = "small-face";
  face.append(mascot());
  const down = button("down", ui.center, () => openSheet("center"));
  down.append(graphic("down"));
  const status = node("div", "status");
  const fresh = snapshot.status === "live";
  status.append(graphic("wifi"), fresh ? labels.latest : snapshot.syncedAt ? labels.old : labels[snapshot.status]);
  if (!fresh) status.classList.add("warn");
  if (snapshot.syncedAt) status.append(node("b", "", formatTime(snapshot.syncedAt, timeOnly)));
  top.append(face, node("h1", "", labels.overview), down, status);
  return top;
}

function meter(value, tone = "var(--leaf)") {
  const bar = node("div", "meter");
  bar.style.setProperty("--value", Math.min(100, Math.max(0, value)) + "%");
  bar.style.setProperty("--bar", lowQuota(value) ? "var(--amber)" : tone);
  return bar;
}

function line(label, value) {
  const row = node("div", "line");
  row.append(node("span", "", label), node("b", "", value));
  return row;
}

function compact(value, precision = 2) {
  if (!hasCount(value)) return "—";
  for (const [scale, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (value >= scale) return String(Number((value / scale).toFixed(precision))) + unit;
  }
  return String(value);
}

function heading(symbol, title) {
  const heading = node("h2");
  heading.append(graphic(symbol), node("span", "ticker", title));
  return heading;
}

function usageCard(usage) {
  const tile = button("card daily usage-card", labels.todayTitle, () => setSelection(usageId, true));
  tile.dataset.id = usageId;
  tile.append(heading("token", labels.todayTitle));
  if (!usage) {
    tile.append(node("p", "empty", labels.noTotalUsage));
    return tile;
  }
  tile.append(node("div", "total", compact(usage.tokens)));
  if (hasCount(usage.cost)) tile.append(line(labels.dailyCost, usageCost(usage)));
  if (hasCount(usage.requests)) tile.append(line(labels.requests, numeric.format(usage.requests)));
  if (hasCount(usage.cacheHitRate) && usage.cacheHitRate <= 100) tile.append(line(ui.shortHit, rateNumber.format(usage.cacheHitRate) + "%"));
  if (hasCount(usage.input)) tile.append(line(labels.input, compact(usage.input)));
  if (hasCount(usage.output)) tile.append(line(labels.output, compact(usage.output, 0)));
  return tile;
}

function families(card) {
  const groups = new Map();
  for (const [index, part] of card.windows.entries()) {
    const window = windowLabel(part);
    const name = window.group || part.pool || window.name;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ ...window, index });
  }
  return groups;
}

function modelRows(tile, card) {
  for (const [family, windows] of Array.from(families(card)).slice(0, 2)) {
    const group = node("div", "group");
    const periods = node("div", "periods");
    for (const { part, period } of windows.slice(0, 2)) {
      if (periods.childElementCount) periods.append(node("i"));
      const row = node("span", "", period);
      const value = remaining(part);
      row.append(node("b", lowQuota(value) ? "warn" : "", value === null ? "—" : percentText(value)));
      periods.append(row);
    }
    group.append(node("h3", "ticker", family), periods);
    tile.append(group);
  }
}

function weekly(tile, card) {
  const part = card.windows[0];
  const value = remaining(part);
  const row = node("div", "dial-row");
  const dial = node("div", "dial");
  const pct = Math.max(0, Math.min(100, value));
  const length = Math.max(0, 294 * pct / 100 - 9);
  const color = lowQuota(pct) ? "var(--amber)" : "var(--leaf)";
  dial.innerHTML = '<svg viewBox="0 0 106 106"><circle cx="53" cy="53" r="47" fill="none" stroke="var(--track)" stroke-width="9"/>' +
    (pct ? '<circle cx="53" cy="53" r="47" fill="none" stroke="' + color + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + length + ' 295" transform="rotate(-82 53 53)"/>' : "") + '</svg>';
  dial.append(node("b", "", value === null ? "—" : percentText(value)));
  const period = windowLabel(part).period;
  const caption = node("div", "dial-label", period === "7" + labels.dayShort ? ui.week : period);
  if (hasCount(card.resets?.count)) caption.append(node("small", "", ui.resetLeft + " " + card.resets.count + " " + ui.times));
  row.append(dial, caption);
  const footer = node("div", "reset");
  footer.append(graphic("clock"), part.resetsAt ? formatTime(part.resetsAt, dateTime) + " " + labels.resets : ui.noResetTime);
  tile.append(row, footer);
}

function accountCard(card, stale) {
  const symbol = symbolFor(card);
  const title = accountName(card);
  const failed = !card.windows.length && !card.balances.length;
  const open = () => setSelection(card.id, true);
  const classes = "card quota-card " + symbol;
  const tile = failed ? node("article", classes) : button(classes, title, open);
  tile.dataset.id = card.id;
  tile.dataset.provider = symbol;
  const name = heading(symbol, title);
  tile.append(name);
  if ((card.readError || stale) && !failed) name.append(node("small", "warn", ui.cached));
  if (failed) {
    tile.append(node("div", "empty", card.readError ? ui.failed : labels.noData), node("p", "", ui.unavailable));
    const read = button("open-failed", title, open);
    read.dataset.id = card.id;
    tile.append(read);
    const retry = button("retry", ui.retry, manualSync);
    retry.disabled = syncing;
    retry.append(graphic("refresh"), syncing ? ui.syncing : ui.retry);
    tile.append(retry);
  } else if (card.windows.length && symbol === "agy") {
    modelRows(tile, card);
  } else if (card.windows.length === 1 && symbol === "gpt") {
    weekly(tile, card);
  } else if (card.windows.length) {
    tile.classList.add("cursor");
    for (const part of card.windows.slice(0, 4)) {
      const value = remaining(part);
      const quota = node("div", "quota");
      const reading = node("div", "line");
      reading.append(node("span", "ticker", part.name || labels.window),
        node("strong", lowQuota(value) ? "warn" : "", value == null ? "—" : percentText(value)));
      quota.append(reading, meter(value || 0, "var(--lilac)"));
      tile.append(quota);
    }
  } else {
    tile.classList.add("wallet");
    tile.append(node("small", "", labels.wallet), node("div", "amount", money(card.balances[0])));
    if (card.readAt) tile.append(line(labels.readAt, formatTime(card.readAt, timeOnly)));
    if (card.lastServedAt) tile.append(line(labels.lastServed, formatTime(card.lastServedAt, dateTime)));
  }
  return tile;
}

function overview(snapshot, total) {
  const list = node("div", "grid quota-grid");
  if (!snapshot.cards.length) {
    const empty = node("div", "lcd-empty");
    const state = snapshot.status;
    empty.append(node("strong", "", state === "offline" ? labels.offlineTitle : state === "loading" ? labels.loading : labels.empty),
      node("p", "", state === "offline" ? labels.offlineText : state === "loading" ? labels.connectText : labels.emptyDetail));
    list.append(empty);
  }
  for (const card of snapshot.cards.slice(poolPage * pageSize, poolPage * pageSize + pageSize)) {
    list.append(accountCard(card, snapshot.status === "stale"));
  }
  list.append(usageCard(total));
  return list;
}

function resetText(stamp) {
  if (!stamp) return ui.noResetTime;
  const day = localDate.format(new Date(stamp));
  const prefix = day === paintedDay ? ui.today : day === localDate.format(new Date(Date.now() + 86400000)) ? ui.tomorrow : "";
  return (prefix ? prefix + " " + formatTime(stamp, timeOnly) : formatTime(stamp, dateTime)) + " " + labels.resets;
}

function modelDetail(card, snapshot) {
  const detail = node("article", "model-detail");
  for (const [name, windows] of families(card)) {
    const group = node("section", "group-detail");
    const head = node("div", "family");
    head.append(node("h2", "", name));
    const extras = node("details", "estimates");
    extras.dataset.part = "group-" + name;
    extras.append(node("summary", "chev", labels.estimate));
    extras.firstChild.append(graphic("down"));
    group.append(head);
    for (const { part, period, index } of windows) {
      const row = node("div", "part");
      const value = remaining(part);
      const reading = node("div", "line", period.replace(/^(\d+)(\D)/, "$1 $2"));
      reading.append(node("span", "", labels.remaining), node("b", lowQuota(value) ? "warn" : "", value == null ? "—" : percentText(value)));
      const used = node("div", "used");
      used.append(node("span", "", Number.isFinite(part.used) ? labels.used + " " + percentText(part.used) : ""), node("span", "", resetText(part.resetsAt)));
      row.append(reading, meter(value || 0), used);
      group.append(row);
      const extra = explainWindow(part, index);
      if (extra) {
        extra.removeChild(extra.firstChild);
        extras.append(node("h3", "", period), ...extra.childNodes);
      }
    }
    if (extras.childElementCount > 1) group.append(extras);
    detail.append(group);
  }
  const tail = showDetail({ ...card, windows: [], balances: [] }, snapshot, "");
  tail.querySelector(".detail-empty")?.remove();
  tail.className = "lcd-detail";
  detail.append(tail);
  return detail;
}

function openSheet(name) {
  if (drawer === "light") lightShow?.choose(lightMode);
  if (name === "light" && lightShow) {
    lightGroup = lightShow.bank.groups.findIndex(group => group.includes(lightMode));
  }
  drawer = name;
  rest();
  paint();
  content.scrollTop = 0;
}

function back() {
  if (drawer) openSheet(drawer === "center" ? "" : "center");
  else if (work?.detail) work.closeDetail();
  else if (selected) setSelection(null, true);
}

async function manualSync() {
  if (syncing) return;
  if (mode === "demo") { say(labels.demoHint); return; }
  syncing = true;
  paint();
  try {
    await refresh(true);
    notice = live.status !== "live" ? ui.refreshFailed : live.cards.some(c => c.readError) ? ui.refreshPartial : ui.refreshDone;
  } finally {
    syncing = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = ""; paint(); }, 3500);
    paint();
  }
}

function adjustment(kind, initial) {
  const sound = kind === "volume";
  const track = node("div", "adjustment " + kind);
  const label = node("div", "level-title");
  const value = node("b");
  const ink = node("div", "ink");
  ink.setAttribute("aria-hidden", "true");
  const readout = node("b");
  ink.append(readout);
  const slider = node("input");
  slider.type = "range";
  slider.min = 0;
  slider.max = 100;
  slider.value = initial;
  slider.setAttribute("aria-label", ui[kind]);
  function draw() {
    const amount = Number(slider.value);
    track.classList.toggle("zero", amount === 0);
    track.classList.toggle("partial", amount > 0 && amount < 36);
    track.classList.toggle("narrow", amount > 0 && amount < 13);
    track.style.setProperty("--fill", amount + "%");
    label.replaceChildren(graphic(sound ? (amount ? "speaker" : "silent") : "sun"), ui[kind]);
    value.textContent = readout.textContent = amount + "%";
    slider.setAttribute("aria-valuetext", value.textContent);
    if (!sound) {
      level = amount;
      panel.style.setProperty("--level", level);
    }
  }
  draw();
  slider.addEventListener("input", draw);
  slider.addEventListener("change", () => {
    if (sound) work.adjust(Number(slider.value), true);
    say(ui.previewNote);
  });
  track.append(node("div", "level"), label, value, ink, slider);
  return track;
}

function sheet(snapshot) {
  const page = node("div", "sheet");
  const header = node("div", "settings-head");
  header.append(node("h1", "", ui.center), mascot());
  const controls = node("div", "tiles");
  const tile = (id, symbol, title, note) => {
    const box = button("tile control-" + id, title, () => id === "sync" ? manualSync() : openSheet(id));
    box.append(symbol);
    if (id !== "sync") {
      const go = node("span", "go");
      go.append(graphic("right"));
      box.append(go);
    }
    box.append(node("h2", "", title), node("p", "", note));
    controls.append(box);
  };
  tile("wifi", graphic("wifi"), ui.network, snapshot.status === "live" ? ui.connected : labels[snapshot.status]);
  tile("sync", graphic("refresh"), syncing ? ui.syncing : ui.sync, notice || (snapshot.syncedAt ? labels.lastSync + " " + formatTime(snapshot.syncedAt, timeOnly) : labels[snapshot.status]));
  tile("servo", graphic("aim", "cal"), ui.calibrate, ui.align);
  tile("light", node("div", "spectrum"), ui.lights, ui.lightModes[lightMode]);
  const brightness = adjustment("brightness", level);
  const volume = adjustment("volume", work.muted ? 0 : work.volume);
  const close = button("close-sheet", ui.close, back);
  close.append(node("div", "grab"));
  page.append(header, controls, brightness, volume, close);
  return page;
}

function detailHeader(name, symbol, plan) {
  const head = node("header", "detail-head");
  const backButton = button("back", ui.goBack, back);
  backButton.id = "screen-back";
  backButton.append(graphic("back"));
  const title = node("h1", "brand");
  title.append(graphic(symbol), node("span", "ticker", name));
  head.append(backButton, title);
  if (plan) head.append(node("small", "ticker", plan));
  return head;
}

function lightPicker() {
  const picker = node("div", "light-picker");
  const tabs = node("div", "light-groups");
  const grid = node("div", "light-grid");
  const actions = node("div", "light-actions");
  ui.lightGroups.forEach((name, group) => {
    const tab = button("light-group", name, () => {
      lightGroup = group;
      paint();
    });
    tab.dataset.id = "group-" + group;
    tab.textContent = name;
    tab.setAttribute("aria-pressed", group === lightGroup);
    tabs.append(tab);
  });
  for (const index of lightShow.bank.groups[lightGroup]) {
    const name = ui.lightModes[index];
    const active = index === lightShow.mode;
    const option = button("light-option", name, () => {
      if (active) lightShow.touch();
      else lightShow.choose(index);
      paint();
    });
    option.dataset.id = "effect-" + index;
    option.setAttribute("aria-pressed", active);
    option.textContent = name;
    const colors = lightShow.bank.colors[index];
    const palette = node("span", "light-palette");
    for (let i = 0; i < 6; i++) {
      const sample = node("i");
      sample.style.backgroundColor = "#" + colors[i % colors.length];
      palette.append(sample);
    }
    option.append(palette);
    grid.append(option);
  }
  const cancel = button("light-cancel", ui.cancel, back);
  cancel.textContent = ui.cancel;
  const caption = ui.applyLight + "  " + ui.lightModes[lightShow.mode];
  const apply = button("light-apply", caption, () => {
    lightMode = lightShow.mode;
    back();
    say(ui.lightSaved + " · " + ui.previewNote);
  });
  apply.textContent = caption;
  actions.append(cancel, apply);
  picker.append(tabs, grid, actions);
  return picker;
}

function settingsPage() {
  if (drawer === "light" && lightShow) return lightPicker();
  const settings = node("div", "device-options");
  settings.append(node("p", "", drawer === "light" ? ui.hardwareError : drawer === "wifi" ? ui.wifiHelp : ui.servoHelp),
    node("p", "warn", ui.onDevice));
  const done = button("option", ui.restore, back);
  done.textContent = ui.restore;
  settings.append(done);
  return settings;
}

function fitPanel() {
  for (const element of panel.querySelectorAll(".ticker")) {
    element.getAnimations().forEach(a => a.cancel());
    const delta = element.scrollWidth - element.clientWidth;
    if (delta <= 1 || reducedMotion.matches) continue;
    const str = node("span", "", element.textContent);
    element.replaceChildren(str);
    str.animate([{transform:"translateX(0)",offset:0.2},{transform:"translateX(-" + delta + "px)",offset:0.8}],
      {duration:Math.max(3200, delta*45),iterations:Infinity,direction:"alternate",fill:"both"});
  }
  for (const value of panel.querySelectorAll(".amount,.total,.dial b,.dial-label small,.daily .line b")) {
    while (value.scrollWidth > value.clientWidth + 1 && parseFloat(getComputedStyle(value).fontSize) > 14) {
      value.style.fontSize = parseFloat(getComputedStyle(value).fontSize) - 1 + "px";
    }
  }
}

function renderPanel(snapshot, card, usageView, total) {
  const title = byId("lcd-head");
  const state = drawer || (selected ? "detail" : work?.visible ? work.detail ? "task" : "work" : "pool");
  const offset = content.scrollTop;
  const expanded = content.dataset.card === selected ? Array.from(content.querySelectorAll("details[open]"), e => e.dataset.part) : [];
  const focusedId = document.activeElement?.dataset.id;
  screen.dataset.view = state;
  if (state !== "light" && lightShow?.dots.length) lightShow.preview(null);
  for (const type of ["live","demo"]) byId(type+"-mode").setAttribute("aria-pressed", String(mode === type));
  byId("refresh").disabled = mode === "demo" || Boolean(request);
  if (drawer) {
    const tabs = { wifi:[ui.network,"wifi"], servo:[ui.calibrate,"aim"], light:[ui.lights,"sun"] };
    title.replaceChildren(...(drawer === "center" ? [] : [detailHeader(...tabs[drawer])]));
    if (drawer === "light" && lightShow) {
      const dots = button("light-preview", ui.previewLight + " · " + ui.tryTouch, () => lightShow.touch());
      title.firstChild.append(dots);
      lightShow.preview(dots);
    }
    content.replaceChildren(drawer === "center" ? sheet(snapshot) : settingsPage());
  } else if (work?.visible && !selected) {
    work.render(title);
  } else if (selected) {
    const plan = card && detailCaption(card);
    title.replaceChildren(usageView ? detailHeader(labels.todayTitle,"token") : detailHeader(accountName(card),symbolFor(card),plan));
    content.replaceChildren(usageView ? showUsageDetail(total) : symbolFor(card) === "agy" && card.windows.length ? modelDetail(card,snapshot) : showDetail(card,snapshot,""));
  } else {
    title.replaceChildren(topBar(snapshot));
    content.replaceChildren(overview(snapshot,total));
  }
  content.dataset.card = selected || "";
  for (const item of content.querySelectorAll("details")) item.open = expanded.includes(item.dataset.part);
  content.scrollTop = offset;
  fitPanel();
  if (focusedId) Array.from(content.querySelectorAll("button[data-id]")).find(x=>x.dataset.id === focusedId)?.focus({preventScroll:true});
}

function bindPanel() {
  let start;
  let ignoreClick = 0;
  let lastSwipe = null;
  let glide = 0;

  function coast(speed) {
    if (reducedMotion.matches || Math.abs(speed) < 0.6) return;
    let stamp = performance.now();
    let y = content.scrollTop;
    function step(now) {
      glide = 0;
      if (!selected || drawer || start) return;
      const dt = Math.min(45, Math.max(0, now - stamp));
      stamp = now;
      y += speed * dt;
      content.scrollTop = y;
      speed *= 1 - dt / 120;
      if (Math.abs(speed) >= 0.045 && Math.abs(content.scrollTop - y) < 1) glide = requestAnimationFrame(step);
    }
    glide = requestAnimationFrame(step);
  }
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (byId("expression").hidden) back(); else endPet();
    } else if (screen.contains(document.activeElement) && byId("expression").hidden && !selected && !drawer && !work?.detail) {
      if (event.key === "ArrowDown") openSheet("center");
      if (["ArrowLeft","ArrowRight"].includes(event.key)) {
        turnPage(event.key === "ArrowLeft" ? -1 : 1);
        content.querySelector(".card")?.focus({preventScroll:true});
      }
    }
  });
  panel.addEventListener("click", event => {
    if (performance.now() < ignoreClick && event.detail) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  panel.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest("input")) return;
    const now = performance.now();
    const tail = lastSwipe && event.pointerType === "touch" && now - lastSwipe.time < 105 &&
      Math.hypot(event.clientX - lastSwipe.x, event.clientY - lastSwipe.y) < 42;
    ignoreClick = glide || tail ? now + 320 : 0;
    cancelAnimationFrame(glide);
    glide = 0;
    const rect = panel.getBoundingClientRect();
    start = { x:event.clientX, y:event.clientY, left:(event.clientX-rect.left)*480/rect.width,
      top:(event.clientY-rect.top)*480/rect.width, scale:480/rect.width, lastY:event.clientY, time:event.timeStamp, speed:0, id:event.pointerId };
  });
  window.addEventListener("pointermove", event => {
    if (start?.id !== event.pointerId) return;
    const dx = (event.clientX - start.x) * start.scale;
    const dy = (event.clientY - start.y) * start.scale;
    if (!start.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
      start.axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
    }
    if (start.axis === "y" && (selected || work?.detail) && start.top >= 68) {
      const delta = (start.lastY - event.clientY) * start.scale;
      const dt = event.timeStamp - start.time;
      content.scrollTop += delta;
      start.speed = dt > 0 && dt < 90 ? Math.max(-1.8, Math.min(1.8, delta / dt)) : 0;
      start.lastY = event.clientY;
      start.time = event.timeStamp;
    }
  });
  window.addEventListener("pointercancel", event => {
    if (start?.id !== event.pointerId) return;
    start = null;
    ignoreClick = performance.now() + 300;
  });
  window.addEventListener("pointerup", event => {
    if (start?.id !== event.pointerId) return;
    const s = start;
    start = null;
    const dx = (event.clientX - s.x) * s.scale;
    const dy = (event.clientY - s.y) * s.scale;
    if (!s.axis && Math.max(Math.abs(dx),Math.abs(dy)) <= 8) return;
    ignoreClick = performance.now() + 300;
    if (drawer === "center" && dy < -40 && Math.abs(dx)<-dy) back();
    else if (selected || drawer || work?.detail) {
      if (s.axis === "y" && (selected || work?.detail) && s.top >= 68 && event.timeStamp - s.time < 64) coast(s.speed);
      if (s.axis !== "y" && Math.abs(dx) > Math.abs(dy) && ((s.left < 32 && dx > 38) || (s.left > 448 && dx < -38))) back();
    } else if (s.top < 66 && dy > 40 && dy > Math.abs(dx)) openSheet("center");
    else if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy)) {
      lastSwipe = { time:performance.now(), x:event.clientX, y:event.clientY };
      turnPage(dx < 0 ? 1 : -1);
    }
  });
  panel.addEventListener("dragstart", e => e.preventDefault());
  document.fonts.ready.then(fitPanel);
}


start().catch(() => { byId("connection").lastElementChild.textContent = "Magpie Companion"; });
