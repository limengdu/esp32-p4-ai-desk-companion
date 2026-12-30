import json
import os
import sys
import time


YAW = 1
PITCH = 2
IO_EXPANDER = 0x6F
POWER_MONITOR = 0x41
HEAD_TOUCH = 0x68
TOUCH_INTERVAL_MS = 50
TORQUE = 40
GOAL = 42
POSITION = 56
FEEDBACK_SIZE = 15
ANGLE_LIMITS = 9
INTERVAL_MS = 80
STEP = 7
TICKS_PER_DEGREE = 3.2
# Encoder direction: increasing pitch counts lift the head.
TRAVEL_DEGREES = ((-28, 28), (-10, 14))
FEEDBACK_MARGIN = 6
LED_CONFIG = 0x24
LED_BUFFER = 0x30
LED_COUNT = 12
LED_REFRESH = bytes((LED_COUNT | 0x40,))


def word(data, offset=0):
    return (data[offset] << 8) | data[offset + 1]


def bounded(value, low, high):
    return min(max(value, low), high)


def mix565(a, b, weight):
    inverse = 255 - weight
    red = ((a >> 11) * inverse + (b >> 11) * weight + 127) // 255
    green = (((a >> 5) & 63) * inverse + ((b >> 5) & 63) * weight + 127) // 255
    blue = ((a & 31) * inverse + (b & 31) * weight + 127) // 255
    return (red << 11) | (green << 5) | blue


def read_lights():
    path = "/flash/lights.bin"
    if sys.implementation.name != "micropython":
        path = os.path.join(os.path.dirname(__file__), "..", "web", "lights.bin")
    with open(path, "rb") as stream:
        meta = json.loads(stream.readline())
        data = stream.read()
    block = LED_COUNT * (2 * meta["frames"] + 3 * meta["touch"])
    if len(data) != block * (len(meta["colors"]) - 1):
        raise OSError("Incomplete lighting data")
    return meta, memoryview(data), block


class BodyLights:
    def __init__(self, i2c):
        self.i2c = i2c
        meta, self.data, self.block = read_lights()
        self.groups = meta["groups"]
        self.colors = [[int(code, 16) for code in row] for row in meta["colors"]]
        self.period = meta["period"]
        self.length = meta["frames"]
        self.playlist = meta["playlist"]
        self.show_ms = meta["show"]
        self.fade_ms = meta["fade"]
        self.auto = len(self.colors) - 1
        self.frame = bytearray(LED_COUNT * 2)
        self.last = time.ticks_ms()
        self.phase = -200
        self.mode = 0
        self.previous = 0
        self.static = None
        self.touched = None

    def show(self, frame):
        # The expander latches both strips together after the RGB565 little-endian write.
        self.i2c.writeto_mem(IO_EXPANDER, LED_BUFFER, frame)
        self.i2c.writeto_mem(IO_EXPANDER, LED_CONFIG, LED_REFRESH)

    def sample(self, mode, elapsed):
        offset = mode * self.block + (elapsed // self.period % self.length) * LED_COUNT * 2
        return self.data[offset:offset + LED_COUNT * 2]

    def update(self, now, yaw):
        elapsed = time.ticks_diff(now, self.last)
        changed = self.mode != self.previous
        if not changed and elapsed < self.period:
            return
        self.last = now
        self.phase = 0 if changed else self.phase + elapsed
        self.previous = self.mode
        if self.phase < 0:
            return
        age = None
        if self.touched is not None:
            age = time.ticks_diff(now, self.touched)
            if not 0 <= age < 1500:
                self.touched = age = None
        mode = self.mode
        if mode in (1, 2, 3):
            if self.static != mode:
                self.frame[:] = self.sample(mode, 0)
                self.show(bytes(self.frame))
                self.static = mode
            return
        self.static = None
        self.phase %= self.show_ms * len(self.playlist) if mode == self.auto else self.length * self.period
        position = self.phase
        following = None
        if mode == self.auto:
            song = position // self.show_ms
            mode = self.playlist[song]
            position %= self.show_ms
            fade = position - self.show_ms + self.fade_ms
            if fade >= 0:
                following = self.sample(self.playlist[(song + 1) % len(self.playlist)], fade)
                weight = fade * 255 // self.fade_ms
            position += self.fade_ms
        self.frame[:] = self.sample(mode, position)
        if age is not None:
            overlay = mode * self.block + LED_COUNT * (2 * self.length + 3 * (age // self.period))
        if following is not None or age is not None or abs(yaw) > 1:
            for index in range(LED_COUNT):
                i = index * 2
                color = self.frame[i] | (self.frame[i + 1] << 8)
                if following is not None:
                    color = mix565(color, following[i] | (following[i + 1] << 8), weight)
                if (yaw < -1 and index < 6) or (yaw > 1 and index >= 6):
                    color = mix565(color, 0x44AF, min(50, int(abs(yaw) * 2)))
                if age is not None:
                    j = overlay + 3 * index
                    color = mix565(color, self.data[j] | (self.data[j + 1] << 8), self.data[j + 2])
                self.frame[i] = color & 255
                self.frame[i + 1] = color >> 8
        self.show(self.frame)


class ServoBus:
    def __init__(self, uart):
        self.uart = uart

    def command(self, servo, instruction, params, reply_size):
        payload = bytes((servo, len(params) + 2, instruction)) + params
        frame = b"\xff\xff" + payload + bytes((~sum(payload) & 255,))
        if self.uart.any():
            self.uart.read()
        if self.uart.write(frame) != len(frame):
            raise OSError("Incomplete servo write")

        response = b""
        max_length = max(len(params), reply_size) + 2
        started = time.ticks_ms()
        while time.ticks_diff(time.ticks_ms(), started) < 15:
            count = self.uart.any()
            if not count:
                time.sleep_ms(1)
                continue
            response += self.uart.read(min(32, count)) or b""
            while len(response) >= 4:
                if response[:2] != b"\xff\xff" or not 2 <= response[3] <= max_length:
                    response = response[1:]
                    continue
                size = response[3] + 4
                if len(response) < size:
                    break
                packet = response[:size]
                response = response[size:]
                if packet == frame or packet[2] != servo:
                    continue
                if sum(packet[2:]) & 255 != 255 or packet[4] or size != reply_size + 6:
                    raise OSError("Invalid servo feedback")
                return packet[5:-1]
        raise OSError("Servo feedback timeout")

    def read(self, servo, register, count):
        return self.command(servo, 2, bytes((register, count)), count)

    def torque(self, servo, enabled):
        self.command(servo, 3, bytes((TORQUE, int(enabled))), 0)

    def goal(self, servo, position):
        # SCSCL stores position, transition time and speed most significant byte first.
        params = bytes((GOAL, position >> 8, position & 255, 0, INTERVAL_MS, 0, 0))
        self.command(servo, 3, params, 0)


class StackChanBody:
    def __init__(self, config):
        self.state = "off"
        self.error = None
        self.i2c = None
        self.bus = None
        self.lights = None
        self.light_error = None
        self.yaw_center = config.get("BODY_YAW_CENTER")
        self.owns_power = False
        self.touch_available = False
        self.touch_error = None
        self.touch_last = None
        self.touch_origin = None
        self.touch_swiped = False
        self.last = None
        self.limits = []
        self.neutral = []
        self.sent = []
        self.last_feedback = [None, None]
        self.stall_samples = [0, 0]
        try:
            self._open(config.get("BODY_MOTION", "1") == "1", config.get("BODY_LIGHTS", "1") == "1")
        except (ImportError, OSError, ValueError, RuntimeError, AttributeError) as error:
            self._fault(error)

    def _open(self, enable_motion, enable_lights):
        if "corep4x" not in os.uname().machine.lower():
            raise OSError("CoreP4X firmware required")
        from machine import I2C, Pin, UART

        # The M-Bus and display share this controller. Keep one bus instance for the session.
        self.i2c = I2C(1, sda=Pin(11), scl=Pin(9), freq=100000)
        vendor = self.i2c.readfrom_mem(POWER_MONITOR, 0xFE, 2)
        chip = self.i2c.readfrom_mem(POWER_MONITOR, 0xFF, 2)
        if vendor != b"\x54\x49" or word(chip) >> 4 != 0x226:
            raise OSError("StackChan power monitor missing")
        if self.i2c.readfrom_mem(IO_EXPANDER, 0, 3)[2] in (0, 255):
            raise OSError("StackChan expander unavailable")
        try:
            self._setup_touch()
        except OSError as error:
            self.touch_error = str(error)
        if enable_lights:
            try:
                # PY32 pin 13 drives both six-pixel strips in push-pull mode.
                self._pin_bit(0x04, True, 0x20)
                self._pin_bit(0x0c, False, 0x20)
                self._pin_bit(0x0a, True, 0x20)
                self._pin_bit(0x14, False, 0x20)
                self.i2c.writeto_mem(IO_EXPANDER, LED_CONFIG, bytes((LED_COUNT,)))
                self.lights = BodyLights(self.i2c)
            except (OSError, ValueError, KeyError) as error:
                self.light_error = str(error)
        if not enable_motion:
            return
        self.owns_power = True
        self._power(False)
        self._pin_bit(0x13, False)
        self._pin_bit(0x03, True)
        uart = UART(1, baudrate=1000000, tx=39, rx=12, bits=8, parity=None,
                    stop=1, timeout=2, timeout_char=1)
        self.bus = ServoBus(uart)
        self.state = "power-off"

    def _setup_touch(self):
        self.i2c.readfrom_mem(HEAD_TOUCH, 0x10, 1)
        # StackChan's three electrodes use Si12T channels 1–3 at low-range sensitivity 3.
        for register in range(0x0A, 0x10):
            self.i2c.writeto_mem(HEAD_TOUCH, register, b"\x00")
        for register, data in ((0x09, b"\x0f"), (0x09, b"\x07"), (0x08, b"\x22")):
            self.i2c.writeto_mem(HEAD_TOUCH, register, data)
        for register in range(0x02, 0x07):
            self.i2c.writeto_mem(HEAD_TOUCH, register, b"\x33")
        self.touch_available = True

    def poll_touch(self, now):
        if not self.touch_available:
            return None
        if self.touch_last is not None and time.ticks_diff(now, self.touch_last) < TOUCH_INTERVAL_MS:
            return None
        self.touch_last = now
        try:
            levels = self.i2c.readfrom_mem(HEAD_TOUCH, 0x10, 1)[0]
        except OSError as error:
            self.touch_error = str(error)
            return None
        self.touch_error = None
        first, middle, last = levels & 3, (levels >> 2) & 3, (levels >> 4) & 3
        intensity = first + middle + last
        if not intensity:
            if self.touch_origin is not None:
                self.touch_origin = None
                self.touch_swiped = False
                return "release"
            return None
        position = (last - first) * 100 // intensity
        if self.touch_origin is None:
            self.touch_origin = position
            if self.lights is not None:
                self.lights.touched = now
            return "press"
        travel = position - self.touch_origin
        if not self.touch_swiped and abs(travel) > 40:
            self.touch_swiped = True
            return "swipe-forward" if travel > 0 else "swipe-backward"
        return None

    def _pin_bit(self, register, enabled, mask=1):
        value = self.i2c.readfrom_mem(IO_EXPANDER, register, 1)[0]
        updated = (value | mask) if enabled else (value & ~mask)
        if updated != value:
            self.i2c.writeto_mem(IO_EXPANDER, register, bytes((updated,)))

    def _power(self, enabled):
        self._pin_bit(0x05, enabled)

    def _checked_position(self, index, feedback):
        position = word(feedback)
        low, high = self.limits[index]
        if not low <= position <= high:
            raise OSError("Servo feedback beyond limits")
        return position

    def _position(self, index):
        return self._checked_position(index, self.bus.read(index + 1, POSITION, 2))

    def _probe_axes(self):
        for servo in (YAW, PITCH):
            data = self.bus.read(servo, ANGLE_LIMITS, 4)
            low, high = word(data), word(data, 2)
            if not 0 <= low < high <= 1023 or low >= 1000:
                raise OSError("Position mode required on both axes")
            self.limits.append((low, min(high, 1000)))
        for servo in (YAW, PITCH):
            self.bus.torque(servo, False)
        self.neutral = [self._position(0), self._position(1)]

    def _hold_neutral(self):
        positions = [self._position(0), self._position(1)]
        if any(abs(a - b) > 3 for a, b in zip(positions, self.neutral)):
            raise OSError("Head moved during startup")
        self.neutral = list(positions)
        if self.yaw_center:
            center = int(self.yaw_center)
            low, high = self.limits[0]
            if not low <= center <= high or abs(center - positions[0]) > round(TRAVEL_DEGREES[0][1] * TICKS_PER_DEGREE) + FEEDBACK_MARGIN:
                raise OSError("Yaw outside calibrated startup range")
            self.neutral[0] = center
        # Engage at the measured pose, then use the normal ramp to seek the reference.
        for index, position in enumerate(positions):
            self.bus.goal(index + 1, position)
        for servo in (YAW, PITCH):
            self.bus.torque(servo, True)
        self.sent = positions

    def _check_stall(self, index, position, delta, feedback):
        # The SCSCL load and current words use bits 10 and 15 for direction.
        load = word(feedback, 4) & 0x3ff
        current = word(feedback, 13) & 0x7fff
        direction = (delta > 0) - (delta < 0) if abs(delta) >= 8 else 0
        previous = self.last_feedback[index]
        if direction and previous is not None and direction == previous[3]:
            stuck = abs(position - previous[0]) <= 1
            loaded = (load >= 650 or load - previous[1] >= 150 or
                      current >= 350 or current - previous[2] >= 80)
            if stuck and loaded:
                self.stall_samples[index] += 1
            elif not stuck:
                self.stall_samples[index] = 0
        else:
            self.stall_samples[index] = 0
        self.last_feedback[index] = (position, load, current, direction)
        if self.stall_samples[index] >= 2:
            raise OSError("Servo motion stalled on axis %d" % (index + 1))

    def _move(self, index, degrees):
        low, high = self.limits[index]
        feedback = self.bus.read(index + 1, POSITION, FEEDBACK_SIZE)
        current = self._checked_position(index, feedback)
        center = self.neutral[index]
        lower_angle, upper_angle = TRAVEL_DEGREES[index]
        low = max(low, center + round(lower_angle * TICKS_PER_DEGREE))
        high = min(high, center + round(upper_angle * TICKS_PER_DEGREE))
        target = bounded(center + round(degrees * TICKS_PER_DEGREE), low, high)
        if not low - FEEDBACK_MARGIN <= current <= high + FEEDBACK_MARGIN:
            raise OSError("Head moved outside session range")

        last_goal = self.sent[index]
        delta = last_goal - current
        self._check_stall(index, current, delta if delta * (target - current) > 0 else 0, feedback)

        # Ramp the setpoint through gearbox play while limiting lead over measured position.
        allowed_target = bounded(target, current - 2 * STEP, current + 2 * STEP)
        next_goal = bounded(allowed_target, last_goal - STEP, last_goal + STEP)
        if next_goal != last_goal:
            self.bus.goal(index + 1, next_goal)
            self.sent[index] = next_goal

    def begin_alignment(self):
        if self.state != "ready" or not self.lights:
            return False
        try:
            self.bus.torque(YAW, False)
            if self.bus.read(YAW, TORQUE, 1)[0]:
                raise OSError("Yaw release failed")
            self.lights.show(bytes((0x91, 0x02)) * LED_COUNT)
            self.lights.static = None
            self.state = "aligning"
            return True
        except OSError as error:
            self._fault(error)
            return False

    def end_alignment(self, save):
        if self.state != "aligning":
            return False
        try:
            position = self._position(0)
            if save:
                for _ in range(4):
                    time.sleep_ms(40)
                    if abs(self._position(0) - position) > 3:
                        return False
                low, high = self.limits[0]
                travel = round(TRAVEL_DEGREES[0][1] * TICKS_PER_DEGREE)
                if not max(340, low + travel) <= position <= min(690, high - travel):
                    return False
            elif abs(self.neutral[0] - position) > round(TRAVEL_DEGREES[0][1] * TICKS_PER_DEGREE) + FEEDBACK_MARGIN:
                raise OSError("Yaw outside calibrated range")
            self.bus.goal(YAW, position)
            self.bus.torque(YAW, True)
            if not self.bus.read(YAW, TORQUE, 1)[0]:
                raise OSError("Yaw hold failed")
            self.sent[0] = position
            if save:
                self.neutral[0] = position
            self.last_feedback[0] = None
            self.stall_samples[0] = 0
            self.last = time.ticks_ms()
            self.state = "ready"
            return True
        except OSError as error:
            self._fault(error)
            return False

    def update(self, yaw, pitch, now):
        if self.state == "aligning":
            return
        if self.lights is not None:
            try:
                self.lights.update(now, yaw)
                self.light_error = None
            except OSError as error:
                self.light_error = str(error)
        if self.state == "off":
            return
        if self.last is None:
            self.last = now
        elapsed = time.ticks_diff(now, self.last)
        try:
            if self.state == "power-off" and elapsed >= 200:
                self._power(True)
                self.state = "warming"
            elif self.state == "warming" and elapsed >= 1000:
                self._probe_axes()
                self.state = "settling"
            elif self.state == "settling" and elapsed >= 120:
                self._hold_neutral()
                self.state = "ready"
            elif self.state == "ready" and elapsed >= INTERVAL_MS:
                if not (-10000 <= yaw <= 10000 and -10000 <= pitch <= 10000):
                    raise ValueError("Invalid head pose")
                self._move(0, yaw)
                self._move(1, -pitch)
            else:
                return
            self.last = now
        except (OSError, ValueError, TypeError, RuntimeError) as error:
            self._fault(error)

    def _fault(self, error):
        self.error = str(error)
        self._stop_motors()
        print("Body motion unavailable:", self.error)

    def close(self):
        self.touch_available = False
        self._stop_motors()
        if self.lights is not None:
            try:
                self.lights.show(bytes(LED_COUNT * 2))
            except OSError as error:
                self.light_error = str(error)
            self.lights = None

    def _stop_motors(self):
        self.state = "off"
        if self.owns_power:
            try:
                self._power(False)
                self.owns_power = False
            except OSError:
                if self.bus is not None:
                    for servo in (YAW, PITCH):
                        try:
                            self.bus.torque(servo, False)
                        except OSError:
                            pass
        if self.bus is not None:
            try:
                self.bus.uart.deinit()
            except OSError:
                pass
            self.bus = None
