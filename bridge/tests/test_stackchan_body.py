import contextlib
import io
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from device import stackchan_body as driver


class Clock:
    def __init__(self):
        self.now = 0

    def ticks_ms(self):
        return self.now

    def sleep_ms(self, duration):
        self.now += duration

    @staticmethod
    def ticks_diff(now, previous):
        return ((now - previous + 32768) % 65536) - 32768


class FakeI2C:
    def __init__(self):
        self.registers = {
            (0x41, 0xFE): b"TI", (0x41, 0xFF): b"\x22\x61",
            (0x6F, 0): b"\x39\x42\x01", (0x6F, 3): b"\xb0",
            (0x6F, 5): b"\xc9", (0x6F, 0x13): b"\x75",
            (0x6F, 4): b"\x81", (0x6F, 10): b"\x01",
            (0x6F, 12): b"\xa1", (0x6F, 20): b"\x3f",
            (0x68, 0x10): b"\x00",
        }
        self.writes = []

    def readfrom_mem(self, address, register, length):
        data = self.registers.get((address, register))
        if data is None:
            raise OSError("Missing device")
        assert len(data) == length
        return data

    def writeto_mem(self, address, register, data):
        self.writes.append((address, register, bytes(data)))
        self.registers[(address, register)] = bytes(data)


class FakeUART:
    def __init__(self):
        self.positions = {1: 451, 2: 728}
        self.load = {1: 0, 2: 0}
        self.current = {1: 0, 2: 0}
        self.limits = {1: (0, 1023), 2: (0, 1023)}
        self.torque = {1: False, 2: False}
        self.goals = []
        self.frames = []
        self.inbox = b""
        self.fault = None
        self.follows = True
        self.closed = False

    def write(self, frame):
        self.frames.append(frame)
        assert frame[:2] == b"\xff\xff"
        assert len(frame) == frame[3] + 4
        assert sum(frame[2:]) % 256 == 255
        servo, operation, register = frame[2], frame[4], frame[5]
        data = b""
        if operation == 2 and register == 9:
            low, high = self.limits[servo]
            data = low.to_bytes(2, "big") + high.to_bytes(2, "big")
        elif operation == 2 and register == 56:
            data = self.positions[servo].to_bytes(2, "big")
            if frame[6] == 15:
                data += bytes(2) + self.load[servo].to_bytes(2, "big")
                data += bytes(7) + self.current[servo].to_bytes(2, "big")
        elif operation == 2 and register == 40:
            data = bytes((int(self.torque[servo]),))
        elif operation == 3 and register == 40:
            self.torque[servo] = bool(frame[6])
        elif operation == 3 and register == 42:
            target = int.from_bytes(frame[6:8], "big")
            assert frame[8:12] == b"\x00\x50\x00\x00"
            self.goals.append((servo, target, self.torque[servo]))
            if self.follows and self.torque[servo]:
                self.positions[servo] = target
        else:
            raise AssertionError("Unexpected servo command: %s" % frame.hex())

        if self.fault == "size":
            data += b"\x01"
        status = 32 if self.fault == "alarm" else 0
        reply = bytes((servo, len(data) + 2, status)) + data
        checksum = 255 - sum(reply) % 256
        if self.fault == "checksum":
            checksum ^= 1
        packet = b"\xff\xff" + reply + bytes((checksum,))
        self.inbox += b"\x00" + frame
        if self.fault != "timeout":
            self.inbox += packet
        return len(frame)

    def any(self):
        return len(self.inbox)

    def read(self, count=None):
        count = len(self.inbox) if count is None else min(count, 3)
        data, self.inbox = self.inbox[:count], self.inbox[count:]
        return data

    def deinit(self):
        self.closed = True


class StackChanBodyTests(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.i2c = FakeI2C()
        self.uart = FakeUART()
        self.machine = SimpleNamespace(I2C=Mock(return_value=self.i2c), Pin=int,
                                       UART=Mock(return_value=self.uart))
        self.board = SimpleNamespace(machine="M5Stack CoreP4X with ESP32P4")
        self.enter(patch.object(driver, "time", self.clock))
        self.enter(patch.object(driver.os, "uname", return_value=self.board))
        self.enter(patch.dict(sys.modules, {"machine": self.machine}))
        self.enter(contextlib.redirect_stdout(io.StringIO()))

    def enter(self, manager):
        manager.__enter__()
        self.addCleanup(manager.__exit__, None, None, None)

    def boot(self, finish=True, start=0, **options):
        body = driver.StackChanBody({"BODY_MOTION": "1", "BODY_LIGHTS": "0", **options})
        for elapsed in (0, 199, 200, 1199, 1200):
            body.update(99, -99, (start + elapsed) % 65536)
        if finish:
            body.update(99, -99, (start + 1320) % 65536)
        return body

    def test_alignment_holds_pitch_and_resumes_at_new_reference(self):
        body = self.boot(BODY_LIGHTS="1")
        self.assertTrue(body.begin_alignment())
        self.assertEqual(self.uart.torque, {1: False, 2: True})
        self.uart.positions[1] = 465
        body.update(25, 8, 1600)
        self.assertEqual(self.uart.positions, {1: 465, 2: 728})
        self.assertTrue(body.end_alignment(True))
        self.assertEqual(body.neutral[0], 465)
        self.assertEqual(body.sent[0], 465)
        self.assertTrue(self.uart.torque[1])
        self.assertEqual(body.state, "ready")

    def test_alignment_cancel_keeps_original_center(self):
        body = self.boot(BODY_LIGHTS="1")
        body.begin_alignment()
        self.uart.positions[1] = 478
        self.assertTrue(body.end_alignment(False))
        self.assertEqual(body.neutral[0], 451)
        self.assertTrue(self.uart.torque[1])

    def test_unstable_alignment_can_retry(self):
        body = self.boot(BODY_LIGHTS="1")
        self.assertTrue(body.begin_alignment())
        with patch.object(body, "_position", side_effect=[451, 470]):
            self.assertFalse(body.end_alignment(True))
        self.assertEqual(body.state, "aligning")
        self.assertFalse(self.uart.torque[1])
        self.assertTrue(body.end_alignment(False))

    def test_selected_lighting_mode(self):
        body = self.boot(BODY_LIGHTS="1")
        body.lights.show = Mock()
        for idx in (1, 2, 3):
            body.lights.mode = idx
            body.update(0, 0, 1600 + idx * 100)
        outputs = [call.args[0] for call in body.lights.show.call_args_list]
        self.assertEqual(len(set(outputs)), 3)
        self.assertEqual(outputs[-1], bytes(driver.LED_COUNT * 2))

    def test_lighting_bank_and_touch_animation(self):
        lights = driver.BodyLights(self.i2c)
        self.assertEqual(sorted(sum(lights.groups, [])), list(range(18)))
        self.assertEqual(sorted(lights.playlist), [0] + list(range(4, 17)))
        sequences = set()
        now = 200
        for mode in range(18):
            lights.mode = mode
            frames = []
            for tick in range(lights.length):
                lights.update(now, 0)
                frames.append(bytes(lights.frame))
                now = (now + lights.period) % 65536
            self.assertEqual(len(set(frames)) == 1, mode in (1, 2, 3))
            self.assertEqual(len(frames[0]), 24)
            sequences.add(tuple(frames))
            lights.touched = now
            changed = False
            for tick in range(38):
                lights.update(now, 0)
                if mode in lights.playlist:
                    changed |= lights.frame != frames[tick]
                elif mode in (1, 2, 3):
                    self.assertEqual(lights.frame, frames[0])
                now = (now + lights.period) % 65536
            if mode in lights.playlist:
                self.assertTrue(changed)
            lights.touched = None
        self.assertEqual(len(sequences), 18)

    def test_auto_playback_blends_and_wraps(self):
        lights = driver.BodyLights(self.i2c)
        lights.mode = lights.auto
        now = 0
        for i, mode in enumerate(lights.playlist):
            lights.update(now, 0)
            self.assertEqual(lights.frame, lights.sample(mode, lights.fade_ms))
            when = lights.show_ms - lights.fade_ms // 2
            lights.update((now + when) % 65536, 0)
            self.assertNotEqual(lights.frame, lights.sample(mode, when + lights.fade_ms))
            now = (now + lights.show_ms) % 65536
        lights.update(now, 0)
        self.assertEqual(lights.phase, 0)

    def test_other_board_does_not_open_buses(self):
        self.board.machine = "M5Stack CoreS3 with ESP32S3"
        body = driver.StackChanBody({"BODY_MOTION": "1"})
        self.assertEqual(body.state, "off")
        self.machine.I2C.assert_not_called()
        self.machine.UART.assert_not_called()

    def test_touch_only_keeps_motors_off_and_emits_one_press_per_contact(self):
        body = driver.StackChanBody({"BODY_MOTION": "0", "BODY_LIGHTS": "0"})
        self.machine.UART.assert_not_called()
        self.assertTrue(body.touch_available)
        self.assertEqual(body.state, "off")
        self.assertTrue(all(addr == 0x68 for addr, _, _ in self.i2c.writes))
        self.assertEqual(self.i2c.registers[(0x68, 0x08)], b"\x22")
        self.assertEqual(self.i2c.registers[(0x68, 0x02)], b"\x33")
        self.assertIsNone(body.poll_touch(10))
        for now, value, expected in (
            (20, 1, None), (60, 1, "press"), (110, 3, None),
            (160, 0x0C, "swipe-forward"), (210, 0x30, None),
            (260, 0, "release"), (310, 0, None), (360, 0x10, "press"),
            (410, 0x01, "swipe-backward"), (460, 0, "release"),
        ):
            self.i2c.registers[(0x68, 0x10)] = bytes((value,))
            self.assertEqual(body.poll_touch(now), expected)
        body.close()
        self.assertFalse(body.touch_available)

    def test_missing_touch_controller_leaves_servos_operational(self):
        del self.i2c.registers[(0x68, 0x10)]
        body = self.boot()
        self.assertFalse(body.touch_available)
        self.assertEqual(body.state, "ready")
        self.assertIsNone(body.poll_touch(1400))

    def test_lights_flow_with_motors_off_and_follow_touch_across_clock_wrap(self):
        self.clock.now = 65000
        body = driver.StackChanBody({"BODY_MOTION": "0"})
        self.assertEqual([self.i2c.registers[0x6F, r][0] for r in (4, 10, 12, 20, 36)],
                         [0xa1, 0x21, 0x81, 0x1f, 12])
        frames = []
        for elapsed in range(200, 2610, 40):
            now = (65000 + elapsed) % 65536
            body.update(0, 0, now)
            self.assertEqual(self.i2c.writes[-1], (0x6F, 0x24, b"\x4c"))
            frames.append(self.i2c.registers[0x6F, 0x30])
        self.assertTrue(all(len(frame) == 24 for frame in frames))
        for pixel in range(12):
            self.assertGreater(len({f[pixel * 2:pixel * 2 + 2] for f in frames}), 12)
        now = (65000 + 2640) % 65536
        self.i2c.registers[0x68, 0x10] = b"\x04"
        self.assertEqual(body.poll_touch(now), "press")
        body.update(0, 0, now + 350)
        for start in (0, 12):
            self.assertEqual(body.lights.frame[start:start + 2], b"\x85\xc2")
        body.update(0, 0, now + 1500)
        self.assertIsNone(body.lights.touched)
        body.close()
        self.assertEqual(self.i2c.registers[0x6F, 0x30], bytes(24))
        self.machine.UART.assert_not_called()

    def test_light_failure_preserves_touch_and_motion(self):
        body = self.boot(BODY_LIGHTS="1")
        with patch.object(body.lights, "show", side_effect=OSError("LED write failed")):
            body.update(-10, 0, 1400)
        self.assertEqual(body.light_error, "LED write failed")
        self.assertEqual(self.uart.positions[1], 444)
        self.assertTrue(body.touch_available)
        body.update(-10, 0, 1480)
        self.assertIsNone(body.light_error)

    def test_fixed_yaw_reference_after_a_restart_during_either_turn(self):
        for offset in (-82, 68):
            self.uart.positions[1] = 525 + offset
            body = self.boot(BODY_YAW_CENTER="525")
            self.assertEqual(body.sent[0], 525 + offset)
            self.assertEqual(body.neutral[0], 525)
            for target, actual in ((0, 525), (-26, 442), (0, 525), (26, 608), (0, 525)):
                for _ in range(14):
                    body.update(target, 0, body.last + 80)
                self.assertEqual(self.uart.positions[1], actual)
            body.close()
        body = self.boot(BODY_YAW_CENTER="123")
        self.assertEqual(body.state, "off")
        self.assertIn("calibrated", body.error)

    def test_servo_fault_keeps_head_sensor_live(self):
        self.uart.fault = "timeout"
        body = self.boot()
        self.assertEqual(body.state, "off")
        self.i2c.registers[(0x68, 0x10)] = b"\x04"
        self.assertEqual(body.poll_touch(1300), "press")

    def test_missing_or_wrong_body_never_receives_a_write(self):
        self.i2c.registers[(0x41, 0xFF)] = b"\x32\x20"
        body = driver.StackChanBody({"BODY_MOTION": "1"})
        self.assertEqual(body.state, "off")
        self.i2c.registers[(0x41, 0xFF)] = b"\x22\x60"
        del self.i2c.registers[(0x6F, 0)]
        body = driver.StackChanBody({"BODY_MOTION": "1"})
        self.assertEqual(body.state, "off")
        self.assertEqual(self.i2c.writes, [])
        self.machine.UART.assert_not_called()

    def test_configures_p4_pins_and_changes_only_expander_g1(self):
        body = self.boot()
        self.machine.I2C.assert_called_once_with(1, sda=11, scl=9, freq=100000)
        kwargs = self.machine.UART.call_args.kwargs
        self.assertEqual((kwargs["tx"], kwargs["rx"], kwargs["baudrate"]), (39, 12, 1000000))
        self.assertEqual([value for addr, _, value in self.i2c.writes if addr == 0x6F],
                         [b"\xc8", b"\x74", b"\xb1", b"\xc9"])
        body.close()
        body.close()
        self.assertEqual(self.i2c.writes[-1], (0x6F, 5, b"\xc8"))
        self.assertTrue(self.uart.closed)

    def test_reads_steady_neutral_and_preloads_before_torque(self):
        body = self.boot()
        self.assertEqual(body.state, "ready")
        self.assertEqual(self.uart.goals, [(1, 451, False), (2, 728, False)])
        self.assertIn(bytes.fromhex("ffff0104023802be"), self.uart.frames)
        self.assertEqual([frame[5:7] for frame in self.uart.frames[-2:]],
                         [bytes((40, 1)), bytes((40, 1))])
        self.assertEqual(self.uart.torque, {1: True, 2: True})

    def test_limits_step_interval_viewer_right_and_down_and_return(self):
        body = self.boot()
        before = len(self.uart.frames)
        body.update(100, 100, 1399)
        self.assertEqual(len(self.uart.frames), before)
        for now in range(1400, 2601, 80):
            body.update(100, 100, now)
        self.assertEqual(self.uart.positions, {1: 541, 2: 696})
        for now in range(2680, 5001, 80):
            body.update(-100, -100, now)
        self.assertEqual(self.uart.positions, {1: 361, 2: 773})
        for now in range(5080, 6401, 80):
            body.update(0, 0, now)
        self.assertEqual(self.uart.positions, {1: 451, 2: 728})
        for servo in (1, 2):
            values = [pos for axis, pos, _ in self.uart.goals if axis == servo]
            self.assertLessEqual(max(abs(a - b) for a, b in zip(values, values[1:])), 7)

    def test_pwm_mode_and_moving_boot_disable_before_first_setpoint(self):
        self.uart.limits[1] = (0, 0)
        self.assertEqual(self.boot().state, "off")
        self.assertEqual(self.uart.goals, [])
        self.uart.limits[1] = (0, 1023)
        body = self.boot(finish=False)
        self.uart.positions[2] -= 6
        body.update(0, 0, 1320)
        self.assertEqual(body.state, "off")
        self.assertEqual(self.uart.goals, [])
        self.assertEqual(self.i2c.registers[(0x6F, 5)], b"\xc8")

    def test_servo_alarms_checksum_timeout_and_invalid_size_cut_power(self):
        for fault in ("alarm", "checksum", "timeout", "size"):
            with self.subTest(fault=fault):
                self.uart.fault = fault
                self.assertEqual(self.boot().state, "off")
                self.assertEqual(self.i2c.registers[(0x6F, 5)], b"\xc8")
                self.assertEqual(self.uart.goals, [])

    def test_measured_motion_and_unloaded_centre_offset_remain_ready(self):
        self.uart.positions = {1: 508, 2: 672}
        body = self.boot()
        self.uart.follows = False
        self.uart.load = {1: 75, 2: 90}
        for step, (yaw, pitch) in enumerate(((508, 672), (511, 669), (512, 667), (513, 667),
                                             (514, 667), (514, 667), (514, 667))):
            self.uart.positions = {1: yaw, 2: pitch}
            body.update(3, 2, 1400 + step * 80)
        self.assertEqual(body.sent, [518, 666])
        for now in range(1960, 3201, 80):
            self.uart.positions = {1: 512, 2: 667}
            before = len(self.uart.frames)
            body.update(0, 0, now)
            reads = [frame for frame in self.uart.frames[before:] if frame[4] == 2]
            self.assertEqual([(frame[2], frame[5], frame[6]) for frame in reads],
                             [(1, 56, 15), (2, 56, 15)])
        self.assertEqual(body.sent, [508, 672])
        self.assertEqual(body.state, "ready")

    def test_frozen_loaded_axis_cuts_power_and_remains_off(self):
        body = self.boot()
        self.uart.follows = False
        self.uart.load[1] = 0x400 | 700
        for now in range(1400, 2041, 80):
            body.update(12, 0, now)
        self.assertEqual(body.state, "off")
        self.assertIn("stalled on axis 1", body.error)
        self.assertEqual(self.i2c.writes[-1], (0x6F, 5, b"\xc8"))
        self.assertEqual(self.uart.goals[2:], [(1, 458, True), (1, 465, True)])
        body.update(-12, 6, 8000)
        self.assertEqual(len(self.uart.goals), 4)

    def test_pitch_current_detects_a_jam_and_reversal_resets_confirmation(self):
        body = self.boot()
        self.uart.follows = False
        self.uart.current[2] = 0x8000 | 360
        for now in range(1400, 1641, 80):
            body.update(0, 6, now)
        self.assertEqual(body.stall_samples[1], 1)
        body.update(0, -6, 1720)
        self.assertEqual(body.stall_samples[1], 0)
        for now in range(1800, 2601, 80):
            body.update(0, -6, now)
        self.assertIn("stalled on axis 2", body.error)

    def test_running_axis_feedback_loss_cuts_power(self):
        body = self.boot()
        self.uart.fault = "timeout"
        body.update(3, 2, 1400)
        self.assertEqual(body.state, "off")
        self.assertIn("timeout", body.error)
        self.assertEqual(self.i2c.writes[-1], (0x6F, 5, b"\xc8"))

    def test_programmed_limits_ticks_wrap_and_unexpected_displacement(self):
        self.uart.limits[2] = (720, 740)
        body = self.boot(start=64300)
        self.assertEqual(body.state, "ready")
        for since_boot in range(1400, 2361, 80):
            body.update(0, 6, (64300 + since_boot) % 65536)
        self.assertEqual(self.uart.positions[2], 720)
        self.uart.positions[1] += 100
        body.update(0, 0, (64300 + 2440) % 65536)
        self.assertEqual(body.state, "off")
        self.assertIn("outside", body.error)


if __name__ == "__main__":
    unittest.main()
