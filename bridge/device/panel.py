import json
import math
import time


WIDTH = 480
HEIGHT = 480
KEY = 0xF81F
NIGHT = 0x111329
TEXT = 0xF9F9FF
MINT = 0x7DEFC3
AMBER = 0xFFBD73
TRACK = 0x444966
EDGE = 0x3A405F
LILAC = 0xCDBDFF
BRIGHTNESS_TOP = 318
VOLUME_TOP = 386
SLIDER_HEIGHT = 58


def slider_value(x):
    return min(100, max(0, round((x - 16) * 100 / 448)))


def slider_at(y):
    if BRIGHTNESS_TOP - 4 <= y <= BRIGHTNESS_TOP + SLIDER_HEIGHT + 4:
        return "brightness"
    if VOLUME_TOP - 4 <= y < VOLUME_TOP + SLIDER_HEIGHT:
        return "volume"
    return None


def rgb(color):
    return ((color >> 8) & 0xf800) | ((color >> 5) & 0x7e0) | ((color >> 3) & 31)


def load(path="/flash/panel.bin"):
    import deflate
    import framebuf

    with open(path, "rb") as stream:
        entries = json.loads(stream.readline())
        total = sum(2 * item[1] * item[2] for item in entries)
        data = bytearray(total)
        with deflate.DeflateIO(stream, deflate.ZLIB, 12) as reader:
            if reader.readinto(data) != total:
                raise ValueError("Incomplete display assets")
    start = 0
    assets = {}
    view = memoryview(data)
    for name, w, h, advance in entries:
        end = start + w * h * 2
        assets[name] = (framebuf.FrameBuffer(view[start:end], w, h, framebuf.RGB565), advance, h)
        start = end
    return assets


def paint(lcd, pixels, y=0, height=HEIGHT):
    lcd.drawRawBuf(pixels, 0, y, WIDTH, height, WIDTH * height, True)


def low(value):
    return value is not None and int(value + 0.5) <= 30


def stroke(fb, x, y, width, height, color, radius=None):
    if radius is None:
        radius = height // 2
    if width < height:
        fb.fill_rect(x, y, width, height, color)
        return
    fb.fill_rect(x + radius, y, width - radius * 2, height, color)
    if height > 2 * radius:
        fb.fill_rect(x, y + radius, width, height - radius * 2, color)
    for row in range(radius):
        pad = radius - round(math.sqrt(radius * radius - (row - radius + 0.5) ** 2))
        fb.hline(x + pad, y + row, width - pad * 2, color)
        fb.hline(x + pad, y + height - row - 1, width - pad * 2, color)


class Frame:
    def __init__(self, assets, height=HEIGHT, pixels=None):
        import framebuf
        self.assets = assets
        self.pixels = pixels if pixels is not None else bytearray(WIDTH * height * 2)
        self.fb = framebuf.FrameBuffer(self.pixels, WIDTH, height, framebuf.RGB565)
        self.clear()

    def clear(self):
        self.fb.fill(rgb(NIGHT))
        self.moving = []
        self.native = []

    def mascot(self, lcd, shift):
        import framebuf
        if not hasattr(self, "peek"):
            self.peek = bytearray(96 * 66 * 2)
        crop = framebuf.FrameBuffer(self.peek, 96, 66, framebuf.RGB565)
        crop.fill(rgb(NIGHT))
        crop.blit(self.assets["header"][0], 0, shift, KEY)
        lcd.drawRawBuf(self.peek, 0, 0, 96, 66, 96 * 66, True)

    def image(self, name, x, y):
        self.fb.blit(self.assets[name][0], x, y, KEY)

    def label(self, style, text, x, center, right=False, limit=0, align=False):
        text = str(text)
        glyphs = []
        width = 0
        for ch in text:
            item = self.assets.get(style + ":" + ch)
            if not item:
                self.native.append((text, x, center, right, limit))
                return
            glyphs.append(item)
            width += item[1]
        width = (width + 50) // 100
        if limit and width > limit:
            if right or align:
                self.native.append((text, x, center, right, limit))
                return
            self.moving.append((style, text, x, center, limit, width, self.fb.pixel(x, center)))
        pen = (x - (width if right else width // 2 if align else 0)) * 100
        for glyph, delta, height in glyphs:
            if limit and width > limit and pen + delta > (x + limit) * 100:
                break
            self.fb.blit(glyph, (pen + 50) // 100, center - height // 2, KEY)
            pen += delta

    def bar(self, x, y, w, h, value, tone=MINT):
        stroke(self.fb, x, y, w, h, rgb(TRACK))
        if value is not None and value > 0:
            size = max(1, round(w * min(100, value) / 100))
            stroke(self.fb, x, y, size, h, rgb(AMBER if low(value) else tone))

    def dial(self, x, y, value):
        self.image("arc-" + str(min(100, max(0, int((value or 0) + 0.5)))), x - 50, y - 50)

    def control(self, desk):
        ui = desk.labels["panel"]
        self.image("center", 0, 0)
        self.label("blue", ui["connected" if desk.connected else "disconnected"], 33, 160)
        status = desk.notice or (ui["syncing"] if desk.syncing else "")
        if not status:
            status = desk.labels["stale"] + " " + desk.sync_time() if desk.synced else ui["disconnected"]
        self.label("green", status, 263, 160)
        self.label("muted", ui["align"], 33, 284)
        self.label("muted", ui["lightModes"][desk.light_mode], 263, 284)
        self.slider(desk.level, ui["brightness"])
        level = desk.volume_drag
        if level is None:
            level = desk.work.audio.volume if desk.work and not desk.work.audio.muted else 0
        self.slider(level, ui["volume"], True)

    def paint_slider(self, lcd, top):
        pixels = memoryview(self.pixels)[top * 960:(top + SLIDER_HEIGHT) * 960]
        paint(lcd, pixels, top, SLIDER_HEIGHT)

    def slider(self, level, title, volume=False):
        top = VOLUME_TOP if volume else BRIGHTNESS_TOP
        h = SLIDER_HEIGHT
        radius = h // 2
        cy = top + radius
        fill = rgb(LILAC if volume else 0xFFDDA1)
        style = "volume" if volume else "slider"
        width = round(448 * level / 100)
        self.fb.fill_rect(16, top, 448, h, rgb(NIGHT))
        stroke(self.fb, 16, top, 448, h, rgb(0x242840))
        if level:
            if level < 36:
                stroke(self.fb, 16, top, 180, h, rgb(0xADB4C8))
                for i in range(60):
                    r = 173 - 137 * i // 59
                    g = 180 - 140 * i // 59
                    b = 200 - 136 * i // 59
                    self.fb.vline(160 + i, top, h, rgb((r << 16) | (g << 8) | b))
            if width < h:
                for row in range(radius):
                    pad = radius - round(math.sqrt(radius ** 2 - (radius - .5 - row) ** 2))
                    if pad < width:
                        self.fb.hline(16 + pad, top + row, width - pad, fill)
                        self.fb.hline(16 + pad, top + h - 1 - row, width - pad, fill)
            else:
                stroke(self.fb, 16, top, width, h, fill)
        if volume:
            self.image("volume-on" if level else "volume-off", 35, cy - 14)
        else:
            ink = rgb(0x000000 if level else TEXT)
            self.fb.ellipse(50, cy, 5, 5, ink)
            self.fb.ellipse(50, cy, 6, 6, ink)
            for n in range(8):
                dx, dy = math.cos(n * math.pi / 4), math.sin(n * math.pi / 4)
                for i in (0, 1):
                    self.fb.line(50 + round(dx * 9 - dy * i), cy + round(dy * 9 + dx * i),
                                 50 + round(dx * 13 - dy * i), cy + round(dy * 13 + dx * i), ink)
        self.label(style if level else "light", title, 75, cy)
        value = str(level) + "%"
        self.label(style if level >= 97 else "light", value, 442, cy, True)
        if 80 <= level < 97:
            # Clip the dark digits to the filled part of the track.
            import framebuf
            full = self.fb
            self.fb = framebuf.FrameBuffer(self.pixels, 16 + width, HEIGHT, framebuf.RGB565, WIDTH)
            try:
                self.label(style, value, 442, cy, True)
            finally:
                self.fb = full

    def model_row(self, ui, labels, period, percent, used, reset, value):
        self.label("range", period, 20, 14)
        self.label("note", labels["remaining"], 380, 14, True)
        self.label("warning" if low(value) else "remaining", percent, 460, 14, True)
        self.bar(20, 32, 440, 6, value)
        self.label("note", used, 20, 54)
        self.label("note", reset, 460, 54, True)

    def model_heading(self, title, label, opened):
        self.label("detail", title, 20, 24, limit=275)
        if label:
            self.label("more", label, 438, 24, True)
            self.image("i-down", 441, 14)
            if opened:
                self.fb.fill_rect(441, 14, 19, 19, rgb(NIGHT))
                self.fb.line(445, 26, 450, 21, rgb(LILAC))
                self.fb.line(450, 21, 455, 26, rgb(LILAC))

    def detail_title(self, name, icon, subtitle):
        self.image("i-back", 14, 20)
        self.image("i-" + icon, 57, 19)
        self.label("detail", name, 94, 34, limit=200 if subtitle else 360)
        if subtitle:
            self.label("normal", subtitle, 466, 34, True, 164)
        self.fb.hline(0, 67, WIDTH, rgb(EDGE))

    def scroll(self, lcd, now):
        import framebuf
        for style, value, x, center, limit, width, bg in self.moving:
            distance = width - limit
            half = distance * 45 + 1050
            phase = time.ticks_diff(now, self.started) % (half * 2)
            offset = max(0, min(distance, (min(phase, half * 2 - phase) - 525) // 45))
            h = self.assets[style + ":" + value[0]][2]
            raw = bytearray(limit * h * 2)
            strip = framebuf.FrameBuffer(raw, limit, h, framebuf.RGB565)
            strip.fill(bg)
            pen = -offset * 100
            for ch in value:
                glyph, delta, _ = self.assets[style + ":" + ch]
                strip.blit(glyph, (pen + 50) // 100, 0, KEY)
                pen += delta
            lcd.drawRawBuf(raw, x, center - h // 2, limit, h, limit * h, True)

    def choice(self, name, top, active=False):
        stroke(self.fb, 20, top, 440, 62, rgb(0x383553 if active else 0x252942))
        self.label("normal", name, 240, top + 31, align=True)
        if active:
            self.fb.ellipse(54, top + 31, 6, 6, rgb(MINT), True)

    def light_dots(self, pixels):
        if self.last_lights == pixels:
            return False
        self.last_lights = bytes(pixels)
        for i in range(12):
            color = pixels[2 * i] | (pixels[2 * i + 1] << 8)
            x = 238 + 18 * i + (12 if i >= 6 else 0)
            self.fb.ellipse(x, 34, 7, 7, rgb(EDGE), True)
            self.fb.ellipse(x, 34, 6, 6, color or rgb(NIGHT), True)
        return True

    def light_picker(self, desk, ui):
        lights = desk.body.lights
        ice = rgb(0x94F1D2)
        surface = rgb(0x242840)
        self.last_lights = None
        self.light_dots(lights.frame)
        stroke(self.fb, 16, 78, 448, 48, surface)
        for i, name in enumerate(ui["lightGroups"]):
            x = 16 + i * 150
            selected = i == desk.light_group
            if selected:
                stroke(self.fb, x, 78, 148, 48, ice)
            self.label("apply" if selected else "effect", name, x + 74, 102, align=True)
        for i, mode in enumerate(lights.groups[desk.light_group]):
            x, y = 16 + 230 * (i % 2), 138 + 82 * (i // 2)
            selected = mode == desk.light_preview
            stroke(self.fb, x, y, 218, 72, ice if selected else surface, 17)
            if selected:
                stroke(self.fb, x + 2, y + 2, 214, 68, rgb(0x263E4B), 15)
                for offset in range(3):
                    self.fb.line(x + 182, y + 22 + offset, x + 187, y + 27 + offset, ice)
                    self.fb.line(x + 187, y + 27 + offset, x + 198, y + 16 + offset, ice)
            self.label("effect", ui["lightModes"][mode], x + 18, y + 24)
            palette = lights.colors[mode]
            for j in range(6):
                stroke(self.fb, x + 18 + 31 * j, y + 46, 26, 10, rgb(palette[j % len(palette)]))
        stroke(self.fb, 16, 392, 120, 66, surface)
        self.label("effect", ui["cancel"], 76, 425, align=True)
        stroke(self.fb, 148, 392, 316, 66, ice)
        caption = ui["applyLight"] + "  " + ui["lightModes"][desk.light_preview]
        self.label("apply", caption, 306, 425, align=True)

    def settings(self, desk):
        ui = desk.labels["panel"]
        state = desk.drawer
        title, icon = {"wifi": ("network", "wifi"), "light": ("lights", "sun"),
                       "error": ("center", "back")}.get(state, ("calibrate", "aim"))
        if state == "error":
            self.image("i-back", 14, 20)
            self.label("detail", ui[title], 62, 34)
        else:
            self.detail_title(ui[title], icon, "")
        if state == "light":
            self.light_picker(desk, ui)
            return
        else:
            help_key = {"wifi": "wifiHelp", "servo": "servoHelp", "align": "servoWait"}.get(state)
            if help_key:
                message = ui[help_key]
                for i in range(0, len(message), 21):
                    self.label("normal", message[i:i + 21], 27, 116 + 34 * (i // 21))
                action = {"wifi": "chooseWifi", "servo": "servoStart", "align": "servoSave"}[state]
                self.choice(ui[action], 305, True)
            if desk.feedback:
                self.label("normal", ui[desk.feedback], 240, 254 if help_key else 210, align=True)
        self.choice(ui["cancel" if state in ("align", "servo", "wifi") else "restore"], 391)

    def render(self, lcd, text):
        self.started = time.ticks_ms()
        paint(lcd, self.pixels, 0, len(self.pixels) // (WIDTH * 2))
        for value, x, center, right, limit in self.native:
            width = limit or (x if right else WIDTH - x)
            text(lcd, value, x - width if right else x, center - 10, width, TEXT, right, NIGHT, 18)

