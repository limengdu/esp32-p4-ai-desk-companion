import asyncio
import gc
import json
import re
import time

import M5
import network

try:
    import detail_view, panel
except ImportError:
    from . import detail_view, panel

try:
    from calendar import timegm as utc_seconds
except ImportError:
    # UIFlow's mktime consumes UTC fields even when the display timezone is set.
    utc_seconds = time.mktime


BACKGROUND = panel.NIGHT
CREAM = panel.TEXT
MINT = panel.MINT
AMBER = panel.AMBER
PEACH = 0xF4A7AD
LILAC = panel.LILAC

GRID_TOP = 66
CARD_W = 225
CARD_H = 197
GAP = 10
MARGIN = 10
GRID_PAGE = 3
TOTAL_SLOT = 3
TOTAL_VIEW = object()
SYNC_SECONDS = 15 * 60
TAP_RADIUS = 8
SWIPE_DISTANCE = 32
RELEASE_MS = 32
AFTER_SWIPE_MS = 105


def backlight(level):
    # A visible minimum keeps the slider accessible after a restart.
    return max(5, round(255 * level / 100))


def read_env(path):
    values = {}
    try:
        with open(path) as stream:
            for line in stream:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, value = line.split("=", 1)
                    values[key.strip()] = value.strip()
    except OSError:
        pass
    return values


def valid_settings(settings):
    host = settings.get("BRIDGE_HOST", "")
    token = settings.get("COMPANION_TOKEN", "")
    try:
        parts = [int(part) for part in host.split(".")]
        if len(parts) != 4 or not all(0 <= part <= 255 for part in parts):
            return False
        if host != ".".join(str(part) for part in parts):
            return False
        local = (parts[0] == 10 or (parts[0] == 172 and 16 <= parts[1] <= 31)
                 or (parts[0], parts[1]) == (192, 168))
        return (local and 0 < int(settings.get("BRIDGE_PORT", "8747")) < 65536
                and bool(token) and all(32 < ord(c) < 127 for c in token))
    except ValueError:
        return False


def stamp_epoch(stamp):
    if not isinstance(stamp, str) or len(stamp) < 19:
        return None
    try:
        if stamp.endswith("Z"):
            offset = 0
        elif stamp[-6:-5] in ("+", "-") and stamp[-3] == ":":
            offset = int(stamp[-5:-3]) * 60 + int(stamp[-2:])
            if stamp[-6] == "-":
                offset = -offset
        else:
            return None
        fields = (int(stamp[:4]), int(stamp[5:7]), int(stamp[8:10]), int(stamp[11:13]),
                  int(stamp[14:16]), int(stamp[17:19]), 0, 0)
        return utc_seconds(fields) - offset * 60
    except (ValueError, OverflowError):
        return None


def short_time(stamp):
    epoch = stamp_epoch(stamp)
    if epoch is None:
        return ""
    wall = time.gmtime(epoch + 8 * 3600)
    return "%02d-%02d %02d:%02d" % (wall[1], wall[2], wall[3], wall[4])


def amount(value):
    if value is None:
        return "--"
    if isinstance(value, float) and value == int(value):
        return str(int(value))
    return str(value)


def known_currency(unit):
    symbols = {"USD": "$", "CNY": "¥", "RMB": "¥", "JPY": "JPY ", "EUR": "€", "GBP": "£",
               "$": "$", "¥": "¥", "￥": "¥", "€": "€", "£": "£", "₩": "₩", "₹": "₹"}
    return symbols.get(unit.upper())


def balance_value(item):
    if item.get("display"):
        return item["display"]
    unit = item.get("unit") or ""
    value = amount(item.get("amount"))
    symbol = known_currency(unit)
    if symbol and item.get("amount") is not None:
        number = "%.5f" % item["amount"]
        whole, cents = number.split(".")
        return symbol + whole + "." + cents[:2] + cents[2:].rstrip("0")
    return (value + " " + unit).strip()


def display_name(name):
    if not name:
        return ""
    clean = name.strip()
    match = re.match(r"^(antigravity\s*\(\s*local\s+agy[\s-]+cli\s*\)|antigravity\s+cli|agy-cli)", clean.lower())
    if match:
        suffix = clean[len(match.group(0)):]
        tail = suffix.lstrip()
        if (not tail or (tail.startswith("#") and tail[1:].isdigit()) or
                (suffix != tail and tail[0] in "·|:(—–-")):
            return "Antigravity" + suffix
    return clean


def tile_percent(value):
    if 0 < value < 1:
        return "<1%"
    return "%d%%" % (int(value + 0.5) if value >= 0 else -int(-value + 0.5))


def tile_balance(item):
    if item.get("display"):
        return item["display"]
    symbol = known_currency(item.get("unit") or "")
    value = "%.2f" % item["amount"]
    return symbol + value if symbol else value.rstrip("0").rstrip(".")


def is_antigravity(card):
    for key in ("provider", "name"):
        name = (card.get(key) or "").strip().lower()
        if re.match(r"^(antigravity|agy-cli)($|[\s(#])", name):
            return True
    return False


def remaining(item):
    value = item.get("remaining")
    if value is None and item.get("used") is not None:
        value = max(0, 100 - item["used"])
    return value


def card_slot(x, y):
    for slot in range(TOTAL_SLOT + 1):
        left, top = card_origin(slot)
        if left <= x < left + CARD_W and top <= y < top + CARD_H:
            return slot
    return None


def card_origin(slot):
    return MARGIN + (slot % 2) * (CARD_W + GAP), GRID_TOP + (slot // 2) * (CARD_H + GAP)


def ordered_cards(cards):
    if len(cards) > GRID_PAGE:
        for index, card in enumerate(cards):
            if (card.get("provider") or card.get("name") or "").lower().startswith("deepseek"):
                if index != GRID_PAGE:
                    ordered = list(cards)
                    ordered.insert(GRID_PAGE, ordered.pop(index))
                    return ordered
                break
    return cards


def local_day(clock):
    if clock is None:
        return None
    wall = time.gmtime(clock + 8 * 3600)
    return "%04d-%02d-%02d" % (wall[0], wall[1], wall[2])


def current_usage(usage, day):
    if not isinstance(usage, dict) or not usage.get("day"):
        return {}
    return usage if day is None or usage["day"] == day else {}


def compact_tokens(value, labels, whole=False):
    if value is None:
        return labels["unreported"]
    for factor, suffix in ((10 ** 9, "B"), (10 ** 6, "M"), (1000, "K")):
        if value >= factor * 0.99995:
            if whole:
                return str(round(value / factor)) + suffix
            return ("%.2f" % (value / factor)).rstrip("0").rstrip(".") + suffix
    return str(int(value))


def usage_cost(value, unit):
    symbol = known_currency(unit)
    small = 0 < value < 0.01
    number = "0.01" if small else "%.2f" % value
    reading = symbol + number if symbol else (number + " " + unit).strip()
    return "<" + reading if small else reading


def usage_details(usage, labels):
    ui = labels["detailUi"]
    if not usage or usage.get("tokens") is None:
        return []
    entries = [(ui["statDay"], usage["day"])]
    for key in ("tokens", "input", "output", "cacheRead", "cacheWrite", "requests", "errors", "unpriced"):
        if usage.get(key) is not None:
            entries.append((ui[key], detail_view.number(usage[key])))
    rate = usage.get("cacheHitRate")
    if rate is not None and 0 <= rate <= 100:
        entries.append((ui["cacheHitRate"], ("%.2f" % rate).rstrip("0").rstrip(".") + "%"))
    if usage.get("cost") is not None:
        entries.append((ui["estimatedCost"], usage_cost(usage["cost"], usage.get("costCurrency") or "")))
    return entries


def detail_time(stamp):
    clock = short_time(stamp)
    if not clock:
        return "--"
    return "%d/%d %s" % (int(clock[:2]), int(clock[3:5]), clock[6:])


def estimate_rows(page, window, labels):
    ui = labels["detailUi"]
    holds = window.get("holds")
    if not holds:
        key = "why_" + (window.get("holdsWhy") or "")
        page.note(ui.get(key, labels["missing"]))
        return
    if holds.get("tokens") is not None:
        page.meta(ui["tokens"], detail_view.number(holds["tokens"]))
    if holds.get("cost") is not None:
        page.meta(ui["cost"], "$" + detail_view.number(holds["cost"]))
    if holds.get("priced"):
        page.note(ui["priced"])
    if holds.get("used") is not None:
        page.meta(ui["usedForEstimate"], tile_percent(holds["used"]))
    for key in ("since", "prevAt"):
        if holds.get(key):
            page.meta(ui[key], detail_time(holds[key]))
    routed = holds.get("routed") or {}
    for key in ("calls", "tokens", "cacheRead", "cacheWrite", "cost"):
        if routed.get(key) is not None:
            value = detail_view.number(routed[key])
            page.meta(ui["routed"] + " " + ui[key], "$" + value if key == "cost" else value)


def account_detail(page, card, labels, opened):
    ui = labels["detailUi"]
    name = display_name(card.get("name") or card.get("provider"))
    service = display_name(card.get("provider"))
    subtitle = [display_name(card.get("plan"))]
    if service.lower() != name.lower():
        subtitle.append(service)
    if card.get("readError"):
        subtitle.append(ui["old"])
    subtitle = " / ".join(item for item in subtitle if item)
    windows = card.get("windows", [])
    balances = card.get("balances", [])
    sparse = not windows and len(balances) <= 1 and not card.get("resets")
    page.compact = len(windows) == 1 and not opened
    if windows:
        page.y = 0
    if subtitle and page.measure(name, 24) <= 326 and page.measure(subtitle, 20) <= 176:
        page.caption = subtitle
    elif subtitle:
        page.note(subtitle, 24 if sparse else 22)
    for index, window in enumerate(windows):
        available = remaining(window)
        value = labels["remaining"] + " " + tile_percent(available) if available is not None else "--"
        name = window.get("name") or ui["window"]
        pool = window.get("pool")
        family, period = name.split(" · ", 1) if " · " in name else ("", name)
        if period == "7 days":
            period = labels["sevenDays"]
        elif period == "5 hours":
            period = labels["fiveHours"]
        page.gap(6)
        page.pair((family + " " + period).strip(), value, 24, CREAM)
        if available is not None:
            page.bar(available)
        used = window.get("used")
        reset = window.get("resetsAt")
        if used is not None or reset:
            page.pair(labels["used"] + " " + tile_percent(used) if used is not None else "",
                      labels["resetsAt"] + " " + detail_time(reset) if reset else "", 22)
        if pool and pool != family:
            page.meta(labels["pool"], pool)
        if window.get("holds") or window.get("holdsWhy"):
            key = "w%d" % index
            page.fold(key, ui["estimate"], opened)
            if key in opened:
                estimate_rows(page, window, labels)
            page.gap(1)
        else:
            page.gap(6)
        page.rule()
    for item in balances:
        page.gap(16 if sparse else 10)
        name = item.get("name")
        caption = name if name and name != "Balance" else labels["balance"]
        amount = balance_value(item)
        large = sparse and page.measure(amount, 44) <= 280 and page.measure(caption, 44) <= 148
        page.pair(caption, amount, 44 if large else 30, CREAM, MINT)
        page.gap(16 if sparse else 10)
        page.rule()
    if not windows and not balances:
        page.gap(12)
        page.note(ui["noReading"], 30)
        page.gap(12)
        page.rule()
    metadata(page, card, labels, opened, sparse)


def metadata(page, card, labels, opened, sparse):
    ui = labels["detailUi"]
    page.gap(3 if page.compact else (14 if sparse else 8))
    resets = card.get("resets") or {}
    if resets.get("count") is not None:
        page.meta(ui["resetsCount"], detail_view.number(resets["count"]))
    if resets.get("until"):
        page.meta(ui["resetsUntil"], detail_time(resets["until"]))
    if resets.get("expiries"):
        page.fold("resets", ui["resetDetails"], opened)
        if "resets" in opened:
            for stamp in resets["expiries"]:
                page.meta(ui["expiry"], detail_time(stamp))
    size = 30 if sparse else 24
    if card.get("kind"):
        page.meta(ui["kind"], card["kind"], size=size)
    for key, label in (("asOf", "asOf"), ("readAt", "readAt"), ("lastServedAt", "lastServed")):
        if card.get(key):
            page.meta(ui[label], detail_time(card[key]), size=size)
    if card.get("last"):
        page.note(ui["lastUsed"])


class Desk:
    def __init__(self, labels):
        self.labels = labels
        self.cards = []
        self.selected = None
        self.page = 0
        self.opened = set()
        self.detail_page = None
        self.viewport = None
        self.detail_day = None
        self.scroll = 0
        self.drag_origin = None
        self.interacting = False
        self.status = "loading"
        self.synced = None
        self.total_usage = None
        self.clock_epoch = None
        self.clock_tick = 0
        self.face_until = None
        self.assets = None
        self.frames = {}
        self.surfaces = {}
        self.active_frame = None
        self.drawer = ""
        self.level = 70
        self.volume_drag = None
        self.light_mode = 0
        self.light_preview = 0
        self.light_group = 0
        self.connected = False
        self.syncing = False
        self.notice = ""
        self.expiry = None
        self.feedback = ""
        self.wake = None
        self.body = None
        self.work = None
        self.screen = None
        self.prefs = None
        self.align_until = None
        self.dirty = True

    def prepare(self):
        heights = (480, 480, 480, 68, 47, 67, 67, 47, 67, 67)
        pixels = memoryview(bytearray(960 * sum(heights)))
        start = 0
        for index, height in enumerate(heights):
            end = start + 960 * height
            self.surfaces[index] = panel.Frame(self.assets, height, pixels[start:end])
            start = end

    def surface(self, key, height=480):
        frame = self.surfaces.get(key)
        if frame is None or len(frame.pixels) != height * 960:
            return panel.Frame(self.assets, height)
        frame.clear()
        return frame

    def card_index(self):
        for index, card in enumerate(self.cards):
            if card["id"] == self.selected:
                return index
        return None

    def invalidate_detail(self):
        if self.detail_page is not None:
            self.detail_page.close()
            self.detail_page = None

    def receive(self, payload):
        cards = payload["cards"]
        status = payload["status"]
        if status not in ("live", "stale", "offline") or not isinstance(cards, list):
            raise ValueError("Unknown bridge response")
        if any(not isinstance(c, dict) or not c.get("id") for c in cards):
            raise ValueError("Invalid card")
        self.total_usage = payload.get("todayUsage")
        self.invalidate_detail()
        stamp = payload.get("syncedAt")
        epoch = stamp_epoch(payload.get("servedAt"))
        if epoch is None and status == "live" and (stamp != self.synced or self.clock_epoch is None):
            epoch = stamp_epoch(stamp)
        if epoch is not None:
            self.clock_epoch = epoch
            self.clock_tick = time.ticks_ms()
        if status in ("live", "stale"):
            self.cards = ordered_cards(cards)
            self.synced = stamp
            if self.selected is not TOTAL_VIEW and self.card_index() is None:
                self.select(None)
        self.connection(status)

    def clock_now(self, now):
        if self.clock_epoch is None:
            return None
        seconds = time.ticks_diff(now, self.clock_tick) // 1000
        if seconds >= 60:
            self.clock_epoch += seconds
            self.clock_tick = time.ticks_add(self.clock_tick, seconds * 1000)
            return self.clock_epoch
        return self.clock_epoch + seconds

    def connection(self, status):
        self.frames.clear()
        self.status = "stale" if status == "offline" and self.synced else status
        self.dirty = True

    def select(self, selected):
        self.selected = selected
        self.opened.clear()
        self.invalidate_detail()
        self.scroll = 0
        self.drag_origin = None
        self.dirty = True
        index = self.card_index()
        if index is not None:
            self.page = index // GRID_PAGE

    def usage_rows(self, clock):
        return usage_details(current_usage(self.total_usage, local_day(clock)), self.labels)

    def move_page(self, delta):
        pages = max(1, (len(self.cards) + GRID_PAGE - 1) // GRID_PAGE)
        self.page = (self.page + delta) % pages

    def drag_detail(self, start, point):
        if not self.detail_page or self.face_until is not None or not start or not point:
            return False
        if not detail_view.TOP <= start[1] < detail_view.BOTTOM:
            return False
        dx, dy = point[0] - start[0], point[1] - start[1]
        if self.drag_origin is None:
            if abs(dy) <= TAP_RADIUS or abs(dx) > abs(dy):
                return False
            self.drag_origin = start[1]
        delta = self.drag_origin - point[1]
        self.drag_origin = point[1]
        self.scroll = max(0, min(self.detail_page.limit(), self.scroll + delta))
        return True

    def sync_time(self):
        return short_time(self.synced)[-5:] or "--:--"

    def request_sync(self):
        if not self.syncing and self.wake:
            self.syncing = True
            self.notice = ""
            self.frames.clear()
            self.wake.set()
            self.dirty = True

    def save(self, key, value):
        try:
            self.prefs.set_i32(key, value)
            self.prefs.commit()
            return True
        except (AttributeError, OSError):
            self.feedback = "saveFailed"
            return False

    def read(self, key, default, low, high):
        try:
            value = self.prefs.get_i32(key)
            return value if low <= value <= high else default
        except (AttributeError, OSError):
            return default

    def brightness(self, x, commit=False):
        level = panel.slider_value(x)
        if level != self.level:
            self.level = level
            if self.screen:
                self.screen.setBrightness(backlight(level))
            if self.active_frame and self.screen:
                self.active_frame.slider(level, self.labels["panel"]["brightness"])
                self.active_frame.paint_slider(self.screen, panel.BRIGHTNESS_TOP)
        if commit and not self.save("level", level):
            self.drawer = "error"

    def volume(self, x, commit=False):
        if not self.work:
            return
        level = panel.slider_value(x)
        if commit:
            self.volume_drag = None
            self.work.audio.adjust(self, level, preview=True)
        elif self.volume_drag != level:
            self.volume_drag = level
            if self.active_frame and self.screen:
                self.active_frame.slider(level, self.labels["panel"]["volume"], True)
                self.active_frame.paint_slider(self.screen, panel.VOLUME_TOP)

    def back(self):
        if self.drawer == "light" and self.body and self.body.lights:
            self.body.lights.mode = self.light_mode
            self.body.lights.touched = None
        if self.drawer == "align":
            if not self.body.end_alignment(False):
                self.feedback = "hardwareError"
                self.drawer = "error"
                return
        self.drawer = "" if self.drawer == "center" else "center"
        self.feedback = ""

    def open_lights(self):
        if not self.body or not self.body.lights:
            self.feedback = "hardwareError"
            self.drawer = "error"
            return
        self.drawer = "light"
        self.light_preview = self.light_mode
        for index, modes in enumerate(self.body.lights.groups):
            if self.light_mode in modes:
                self.light_group = index
                break

    def light_action(self, x, y, now):
        lights = self.body.lights
        if y < 68:
            if x < 68:
                self.back()
            elif x >= 220:
                lights.touched = now
        elif 78 <= y < 126 and 16 <= x < 464:
            self.light_group = (x - 16) // 150
        elif 138 <= y < 374 and 16 <= x < 464:
            if (x - 16) % 230 >= 218 or (y - 138) % 82 >= 72:
                return
            slot = ((y - 138) // 82) * 2 + (x - 16) // 230
            mode = lights.groups[self.light_group][slot]
            lights.touched = now if mode == self.light_preview else None
            lights.mode = self.light_preview = mode
        elif 392 <= y < 458:
            if 16 <= x < 136:
                self.back()
            elif 148 <= x < 464:
                if self.body.light_error:
                    self.feedback = "hardwareError"
                elif self.light_preview == self.light_mode or self.save("light", self.light_preview):
                    self.light_mode = self.light_preview
                    self.back()
                    return
                lights.mode = self.light_mode
                lights.touched = None
                self.drawer = "error"

    def control_gesture(self, start, end, now, tap):
        x, y = end
        dx, dy = x - start[0], y - start[1]
        if self.drawer == "center":
            control = panel.slider_at(start[1])
            self.volume_drag = None
            if dy < -40 and -dy > abs(dx):
                self.back()
            elif control and not (tap or abs(dx) > max(abs(dy), TAP_RADIUS)):
                return
            elif control == "brightness":
                self.brightness(x, True)
            elif control == "volume":
                self.volume(x, True)
            elif tap:
                if y >= 444:
                    self.back()
                elif 16 <= x <= 464 and not 234 < x < 246:
                    if 70 <= y < 182:
                        if x < 235:
                            self.drawer = "wifi"
                        else:
                            self.request_sync()
                    elif 194 <= y < 306:
                        if x < 235:
                            self.drawer = "servo"
                        else:
                            self.open_lights()
            return
        if inward(start, dx, dy):
            self.back()
            return
        if not tap:
            return
        if self.drawer == "light":
            self.light_action(x, y, now)
        elif (y < 68 and x < 68) or y >= 388:
            self.back()
        elif 300 <= y < 374 and 20 <= x < 460:
            if self.drawer == "wifi":
                import esp32
                import machine
                from startup import BOOT_OPT_MENU_NET
                try:
                    nvs = esp32.NVS("uiflow")
                    nvs.set_u8("boot_option", BOOT_OPT_MENU_NET)
                    nvs.commit()
                    self.body.close()
                    machine.reset()
                except OSError:
                    self.feedback = "hardwareError"
                    self.drawer = "error"
            elif self.drawer == "servo":
                if self.body and self.body.begin_alignment():
                    self.drawer = "align"
                    self.align_until = time.ticks_add(now, 90000)
                else:
                    self.feedback = "hardwareError"
                    self.drawer = "error"
            elif self.drawer == "align":
                if self.body.end_alignment(True):
                    self.feedback = "servoDone" if self.save("center", self.body.neutral[0]) else "saveFailed"
                    self.drawer = "result"
                elif self.body.state == "aligning":
                    self.feedback = "servoRetry"
                else:
                    self.feedback = "hardwareError"
                    self.drawer = "error"

    def gesture(self, start, end, now, allow_tap=True):
        x, y = end
        dx, dy = x - start[0], y - start[1]
        tap = allow_tap and max(abs(dx), abs(dy)) <= TAP_RADIUS
        if self.face_until is not None:
            self.face_until = None
        elif self.drawer:
            self.control_gesture(start, end, now, tap)
        elif self.work and self.work.tasks and self.selected is None:
            self.work.gesture(self, start, end, tap, inward(start, dx, dy), now)
        elif self.selected is not None:
            if self.drag_detail(start, end) or self.drag_origin is not None:
                self.drag_origin = None
                return
            if inward(start, dx, dy) or (tap and y < detail_view.TOP and x < 66):
                self.select(None)
            elif tap and self.detail_page:
                action = self.detail_page.hit(x, y, self.scroll)
                if action is not None:
                    if action in self.opened:
                        self.opened.remove(action)
                    else:
                        self.opened.add(action)
                    self.invalidate_detail()
            else:
                return
        elif start[1] < GRID_TOP and dy >= 40 and dy > abs(dx):
            self.drawer = "center"
        elif abs(dx) >= SWIPE_DISTANCE and abs(dx) > abs(dy):
            self.move_page(1 if dx < 0 else -1)
        elif tap:
            if y < GRID_TOP and start[1] < GRID_TOP:
                if x < 100:
                    self.face_until = time.ticks_add(now, 4200)
                else:
                    self.drawer = "center"
            else:
                slot = card_slot(x, y)
                if slot != card_slot(*start):
                    return
                if slot == TOTAL_SLOT:
                    self.select(TOTAL_VIEW)
                elif slot is not None:
                    index = self.page * GRID_PAGE + slot
                    if index < len(self.cards):
                        card = self.cards[index]
                        if not card.get("windows") and not card.get("balances") and y - card_origin(slot)[1] >= 125:
                            self.request_sync()
                        else:
                            self.select(card["id"])
        else:
            return
        self.dirty = True


def inward(start, dx, dy):
    return abs(dx) > abs(dy) * 1.5 and ((start[0] <= 32 and dx >= 38) or (start[0] >= 448 and dx <= -38))


PANEL_SYMBOLS = {
    "\u00b7": "/", "\u2022": "/", "\u3002": ".", "\uff0c": ",", "\uff1a": ":",
    "\uff08": "(", "\uff09": ")", "\u00a0": " ", "\u202f": " ", "\u3000": " ",
    "\u2014": "--", "\u2013": "-", "\u2212": "-", "\u2026": "...", "\uff05": "%",
    "\u00a5": "CNY ", "\uffe5": "CNY ", "\u20ac": "EUR ", "\u00a3": "GBP ",
    "\u20a9": "KRW ", "\u20b9": "INR ", "\n": " ", "\r": " ", "\t": " ",
}


def font_runs(value):
    if any(char in PANEL_SYMBOLS for char in value):
        value = "".join(PANEL_SYMBOLS.get(char, char) for char in value)
    start = 0
    for i, char in enumerate(value):
        latin = ord(char) < 128
        if i and latin != previous:
            yield value[start:i], previous
            start = i
        previous = latin
    if value:
        yield value[start:], previous


def typeset(lcd, value, size, x=None, y=0):
    width = 0
    fonts = M5.Lcd.FONTS
    for run, latin in font_runs(value):
        if latin:
            lcd.setFont(getattr(fonts, "Montserrat%d" % size))
            lcd.setTextSize(1)
        else:
            lcd.setFont(fonts.AlibabaPuHuiTiCN24)
            lcd.setTextSize(1)
            # Full-width Han glyphs advance 24 pixels. The firmware's missing glyph advances 16.
            if lcd.textWidth(run) != 24 * len(run):
                run = "".join(c if lcd.textWidth(c) == 24 else "?" for c in run)
            lcd.setTextSize(size / 24)
        if x is not None:
            lcd.drawString(run, x + width, y)
        width += lcd.textWidth(run)
    lcd.setTextSize(1)
    return width


def text(lcd, value, x, y, width, color=CREAM, align_right=False, background=BACKGROUND, size=24):
    value = str(value)
    measured = typeset(lcd, value, size)
    if measured > width:
        low, high = 0, len(value)
        while low < high:
            mid = (low + high + 1) // 2
            if typeset(lcd, value[:mid] + "...", size) <= width:
                low = mid
            else:
                high = mid - 1
        value = value[:low] + "..."
        measured = typeset(lcd, value, size)
    lcd.setTextColor(color, background)
    typeset(lcd, value, size, x + width - measured if align_right else x, y)


REST_POSE = (0, 0, 1, 0, 0, "idle")
BLINK_POSE = (0, 0, 0, 0, 0, "idle")
BLUSH = {"peek-left": PEACH, "peek-right": PEACH, "nod": AMBER, "tilt": LILAC,
         "sleepy": 0xC2A3CA, "bounce": 0xFFA78E, "idle": PEACH}
SHELL = 0xDDD1EB
VISOR = 0x382B48


def draw_shell(lcd, large):
    if large:
        lcd.fillRoundRect(152, 392, 58, 20, 10, LILAC)
        lcd.fillRoundRect(270, 392, 58, 20, 10, LILAC)
        lcd.fillRoundRect(147, 305, 186, 91, 35, SHELL)
        lcd.fillRoundRect(176, 332, 128, 42, 17, LILAC)
        for x in (215, 231, 247):
            lcd.fillRoundRect(x, 348, 9, 10, 4, VISOR)
        lcd.fillRoundRect(280, 68, 7, 33, 3, LILAC)
        lcd.fillCircle(283, 66, 10, MINT)
        lcd.fillRoundRect(45, 171, 37, 76, 16, LILAC)
        lcd.fillRoundRect(398, 171, 37, 76, 16, LILAC)
        lcd.fillRoundRect(61, 91, 358, 234, 55, SHELL)
        lcd.fillRoundRect(76, 109, 328, 191, 46, VISOR)
        lcd.fillRoundRect(213, 308, 54, 6, 3, LILAC)
    else:
        lcd.fillRoundRect(414, 47, 35, 12, 6, LILAC)
        lcd.fillRoundRect(398, 23, 7, 17, 3, LILAC)
        lcd.fillRoundRect(459, 23, 7, 17, 3, LILAC)
        lcd.fillRect(444, 5, 3, 8, LILAC)
        lcd.fillCircle(445, 5, 3, MINT)
        lcd.fillRoundRect(402, 10, 60, 42, 12, SHELL)
        lcd.fillRoundRect(406, 14, 52, 32, 9, VISOR)


def face_frame(pose, large):
    gaze_x, gaze_y, openness, yaw, pitch, mood = pose
    if large:
        return (round(22 * gaze_x), round(13 * gaze_y), max(3, round(40 * openness)),
                round(yaw / 3), round(pitch / 2), mood)
    return (round(4 * gaze_x), round(2 * gaze_y), max(2, round(12 * openness)),
            round(yaw / 8), round(pitch / 7), mood)


def draw_face(lcd, frame, large):
    gaze_x, gaze_y, eye_h, drift_x, drift_y, mood = frame
    blush = BLUSH.get(mood, PEACH)
    if large:
        lcd.fillRect(90, 155, 300, 127, VISOR)
        cx, cy = 240 + drift_x, 200 + drift_y
        eye_w, gap = 76, 83
        mouth_y = cy + 60
    else:
        lcd.fillRoundRect(406, 14, 52, 32, 9, VISOR)
        cx, cy = 432 + drift_x, 26 + drift_y
        eye_w, gap = 11, 11
        mouth_y = cy + 11
    for side in (-1, 1):
        ex = cx + side * gap
        lift = (5 if large else 2) * side if mood == "tilt" else 0
        eyelid = cy + lift
        lcd.fillRoundRect(ex - eye_w // 2, eyelid - eye_h // 2, eye_w, eye_h,
                          min(eye_w // 2, eye_h // 2), CREAM)
        if eye_h >= (14 if large else 6):
            pupil_r = min(11 if large else 3, (eye_h - 2) // 2)
            py = min(max(gaze_y, pupil_r - eye_h // 2), eye_h // 2 - pupil_r)
            lcd.fillCircle(ex + gaze_x, eyelid + py, pupil_r, VISOR)
            if large and pupil_r >= 6:
                lcd.fillCircle(ex + gaze_x - 3, eyelid + py - 3, 2, CREAM)
        cheek_x = cx + side * (122 if large else 19)
        cheek_w, cheek_h = (29, 9) if large else (5, 3)
        lcd.fillRoundRect(cheek_x - cheek_w // 2, mouth_y - (17 if large else 4),
                          cheek_w, cheek_h, cheek_h // 2, blush)
    if mood in ("sleepy", "bounce"):
        radius = (10 if mood == "sleepy" else 14) if large else 3
        lcd.fillCircle(cx, mouth_y, radius, blush)
        if mood == "sleepy" and large:
            lcd.fillCircle(cx, mouth_y, 6, VISOR)
    else:
        width, height = (37, 16) if large else (9, 4)
        lcd.fillRoundRect(cx - width // 2, mouth_y - height // 2,
                          width, height, height // 2, CREAM)
        lcd.fillRect(cx - width // 2, mouth_y - height // 2, width, height // 2, VISOR)


def symbol(card):
    source = (card.get("provider") or card.get("name") or "").lower()
    for prefix, icon in (("cursor", "cursor"), ("codex", "gpt"), ("chatgpt", "gpt"),
                         ("deepseek", "deep"), ("kiro", "kiro"), ("ccmax", "cc")):
        if source.startswith(prefix):
            return icon
    return "agy" if is_antigravity(card) else "token"


def account_name(card, ui):
    name = display_name(card.get("name") or card.get("provider"))
    for key in ("kiroName", "ccName"):
        if name.lower().replace(" ", "") == ui[key].lower().replace(" ", ""):
            return ui[key]
    return name


def families(card, labels):
    groups = {}
    for item in card.get("windows", []):
        name = item.get("name") or labels["period"]
        parts = name.split("\u00b7", 1)
        family = parts[0].strip() if len(parts) == 2 else item.get("pool") or name
        period = parts[-1].strip()
        period = {"7 days": labels["sevenDays"], "5 hours": labels["fiveHours"]}.get(period, period)
        groups.setdefault(family, []).append((period, item))
    return list(groups.items())


def usage_tile(frame, usage, labels):
    x, y = card_origin(TOTAL_SLOT)
    frame.image("bg-daily", x, y)
    frame.image("i-token", x + 14, y + 13)
    frame.label("dailyHead", labels["detailUi"]["todayTitle"], x + 47, y + 26)
    if usage.get("tokens") is None:
        frame.label("dailyKey", labels["usageWaiting"], x + 14, y + 84)
        return
    frame.label("total", compact_tokens(usage["tokens"], labels), x + 14, y + 62)
    row = 0
    for key in ("cost", "requests", "cacheHitRate", "input", "output"):
        value = usage.get(key)
        if value is None or value < 0:
            continue
        if key == "cost":
            reading = usage_cost(value, usage.get("costCurrency") or "")
        elif key == "requests":
            reading = detail_view.number(value)
        elif key == "cacheHitRate":
            if value > 100:
                continue
            reading = ("%.2f" % value).rstrip("0").rstrip(".") + "%"
        else:
            reading = compact_tokens(value, labels, key == "output")
        center = y + 96 + round(row * 20.6)
        frame.label("dailyKey", labels["short_" + key], x + 14, center)
        frame.label("daily", reading, x + 211, center, True, 120)
        row += 1


def quota_tile(frame, x, y, card, desk):
    labels = desk.labels
    ui = labels["panel"]
    icon = symbol(card)
    windows = card.get("windows") or []
    balances = card.get("balances") or []
    saved = (card.get("readError") or desk.status != "live") and (windows or balances)
    frame.image("bg-" + (icon if icon in ("deep", "cc") else "plain"), x, y)
    frame.image("i-" + icon, x + 14, y + 13)
    frame.label("name", account_name(card, ui), x + 51, y + 28, limit=116 if saved else 162)
    if saved:
        frame.label("retry", ui["cached"], x + 211, y + 28, True)
    if not windows and not balances:
        frame.label("error", ui["failed"] if card.get("readError") else ui["unavailable"], x + 14, y + 78)
        if card.get("readError"):
            frame.label("muted", ui["unavailable"], x + 14, y + 110)
        frame.image("i-refresh", x + 14, y + 139)
        frame.label("retry", ui["syncing" if desk.syncing else "retry"], x + 42, y + 150)
    elif icon == "agy" and windows:
        for j, (title, entries) in enumerate(families(card, labels)[:2]):
            top = y + 65 + j * 72
            if j:
                frame.fb.hline(x + 14, top - 24, 197, panel.rgb(panel.EDGE))
            frame.label("group", title, x + 14, top, limit=197)
            for i, (period, item) in enumerate(entries[:2]):
                if i:
                    frame.fb.vline(x + 104, top + 22, 17, panel.rgb(panel.TRACK))
                frame.label("period", period, x + (111 if i else 14), top + 30)
                value = remaining(item)
                style = "low" if panel.low(value) else "value"
                frame.label(style, tile_percent(value) if value is not None else "--",
                            x + (211 if i else 99), top + 30, True)
    elif icon == "gpt" and len(windows) == 1:
        part = windows[0]
        value = remaining(part)
        frame.dial(x + 64, y + 102, value)
        frame.label("ring", tile_percent(value) if value is not None else "--", x + 64, y + 102, align=True)
        frame.label("week", ui["week"] if part.get("name") == "7 days" else part.get("name", ui["week"]),
                    x + 124, y + 87, limit=91)
        count = (card.get("resets") or {}).get("count")
        if count is not None:
            frame.label("muted", "%s %d %s" % (ui["resetLeft"], count, ui["times"]), x + 124, y + 119, limit=91)
        frame.image("i-clock", x + 28, y + 160)
        stamp = part.get("resetsAt")
        frame.label("muted", detail_time(stamp) + " " + labels["resetsAt"] if stamp else ui["noResetTime"],
                    x + 52, y + 169, limit=168)
    elif windows:
        for i, item in enumerate(windows[:4]):
            top = y + 58 + round(i * 35.5)
            value = remaining(item)
            frame.label("label", item.get("name") or labels["period"], x + 14, top, limit=136)
            frame.label("low" if panel.low(value) else "percent",
                        tile_percent(value) if value is not None else "--", x + 211, top, True)
            frame.bar(x + 14, top + 13, 197, 4, value, panel.LILAC)
    else:
        frame.label("muted", ui["wallet"], x + 14, y + 64)
        frame.label("balance", tile_balance(balances[0]), x + 14, y + 103, limit=198)
        for key, center in (("readAt", 147), ("lastServedAt", 173)):
            if card.get(key):
                frame.label("muted", labels[key], x + 14, y + center)
                stamp = detail_time(card[key]) if key == "lastServedAt" else short_time(card[key])[-5:]
                frame.label("stamp", stamp, x + 211, y + center, True)


def overview(desk, clock):
    if desk.page in desk.frames:
        return desk.frames[desk.page]
    frame = desk.surface(desk.page if desk.page < 2 else -1)
    frame.image("header", 0, 0)
    labels = desk.labels
    status = labels[desk.status]
    if desk.status == "live":
        frame.image("i-wifi", 315, 22)
    if desk.synced:
        frame.label("clock", desk.sync_time(), 463, 33, True)
    frame.label("normal", status, 399 if desk.synced else 463, 33, True)
    if not desk.cards:
        hint = {"loading": "wait", "config": "setup", "offline": "retry", "auth": "authHelp"}
        frame.label("normal", labels[hint.get(desk.status, "empty")], 240, 229, align=True)
    else:
        start = desk.page * GRID_PAGE
        for i, card in enumerate(desk.cards[start:start + GRID_PAGE]):
            x, y = card_origin(i)
            quota_tile(frame, x, y, card, desk)
        usage_tile(frame, current_usage(desk.total_usage, local_day(clock)), labels)
    if len(desk.frames) >= 2:
        desk.frames.clear()
    desk.frames[desk.page] = frame
    return frame


def model_detail(page, desk, card, clock):
    labels = desk.labels
    ui = labels["panel"]
    page.y = 0
    for index, (title, entries) in enumerate(families(card, labels)):
        key = "g%d" % index
        has_estimate = any(entry.get("holds") or entry.get("holdsWhy") for _, entry in entries)
        if index:
            page.rule()
        head = desk.surface(4 + index * 3, 47)
        head.model_heading(title, labels["detailUi"]["estimate"] if has_estimate else "", key in desk.opened)
        if has_estimate:
            page.targets.append((20, page.y, 460, page.y + 47, key))
        page.piece(head, 47)
        for sequence, (period, item) in enumerate(entries):
            value = remaining(item)
            percent = tile_percent(value) if value is not None else "--"
            used = labels["used"] + " " + tile_percent(item["used"]) if item.get("used") is not None else ""
            stamp = item.get("resetsAt")
            epoch = stamp_epoch(stamp)
            reset = ui["noResetTime"]
            if epoch is not None:
                reset = detail_time(stamp)
                if clock is not None:
                    for offset, label in ((0, "today"), (86400, "tomorrow")):
                        if local_day(epoch) == local_day(clock + offset):
                            reset = ui[label] + " " + short_time(stamp)[-5:]
                reset += " " + labels["resetsAt"]
            row = desk.surface(5 + index * 3 + sequence if sequence < 2 else -1, 67)
            row.model_row(ui, labels, period[0] + " " + period[1:] if period[0].isdigit() else period,
                          percent, used, reset, value)
            page.piece(row, 77)
        if has_estimate and key in desk.opened:
            for period, item in entries:
                page.note(period)
                estimate_rows(page, item, labels)
        page.gap(2)
    metadata(page, card, labels, desk.opened, False)


def scroll_detail(desk, lcd):
    if desk.viewport is None:
        desk.viewport = detail_view.canvas(lcd, detail_view.HEIGHT)
    desk.detail_page.present(desk.viewport, typeset, desk.scroll, lcd)


def render_detail(desk, lcd, clock, pose):
    labels = desk.labels
    ui = labels["detailUi"]
    index = desk.card_index()
    usage = desk.selected is TOTAL_VIEW
    card = None if usage else desk.cards[index]
    if usage and desk.detail_day != local_day(clock):
        desk.invalidate_detail()
        desk.detail_day = local_day(clock)
    if desk.detail_page is None:
        page = detail_view.Page(lambda value, size: typeset(lcd, value, size))
        if usage:
            rows = desk.usage_rows(clock)
            if rows:
                day_label, day = rows[0]
                page.pair(day_label, day)
                page.gap(4)
                page.rule()
                page.gap(6)
                for key, value in rows[1:]:
                    page.meta(key, value, MINT if key in (ui["tokens"], ui["estimatedCost"]) else CREAM)
            else:
                page.note(ui["noTotalUsage"])
        else:
            if is_antigravity(card) and card.get("windows") and desk.assets:
                model_detail(page, desk, card, clock)
            else:
                account_detail(page, card, labels, desk.opened)
        desk.detail_page = page
    page = desk.detail_page
    desk.scroll = min(desk.scroll, page.limit())
    scroll_detail(desk, lcd)
    if desk.assets:
        header = desk.surface(3, detail_view.TOP)
        title = ui["todayTitle"] if usage else account_name(card, labels["panel"])
        subtitle = "" if usage else page.caption or (card.get("plan") or "" if is_antigravity(card) else "")
        header.detail_title(title, "token" if usage else symbol(card), subtitle)
        header.render(lcd, text)
        desk.active_frame = header


def render(desk, lcd, blink, clock=None, pose=None):
    desk.active_frame = None
    if desk.face_until is not None:
        pose = pose or (BLINK_POSE if blink else REST_POSE)
        lcd.fillScreen(BACKGROUND)
        draw_shell(lcd, True)
        draw_face(lcd, face_frame(pose, True), True)
        return
    desk.move_page(0)
    if desk.drawer:
        frame = desk.surface(2)
        if desk.drawer == "center":
            frame.control(desk)
        else:
            frame.settings(desk)
    elif desk.selected is not None:
        render_detail(desk, lcd, clock, pose)
        return
    elif desk.work and desk.work.tasks:
        frame = desk.work.render(desk)
    else:
        frame = overview(desk, clock)
    frame.render(lcd, text)
    desk.active_frame = frame


class AccessError(Exception):
    pass


async def read_bridge(settings, path="/api/quotas"):
    host = settings["BRIDGE_HOST"]
    port = int(settings.get("BRIDGE_PORT", 8747))
    reader, writer = await asyncio.open_connection(host, port)
    try:
        request = ("GET %s HTTP/1.0\r\nHost: %s:%d\r\n"
                   "Authorization: Bearer %s\r\nConnection: close\r\n\r\n")
        writer.write((request % (path, host, port, settings["COMPANION_TOKEN"])).encode())
        await writer.drain()
        status = (await reader.readline()).split()
        if len(status) > 1 and status[1] in (b"401", b"403"):
            raise AccessError()
        if len(status) < 2 or status[1] != b"200":
            raise OSError("Bridge unavailable")
        length = 0
        for _ in range(40):
            line = await reader.readline()
            if line in (b"\r\n", b"\n"):
                break
            if not line:
                raise EOFError()
            if line.lower().startswith(b"content-length:"):
                length = int(line.split(b":", 1)[1].strip())
        if not 0 < length <= 512 * 1024:
            raise ValueError("Invalid content length")
        raw = await reader.readexactly(length)
        return json.loads(raw.decode("utf-8"))
    finally:
        writer.close()
        await writer.wait_closed()


def wifi_profile(settings):
    if settings.get("WIFI_SSID"):
        return settings["WIFI_SSID"], settings.get("WIFI_PASSWORD", "")
    try:
        import esp32
        stored = esp32.NVS("uiflow")
        if stored.get_str("net_mode") == "WIFI":
            ssid = stored.get_str("ssid0")
            if ssid:
                return ssid, stored.get_str("pswd0")
    except (ImportError, OSError):
        pass
    return None


async def sync(desk, settings):
    if not valid_settings(settings):
        desk.connection("config")
        return
    wlan = None
    profile = wifi_profile(settings)
    while True:
        if desk.wake:
            desk.wake.clear()
        try:
            if profile:
                if wlan is None:
                    interface = getattr(network, "STA_IF", None)
                    if interface is None:
                        interface = network.WLAN.IF_STA
                    wlan = network.WLAN(interface)
                if not wlan.isconnected():
                    wlan.active(True)
                    if wlan.status() != getattr(network, "STAT_CONNECTING", None):
                        wlan.connect(*profile)
                    for _ in range(24):
                        if wlan.isconnected():
                            break
                        await asyncio.sleep_ms(500)
                    if not wlan.isconnected():
                        wlan.disconnect()
                        raise OSError("Wi-Fi connection timed out")
            data = await asyncio.wait_for(read_bridge(settings), 35)
            while desk.interacting:
                await asyncio.sleep_ms(20)
            previous = desk.status
            desk.receive(data)
            if desk.status == "live" and previous != "live":
                print("Companion sync: %d accounts, daily usage %s" %
                      (len(desk.cards), bool(desk.total_usage)))
        except AccessError:
            desk.connection("auth")
        except (OSError, asyncio.TimeoutError, ValueError, TypeError, KeyError, EOFError):
            desk.connection("offline")
        if desk.syncing:
            desk.syncing = False
            ui = desk.labels["panel"]
            partial = any(c.get("readError") for c in desk.cards)
            desk.notice = ui["refreshFailed" if desk.status != "live" else "refreshPartial" if partial else "refreshDone"]
            desk.expiry = time.ticks_add(time.ticks_ms(), 3500)
        delay = SYNC_SECONDS if desk.status == "live" else 60
        if desk.wake is None:
            await asyncio.sleep(delay)
        else:
            desk.wake.clear()
            try:
                await asyncio.wait_for(desk.wake.wait(), delay)
            except asyncio.TimeoutError:
                pass


async def sync_work(desk, settings):
    if not valid_settings(settings):
        return
    known = None
    while True:
        try:
            payload = await asyncio.wait_for(read_bridge(settings, "/api/work"), 5)
            while desk.interacting:
                await asyncio.sleep_ms(30)
            if desk.work.receive(payload, time.ticks_ms()) and not desk.drawer and desk.selected is None:
                desk.dirty = True
            count = len(desk.work.tasks)
            if count != known:
                print("Companion work: %d tasks" % count)
                known = count
        except (AccessError, OSError, asyncio.TimeoutError, ValueError, TypeError, KeyError, EOFError):
            pass
        await asyncio.sleep(3)


async def main():
    from companion_motion import Motion
    from stackchan_body import StackChanBody
    from work import Chimes, Work

    M5.begin()
    lcd = M5.Lcd
    lcd.setRotation(0)
    lcd.setFont(lcd.FONTS.AlibabaPuHuiTiCN24)
    with open("/flash/zh-CN.json") as stream:
        desk = Desk(json.load(stream))
    settings = read_env("/flash/.env")
    import esp32
    desk.prefs = esp32.NVS("companion")
    lcd.fillScreen(BACKGROUND)
    draw_shell(lcd, True)
    draw_face(lcd, face_frame(REST_POSE, True), True)
    desk.assets = panel.load()
    desk.assets.update(panel.load("/flash/work.bin"))
    desk.work = Work(Chimes.restore(M5.Speaker, desk))
    desk.prepare()
    desk.wake = asyncio.Event()
    desk.level = desk.read("level", 70, 0, 100)
    desk.light_mode = desk.read("light", 0, 0, len(desk.labels["panel"]["lightModes"]) - 1)
    settings["BODY_YAW_CENTER"] = desk.read("center", settings.get("BODY_YAW_CENTER"), 340, 690)
    desk.screen = lcd
    lcd.setBrightness(backlight(desk.level))
    asyncio.create_task(sync(desk, settings))
    work_task = asyncio.create_task(sync_work(desk, settings))
    body = StackChanBody(settings)
    desk.body = body
    if body.lights:
        body.lights.mode = desk.light_mode
    now = time.ticks_ms()
    motion = Motion(now)
    motion.stroke(now, True)
    desk.face_until = time.ticks_add(now, 1800)
    threshold = gc.threshold()
    try:
        # UIFlow's 56 KiB threshold interrupts a drag several times per second.
        gc.collect()
        gc.threshold(min(4 * 1024 * 1024, gc.mem_free() // 4))
        await run_screen(desk, lcd, body, motion)
    finally:
        work_task.cancel()
        gc.threshold(threshold)
        body.close()
        desk.work.audio.close()


class TouchGesture:
    def __init__(self):
        self.start = None
        self.last = None
        self.axis = None
        self.missing = None
        self.guarded_until = None
        self.allow_tap = False
        self.cancelled = False
        self.pressed = False

    def read(self, touch, now):
        count = touch.getCount()
        self.pressed = bool(count and touch.getDetail()[4])
        if count > 1:
            self.cancelled = True
        if self.pressed:
            x, y = touch.getX(), touch.getY()
            if not (0 <= x < 480 and 0 <= y < 480):
                return None
            self.missing = None
            if self.start is None:
                self.start = (x, y)
                self.began = now
                self.axis = None
                self.allow_tap = self.guarded_until is None or time.ticks_diff(now, self.guarded_until) >= 0
                self.guarded_until = None
            self.last = (x, y)
            self.sampled = now
            dx, dy = abs(x - self.start[0]), abs(y - self.start[1])
            if max(dx, dy) > TAP_RADIUS:
                self.allow_tap = False
                if not self.axis:
                    self.axis = "x" if dx > dy else "y"
            return None
        if self.start is None:
            self.cancelled = False
            return None
        # Touch reports can contain a brief release between two points of one stroke.
        if self.missing is None:
            self.missing = now
        if time.ticks_diff(now, self.missing) < RELEASE_MS:
            return None
        duration = time.ticks_diff(self.sampled, self.began)
        self.allow_tap = self.allow_tap and 10 <= duration <= 550 and not self.cancelled
        gesture = (self.start, self.last)
        self.start = self.last = self.missing = None
        return gesture


class DetailScroll:
    def __init__(self):
        self.speed = 0
        self.coasting = False
        self.sampled = None

    def begin(self):
        self.speed = 0
        self.sampled = None
        self.coasting = False

    def drag(self, desk, touch, now):
        previous = desk.scroll
        if not desk.drag_detail(touch.start, touch.last):
            self.sampled = now
            return
        delta = desk.scroll - previous
        if not delta:
            return
        dt = time.ticks_diff(now, self.sampled) if self.sampled is not None else 0
        self.sampled = now
        if 4 <= dt <= 90:
            rate = delta * 1000 // dt
            self.speed = max(-1800, min(1800, rate))
        else:
            self.speed = 0

    def release(self, desk, now):
        if (desk.detail_page and self.sampled is not None and abs(self.speed) >= 600
                and time.ticks_diff(now, self.sampled) <= 94):
            self.coasting = True
            self.sampled = now

    def advance(self, desk, now):
        if not self.coasting:
            return
        if not desk.detail_page or desk.face_until is not None:
            self.begin()
            return
        dt = time.ticks_diff(now, self.sampled)
        if dt < 12:
            return
        self.sampled = now
        dt = min(dt, 45)
        limit = desk.detail_page.limit()
        desk.scroll = max(0, min(limit, desk.scroll + round(self.speed * dt / 1000)))
        self.speed = self.speed * (120 - dt) // 120
        if desk.scroll in (0, limit) or abs(self.speed) < 45:
            self.begin()


async def run_screen(desk, lcd, body, motion):
    touch = TouchGesture()
    scroll = DetailScroll()
    quiet_since = time.ticks_ms()
    heap_check = quiet_since
    free_after_gc = gc.mem_free()
    last_face = None
    peek = False
    next_face = time.ticks_ms()
    last_minute = None
    next_wifi = time.ticks_ms()
    last_day = None
    next_scroll = time.ticks_ms()
    next_lights = next_scroll
    while True:
        M5.update()
        now = time.ticks_ms()
        new_touch = touch.start is None
        gesture = touch.read(M5.Touch, now)
        if desk.work and not touch.start and desk.work.tick(now) and not desk.drawer and desk.selected is None:
            desk.dirty = True
        if new_touch and touch.start:
            if scroll.coasting:
                touch.allow_tap = False
            scroll.begin()
        if desk.drawer == "align" and time.ticks_diff(now, desk.align_until) >= 0:
            desk.back()
            if desk.drawer == "center":
                desk.feedback = "servoTimeout"
                desk.drawer = "result"
            desk.dirty = True
        if desk.expiry is not None and time.ticks_diff(now, desk.expiry) >= 0:
            desk.notice = ""
            desk.expiry = None
            desk.dirty = True
        if touch.start and touch.pressed and not touch.cancelled:
            if desk.drawer == "center" and touch.axis == "x":
                control = panel.slider_at(touch.start[1])
                if control == "brightness":
                    desk.brightness(touch.last[0])
                elif control == "volume":
                    desk.volume(touch.last[0])
            elif desk.selected is not None and touch.axis != "x":
                scroll.drag(desk, touch, now)
        if gesture:
            if touch.cancelled:
                if desk.volume_drag is not None:
                    desk.volume_drag = None
                    desk.dirty = True
                desk.drag_origin = None
                touch.cancelled = False
                scroll.begin()
            else:
                was_expanded = desk.face_until is not None
                page = desk.page
                work_page = desk.work.page if desk.work else 0
                dragging = desk.drag_origin is not None
                desk.gesture(gesture[0], gesture[1], now, touch.allow_tap)
                if dragging:
                    scroll.release(desk, now)
                if desk.page != page or (desk.work and desk.work.page != work_page):
                    touch.guarded_until = time.ticks_add(now, AFTER_SWIPE_MS)
                if not was_expanded and desk.face_until is not None:
                    motion.pet(now)
        scroll.advance(desk, now)
        desk.interacting = touch.start is not None or scroll.coasting
        if not desk.dirty and desk.face_until is None and desk.detail_page and desk.detail_page.offset != desk.scroll:
            scroll_detail(desk, lcd)
        if desk.drawer == "center" and time.ticks_diff(now, next_wifi) >= 0:
            try:
                connected = network.WLAN(network.STA_IF).isconnected()
            except (OSError, AttributeError):
                connected = desk.status == "live"
            if desk.connected != connected:
                desk.connected = connected
                desk.dirty = True
            next_wifi = time.ticks_add(now, 2000)
        contact = body.poll_touch(now) if desk.drawer in ("", "light") else None
        if not desk.drawer and contact in ("press", "swipe-forward", "swipe-backward"):
            if contact == "press":
                motion.pet(now)
            else:
                motion.stroke(now, contact == "swipe-forward")
            if desk.face_until is None:
                desk.dirty = True
            desk.face_until = time.ticks_add(now, 4200)
        if desk.face_until is not None and time.ticks_diff(now, desk.face_until) >= 0:
            desk.face_until = None
            desk.dirty = True
        pose = motion.update(now)
        body.update(pose[3], pose[4], now)
        large = desk.face_until is not None
        clock = desk.clock_now(now)
        minute = clock // 60 if clock is not None else None
        if minute != last_minute:
            day = local_day(clock)
            if last_day is not None and last_day != day:
                desk.frames.clear()
                desk.invalidate_detail()
                desk.dirty = True
            last_day = day
        if desk.dirty:
            render(desk, lcd, False, clock, pose)
            peek = False
            last_face = face_frame(pose, large)
            desk.dirty = False
        else:
            if desk.drawer == "light" and time.ticks_diff(now, next_lights) >= 0:
                frame = desk.active_frame
                if frame.light_dots(body.lights.frame):
                    panel.paint(lcd, memoryview(frame.pixels)[24 * 960:44 * 960], 24, 20)
                next_lights = time.ticks_add(now, 80)
            if large and time.ticks_diff(now, next_face) >= 0:
                current_face = face_frame(pose, large)
                if current_face != last_face:
                    draw_face(lcd, current_face, True)
                    last_face = current_face
                next_face = time.ticks_add(now, 60)
            if desk.active_frame and not desk.drawer and desk.selected is None:
                if desk.work and desk.work.tasks:
                    desk.work.timers(desk.active_frame, lcd, now)
                blink = pose[2] < 0.5
                if peek != blink and not (desk.work and desk.work.detail):
                    desk.active_frame.mascot(lcd, 2 if blink else 0)
                    peek = blink
            if desk.active_frame and desk.active_frame.moving and time.ticks_diff(now, next_scroll) >= 0:
                desk.active_frame.scroll(lcd, now)
                next_scroll = time.ticks_add(now, 60)
        last_minute = minute
        if desk.interacting or large or motion.index is not None or desk.drawer == "align":
            quiet_since = now
        elif time.ticks_diff(now, quiet_since) > 1500 and time.ticks_diff(now, heap_check) > 4000:
            heap_check = now
            if free_after_gc - gc.mem_free() > 1536 * 1024:
                gc.collect()
                free_after_gc = gc.mem_free()
        elapsed = time.ticks_diff(time.ticks_ms(), now)
        await asyncio.sleep_ms(max(0, (6 if desk.interacting else 10) - elapsed))


if __name__ == "__main__":
    asyncio.run(main())
