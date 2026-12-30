import random

try:
    from time import ticks_add, ticks_diff
except ImportError:
    from operator import add as ticks_add, sub as ticks_diff


# Each beat sets gaze (x, y), eyelid opening, yaw and pitch (degrees).
REST = (0, 0, 1, 0, 0)
LOOK = (
    (0, REST),
    (330, (0.94, -0.15, 0.91, 4, -1)),
    (1290, (0.97, -0.21, 1, 26, -5)),
    (2050, (0.85, -0.18, 0.97, 26, -5)),
    (2440, (0.52, 0.03, 0.94, 19, -3)),
    (3320, REST),
)
NOD = (
    (0, REST),
    (350, (0, -0.25, 1, 0, -3.5)),
    (950, (0, 0.7, 0.43, 0, 10)),
    (1240, (0, 0.60, 0.72, 0, 10)),
    (1810, (0, -0.28, 0.94, 0, -6)),
    (2150, (0, 0.21, 0.7, 0, 2)),
    (2540, REST),
)
TILT = (
    (0, REST),
    (460, (0.57, -0.8, 1, 6, -4)),
    (1110, (0.92, -0.43, 0.83, 19, -11)),
    (1660, (0.74, -0.52, 1, 19, -11)),
    (2070, (0.45, -0.40, 0.95, 13, -7)),
    (2850, REST),
)
SLEEPY = (
    (0, REST),
    (760, (-0.12, 0.40, 0.3, -4, 5)),
    (1280, (-0.16, 0.62, 0.08, -6, 9)),
    (1750, (-0.10, 0.64, 0.08, -6, 9)),
    (2240, (0.12, -0.43, 1, 1.5, -3)),
    (2770, REST),
)
BOUNCE = (
    (0, REST),
    (340, (0, 0.31, 0.42, 0, 4)),
    (1020, (0.18, -0.72, 0.86, 7, -13)),
    (1320, (0.16, -0.65, 1, 7, -13)),
    (1820, (0.10, 0.23, 0.49, 4, 3)),
    (2150, (-0.09, -0.32, 0.9, -1, -3)),
    (2580, REST),
)
GESTURES = ("peek-left", "peek-right", "nod", "tilt", "sleepy", "bounce")
SCORES = (LOOK, LOOK, NOD, TILT, SLEEPY, BOUNCE)
HEAD_DELAY = 160


def between(low, high):
    return low + random.getrandbits(20) % (high - low + 1)


def next_idle_move(now):
    return ticks_add(now, between(22 * 60, 28 * 60) * 1000)


def sample(score, elapsed, offset, count, initial, direction):
    for index in range(1, len(score)):
        end, pose = score[index]
        if elapsed < end:
            start, previous = score[index - 1]
            t = max(0, (elapsed - start) / (end - start))
            t = t * t * (3 - 2 * t)
            result = []
            for channel in range(offset, offset + count):
                sign = direction if channel in (0, 3) else 1
                a = initial[channel] if index == 1 else previous[channel] * sign
                b = pose[channel] * sign
                result.append(a + (b - a) * t)
            return tuple(result)
    return REST[offset:offset + count]


class Motion:
    def __init__(self, now):
        self.index = None
        self.last_index = -1
        self.remaining = []
        self.started = now
        self.initial = REST
        self.direction = 1
        self.tilt_direction = 1
        self.next_move = next_idle_move(now)
        self.next_blink = ticks_add(now, between(1600, 4200))

    def _pose(self, now):
        if self.index is None:
            return REST
        age = max(0, ticks_diff(now, self.started))
        score = SCORES[self.index]
        gaze = sample(score, age, 0, 3, self.initial, self.direction)
        head = sample(score, age - HEAD_DELAY, 3, 2, self.initial, self.direction)
        return gaze + head

    def _start(self, now, requested=None):
        self.initial = self._pose(now)
        if not self.remaining:
            # Keep the two full turns together so a shuffle cannot bury one side.
            self.remaining = list(range(2, len(GESTURES)))
            for i in range(len(self.remaining) - 1, 0, -1):
                j = between(0, i)
                self.remaining[i], self.remaining[j] = self.remaining[j], self.remaining[i]
            first = 1 - self.last_index if self.last_index in (0, 1) else between(0, 1)
            self.remaining.extend((1 - first, first))
        if requested is None:
            index = self.remaining.pop()
        else:
            index = GESTURES.index(requested)
            if index in self.remaining:
                self.remaining.remove(index)
        self.index = self.last_index = index
        if GESTURES[index] == "tilt":
            self.tilt_direction *= -1
            self.direction = self.tilt_direction
        else:
            self.direction = -1 if index == 0 else 1
        self.started = now

    def pet(self, now):
        self._start(now)

    def stroke(self, now, forward):
        self._start(now, "nod" if forward else "tilt")

    def update(self, now):
        if self.index is not None:
            end = SCORES[self.index][-1][0] + HEAD_DELAY
            if ticks_diff(now, self.started) >= end:
                self.index = None
                self.next_move = next_idle_move(now)
        elif ticks_diff(now, self.next_move) >= 0:
            self._start(now)
        x, y, opening, yaw, pitch = self._pose(now)
        blink_age = ticks_diff(now, self.next_blink)
        if 0 <= blink_age < 180:
            blink_open = 1 - blink_age / 70 if blink_age < 70 else (blink_age - 70) / 110
            opening = min(opening, blink_open)
        elif blink_age >= 180:
            self.next_blink = ticks_add(now, between(2800, 7100))
        name = "idle" if self.index is None else GESTURES[self.index]
        return x, y, opening, yaw, pitch, name
