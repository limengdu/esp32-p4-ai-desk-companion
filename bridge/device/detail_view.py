TOP = 68
BOTTOM = 480
HEIGHT = BOTTOM - TOP
LEFT = 20
RIGHT = 460
WIDTH = RIGHT - LEFT
MAX_CACHE_HEIGHT = 1536

PAPER = 0x111329
TEXT = 0xF9F9FF
SOFT = 0xC0C4DE
EDGE = 0x3A405F
MINT = 0x7DEFC3


def number(value):
    formatted = str(value) if isinstance(value, int) else ("%.3f" % value).rstrip("0").rstrip(".")
    parts = formatted.split(".", 1)
    whole = parts[0]
    sign = "-" if whole.startswith("-") else ""
    digits = whole[len(sign):]
    groups = []
    while digits:
        groups.append(digits[-3:])
        digits = digits[:-3]
    return sign + ",".join(reversed(groups)) + ("." + parts[1] if len(parts) > 1 else "")


class Page:
    def __init__(self, measure):
        self.measure = measure
        self.y = 8
        self.items = []
        self.targets = []
        self.caption = ""
        self.compact = False
        self.cache = None
        self.offset = None

    def gap(self, height):
        self.y += height

    def lines(self, value, width, size):
        value = str(value)
        lines = []
        while value and self.measure(value, size) > width:
            low, high = 1, len(value)
            while low < high:
                mid = (low + high + 1) // 2
                if self.measure(value[:mid], size) <= width:
                    low = mid
                else:
                    high = mid - 1
            stop = value.rfind(" ", 0, low + 1)
            split = stop if stop > 0 else low
            lines.append(value[:split].rstrip())
            value = value[split:].lstrip()
        if value:
            lines.append(value)
        return lines

    def label(self, value, x, width, size, color, right=False):
        lines = self.lines(value, width, size)
        for index, line in enumerate(lines):
            draw_x = x + width - self.measure(line, size) if right else x
            self.items.append((self.y + index * (size + 4), "text", (line, draw_x, size, color, right)))
        return len(lines) * (size + 4)

    def note(self, value, size=22):
        self.y += self.label(value, LEFT, WIDTH, size, SOFT) + 3

    def pair(self, left, right, size=24, color=SOFT, reading=None):
        value = str(right)
        value_width = min(max(self.measure(value, size) + 2, 52), 280)
        left_height = self.label(left, LEFT, WIDTH - value_width - 12, size, color)
        right_height = self.label(value, RIGHT - value_width, value_width, size,
                                  color if reading is None else reading, True)
        self.y += max(left_height, right_height)

    def meta(self, left, right, reading=TEXT, size=24):
        self.pair(left, right, size, reading=reading)
        self.gap(1 if self.compact else (8 if size == 30 else 3))

    def bar(self, percent):
        self.gap(5)
        self.items.append((self.y, "bar", min(100, max(0, percent))))
        self.gap(11)

    def rule(self):
        self.items.append((self.y, "rule", None))
        self.gap(1)

    def fold(self, key, title, opened):
        self.targets.append((LEFT, self.y, RIGHT, self.y + 44, key))
        self.items.append((self.y + 16, "arrow", key in opened))
        self.gap(9)
        self.label(title, LEFT + 22, WIDTH - 22, 22, TEXT)
        self.gap(35)

    def piece(self, frame, space):
        self.items.append((self.y, "piece", frame))
        self.gap(space)

    def limit(self):
        return max(0, self.y + 8 - HEIGHT)

    def hit(self, x, y, scroll):
        if TOP <= y < BOTTOM:
            row = y - TOP + scroll
            for x0, y0, x1, y1, action in self.targets:
                if x0 <= x < x1 and y0 <= row < y1:
                    return action
        return None

    def close(self):
        if self.cache is not None:
            self.cache.delete()
            self.cache = None

    def present(self, viewport, typeset, scroll, lcd):
        if viewport is None:
            self.paint(lcd, typeset, scroll, HEIGHT, TOP)
            self.offset = scroll
            return
        height = HEIGHT + self.limit()
        if self.offset is None and HEIGHT < height <= MAX_CACHE_HEIGHT:
            self.cache = canvas(viewport, height)
            if self.cache is not None:
                self.paint(self.cache, typeset, 0, height)
        if self.cache is not None:
            # The parent canvas clips both ends before the LCD sees the frame.
            self.cache.push(0, -scroll)
        else:
            self.paint(viewport, typeset, scroll, HEIGHT)
        viewport.push(0, TOP)
        self.offset = scroll

    def paint(self, lcd, typeset, scroll, height, origin=0):
        lcd.fillRect(0, origin, 480, height, PAPER)
        for top, kind, value in self.items:
            y = top - scroll
            if y >= height:
                break
            if kind == "piece":
                first = max(0, -y)
                last = min(len(value.pixels) // 960, height - y)
                if last > first:
                    raw = memoryview(value.pixels)[960 * first:960 * last]
                    lcd.drawRawBuf(raw, 0, y + first + origin, 480, last - first, 480 * (last - first), True)
                continue
            if y + 48 <= 0:
                continue
            if origin:
                extent = value[2] + 5 if kind == "text" else {"bar": 6, "rule": 1, "arrow": 11}[kind]
                if y < 0 or y + extent > height:
                    continue
                y += origin
            if kind == "text":
                line, x, size, color, _ = value
                lcd.setTextColor(color, PAPER)
                typeset(lcd, line, size, x, y)
            elif kind == "bar":
                lcd.fillRoundRect(LEFT, y, WIDTH, 6, 3, EDGE)
                fill = round(WIDTH * value / 100)
                if fill:
                    lcd.fillRoundRect(LEFT, y, fill, 6, min(3, fill // 2), 0xFFBD73 if int(value + 0.5) <= 30 else MINT)
            elif kind == "rule":
                lcd.fillRect(LEFT, y, WIDTH, 1, EDGE)
            elif kind == "arrow":
                if value:
                    lcd.fillTriangle(LEFT, y + 2, LEFT + 10, y + 2, LEFT + 5, y + 9, SOFT)
                else:
                    lcd.fillTriangle(LEFT + 1, y, LEFT + 1, y + 10, LEFT + 9, y + 5, SOFT)


def canvas(parent, height):
    try:
        surface = parent.newCanvas(480, height, 16, True)
    except MemoryError:
        return None
    if surface.width() == 0 or surface.height() == 0:
        surface.delete()
        return None
    return surface
