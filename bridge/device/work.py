import time

try:
    import panel
except ImportError:
    from . import panel


ACTIVE = ("running", "waiting")
STATES = ACTIVE + ("done", "failed", "stopped")
STYLES = {"running": "taskRun", "waiting": "taskWait", "failed": "taskFail",
          "done": "taskDone", "stopped": "taskDone"}
TONES = {"waiting": (0x49332C, 0xAE754A), "failed": (0x482938, 0xAA5969)}
RETURN_MS = 3000
DEFAULT_VOLUME = 80


def duration(seconds):
    minutes = seconds // 60
    clock = "%02d:%02d" % (minutes % 60, seconds % 60)
    return ("%d:" % (minutes // 60) if minutes >= 60 else "") + clock


def box(count, slot):
    if count == 1:
        return 10, 66, 460, 404
    if count == 2:
        return 10, 66 + slot * 207, 460, 197
    return 10 + slot % 2 * 235, 66 + slot // 2 * 207, 460 if count == 3 and slot == 2 else 225, 197


class Chimes:
    def __init__(self, speaker, muted=False, volume=DEFAULT_VOLUME):
        self.speaker = speaker
        self.muted = muted
        self.volume = volume
        self.clips = {}
        self.ready = False

    @classmethod
    def restore(cls, speaker, desk):
        # A negative setting remembers the previous audible level while muted.
        saved = desk.read("volume", 0, -100, 100)
        if not saved:
            return cls(speaker, bool(desk.read("mute", 0, 0, 1)))
        return cls(speaker, saved < 0, abs(saved))

    def adjust(self, desk, percent, preview=False):
        percent = max(0, min(100, percent))
        saved = percent or -self.volume
        if saved != (-self.volume if self.muted else self.volume):
            if not desk.save("volume", saved):
                desk.drawer = "error"
                return
            self.volume = abs(saved)
            self.muted = saved < 0
        if self.muted:
            self.close()
        elif preview:
            if self.ready and self.speaker.isPlaying():
                self.speaker.stop()
            self.play("finished")
        else:
            self.prepare()

    def gain(self):
        return (self.volume * 255 + 50) // 100

    def prepare(self):
        if self.muted or self.ready:
            return
        try:
            if self.speaker.begin():
                self.speaker.setPA(True)
                self.speaker.setAllChannelVolume(255)
                self.speaker.setVolume(self.gain())
                self.ready = True
        except (OSError, AttributeError, ValueError, RuntimeError):
            print("Companion speaker unavailable")

    def play(self, name):
        if self.muted or name not in ("failed", "waiting", "finished"):
            return
        self.prepare()
        if not self.ready:
            return
        try:
            if name not in self.clips:
                with open("/flash/" + name + ".wav", "rb") as stream:
                    self.clips[name] = stream.read()
            self.speaker.setPA(True)
            self.speaker.setVolume(self.gain())
            accepted = self.speaker.playWav(self.clips[name])
            if accepted is False:
                self.speaker.tone({"finished": 1175, "waiting": 830, "failed": 370}[name], 270)
            print("Companion sound:", name, self.speaker.getVolume(), self.speaker.isPlaying())
        except (OSError, AttributeError, ValueError, RuntimeError):
            print("Companion audio unavailable")

    def close(self):
        if self.ready:
            self.speaker.stop()
            self.speaker.end()
            self.ready = False


class Work:
    def __init__(self, audio):
        self.audio = audio
        self.tasks = []
        self.detail = None
        self.page = 0
        self.last = None
        self.stale = False
        self.until = None
        self.seen = {}
        self.completed = set()
        self.server_time = None
        self.second = -1

    def reset(self):
        self.tasks = []
        self.detail = None
        self.page = 0
        self.until = None
        self.stale = False

    def receive(self, payload, now):
        rows = payload["tasks"]
        if not isinstance(rows, list) or any(t["state"] not in STATES or len(t["lines"]) != 2
                                             or not isinstance(t["events"], list) for t in rows):
            raise ValueError("Invalid task snapshot")
        if any(t["icon"] in payload.get("unavailable", ()) for t in self.tasks):
            raise ValueError("Incomplete task snapshot")
        states = {t["id"]: t["state"] for t in rows}
        fresh = self.last is not None and not self.stale and time.ticks_diff(now, self.last) < 10000
        redraw = self.stale or len(rows) != len(self.tasks) or any(
            old["id"] != new["id"] or old["state"] != new["state"] or old["lines"] != new["lines"]
            or old["project"] != new["project"] or (self.detail and old["events"] != new["events"])
            for old, new in zip(self.tasks, rows))
        running = any(t["state"] in ACTIVE for t in rows)
        changed = [t["state"] for t in rows if self.seen.get(t["id"]) != t["state"]]
        # A short turn can finish and be replaced by another before the next poll.
        completed = set((key, stamp) for key, stamp in payload.get("completed", ()))
        for task in rows:
            if task["state"] == "done":
                completed.add((task["id"], task["updated"]))
        finished = any(
            (key, stamp) not in self.completed and
            (self.seen.get(key) in ACTIVE or
             (key not in self.seen and self.server_time is not None and stamp >= self.server_time))
            for key, stamp in completed)
        self.completed = completed
        self.server_time = payload.get("now")
        self.last = now
        self.stale = False
        self.seen = states
        if not self.tasks and not running and not (fresh and ("failed" in changed or finished)):
            return False
        if running:
            self.audio.prepare()
        if fresh:
            if "failed" in changed:
                self.audio.play("failed")
            elif "waiting" in changed:
                self.audio.play("waiting")
            elif finished:
                self.audio.play("finished")
        if running:
            self.until = None
        elif self.until is None:
            self.until = time.ticks_add(now, RETURN_MS)
        if rows:
            self.tasks = rows
        if self.detail not in states:
            self.detail = None
        self.page = min(self.page, max(0, (len(self.tasks) - 1) // 4))
        self.second = 0 if redraw else -1
        return redraw

    def tick(self, now):
        if not self.tasks:
            return False
        age = time.ticks_diff(now, self.last)
        if (self.until is not None and time.ticks_diff(now, self.until) >= 0) or age > 45000:
            self.reset()
            return True
        if age > 10000 and not self.stale:
            self.stale = True
            return True
        return False

    def elapsed(self, item):
        active = item["state"] in ACTIVE and not self.stale
        return duration(item["seconds"] + (max(0, self.second) if active else 0))

    def visible(self):
        return self.tasks[self.page * 4:self.page * 4 + 4]

    def gesture(self, desk, start, end, tap, inward, now):
        x, y = end
        dx, dy = x - start[0], y - start[1]
        if self.detail:
            if inward or (tap and y < 68 and x < 68):
                self.detail = None
            return
        if start[1] < 66 and dy >= 40 and dy > abs(dx):
            desk.drawer = "center"
        elif abs(dx) >= 32 and abs(dx) > abs(dy):
            self.page = (self.page + (1 if dx < 0 else -1)) % ((len(self.tasks) + 3) // 4)
        elif tap and y < 66:
            if x < 100:
                desk.face_until = time.ticks_add(now, 4200)
            elif x >= 412:
                self.audio.adjust(desk, self.audio.volume if self.audio.muted else 0)
            elif x >= 290 and len(self.tasks) > 4:
                self.page = (self.page + 1) % ((len(self.tasks) + 3) // 4)
            else:
                desk.drawer = "center"
        elif tap:
            rows = self.visible()
            for index, task in enumerate(rows):
                left, top, w, h = box(len(rows), index)
                if left <= x < left + w and top <= y < top + h:
                    self.detail = task["id"]
                    break

    def footer(self, f, ui, task, left, right, center):
        state = task["state"]
        f.image("i-" + ("clock" if state == "stopped" else state), left, center - 10)
        f.label(STYLES[state], ui[state], left + 27, center)
        f.label("taskTime", self.elapsed(task), right, center, True)

    def timers(self, f, lcd, now):
        second = time.ticks_diff(now, self.last) // 1000
        if self.stale or self.second == second or self.until is not None:
            return
        self.second = second
        rows = self.visible()
        for i, task in enumerate(rows):
            if task["state"] not in ACTIVE or self.detail and task["id"] != self.detail:
                continue
            x, y, w, h = box(len(rows), i)
            right = 460 if self.detail else x + w - 15
            center = 99 if self.detail else y + (210 if h > 200 else 170)
            bg = panel.NIGHT if self.detail else TONES.get(task["state"], (0x242840, 0))[0]
            f.fb.fill_rect(right - 90, center - 12, 92, 24, panel.rgb(bg))
            f.label("taskTime", self.elapsed(task), right, center, True)
            panel.paint(lcd, memoryview(f.pixels)[(center - 12) * 960:(center + 12) * 960], center - 12, 24)

    def history(self, f, events, y, limit):
        for event in reversed(events[-limit:]):
            minutes = int(event[0]) // 60 + 480
            clock = "%02d:%02d" % (minutes // 60 % 24, minutes % 60)
            f.fb.hline(24, y, 432, panel.rgb(panel.EDGE))
            f.label("taskTime", clock, 26, y + 24)
            f.label("task", event[1], 110, y + 24, limit=335)
            y += 48

    def render(self, desk):
        f = desk.surface(2)
        ui = desk.labels["work"]
        if self.detail:
            for item in self.tasks:
                if item["id"] == self.detail:
                    f.detail_title(item["agent"], item["icon"], "")
                    f.label("taskProject", item["project"], 460, 34, True, 160)
                    self.footer(f, ui, item, 20, 460, 99)
                    f.label("task", ui["steps"], 22, 140)
                    self.history(f, item["events"], 160, 6)
                    return f
        f.image("work-header", 0, 0)
        count = len(self.tasks)
        caption = ("%d / %d" % (self.page + 1, (count + 3) // 4)) if count > 4 else str(count) + " " + ui["total"]
        f.label("taskCount", ui["offline"] if self.stale else caption, 397, 33, True)
        f.image("i-silent" if self.audio.muted else "i-speaker", 434, 20)
        rows = self.visible()
        for i, item in enumerate(rows):
            x, y, w, h = box(len(rows), i)
            fill, edge = TONES.get(item["state"], (0x242840, panel.EDGE))
            border = 2 if item["state"] in TONES else 1
            panel.stroke(f.fb, x, y, w, h, panel.rgb(edge), 24)
            panel.stroke(f.fb, x + border, y + border, w - 2 * border, h - 2 * border, panel.rgb(fill), 24 - border)
            f.image("i-" + item["icon"], x + 15, y + 14)
            f.label("name", item["agent"], x + 52, y + 28, limit=w - 64)
            f.label("taskProject", item["project"] or ui["single"], x + 15, y + 59, limit=w - 32)
            for j in range(2):
                center = (109 + j * 38) if h > 200 else (94 + j * 31)
                f.label("taskLarge" if w > 225 else "task", item["lines"][j], x + 15, y + center, limit=w - 30)
            self.footer(f, ui, item, x + 15, x + w - 15, y + (210 if h > 200 else 170))
            if h > 200:
                self.history(f, item["events"][:-2], y + 239, 3)
        return f
