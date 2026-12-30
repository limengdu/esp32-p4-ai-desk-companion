import unittest

from device.companion_motion import GESTURES, HEAD_DELAY, REST, SCORES, Motion


class MotionTests(unittest.TestCase):
    def test_first_idle_turns_cover_both_sides_after_greeting(self):
        motion = Motion(0)
        motion.stroke(0, True)
        motion.update(SCORES[2][-1][0] + HEAD_DELAY)
        for _ in range(6):
            turns = []
            for _ in range(2):
                now = motion.next_move
                motion.update(now)
                turns.append(motion.update(now + 1700)[3])
                motion.update(now + SCORES[0][-1][0] + HEAD_DELAY)
            self.assertEqual(sorted(turns), [-26, 26])
            while motion.remaining:
                now = motion.next_move
                motion.update(now)
                motion.update(now + SCORES[motion.index][-1][0] + HEAD_DELAY)

    def test_repeated_head_strokes_alternate_tilt_direction(self):
        motion = Motion(0)
        angles = []
        for now in range(0, 12000, 3000):
            motion.stroke(now, False)
            angles.append(motion.update(now + 1550)[3])
        self.assertEqual(angles, [-19, 19, -19, 19])

    def test_pet_variety_eye_lead_and_return(self):
        motion = Motion(0)
        previous = None
        now = 0
        for _ in range(4):
            names = set()
            for _ in GESTURES:
                motion.pet(now)
                mid = motion.update(now + HEAD_DELAY - 1)
                name = mid[-1]
                self.assertNotEqual(name, previous)
                self.assertNotEqual(mid[:2], REST[:2])
                self.assertEqual(mid[3:5], REST[3:5])
                active = motion.update(now + 680)
                self.assertNotEqual(active[3:5], REST[3:5])
                now += SCORES[GESTURES.index(name)][-1][0] + HEAD_DELAY
                self.assertEqual(motion.update(now)[3:], (0, 0, "idle"))
                previous = name
                names.add(name)
            self.assertEqual(names, set(GESTURES))

    def test_touch_mid_motion_starts_at_current_head_position(self):
        motion = Motion(0)
        motion.pet(0)
        before = motion.update(610)[3:5]
        motion.pet(610)
        self.assertEqual(motion.update(610 + HEAD_DELAY)[3:5], before)

    def test_body_strokes_drive_the_head_from_its_current_pose(self):
        motion = Motion(0)
        motion.stroke(0, True)
        self.assertEqual(motion.update(710)[-1], "nod")
        before = motion.update(710)[3:5]
        motion.stroke(710, False)
        self.assertEqual(motion.update(710 + HEAD_DELAY)[3:5], before)
        self.assertEqual(motion.update(1350)[-1], "tilt")
        self.assertEqual(motion.update(3800)[3:], (0, 0, "idle"))

    def test_idle_gaps_and_travel_limits(self):
        motion = Motion(0)
        ended = 0
        peaks = {"peek-left": (3, -26), "peek-right": (3, 26), "nod": (4, 10), "bounce": (4, -13)}
        for _ in range(3 * len(GESTURES)):
            start = motion.next_move
            self.assertTrue(22 * 60000 <= start - ended <= 28 * 60000)
            self.assertEqual(motion.update(start - 1)[3:], (0, 0, "idle"))
            name = motion.update(start)[-1]
            self.assertIn(name, GESTURES)
            ended = start + SCORES[motion.index][-1][0] + HEAD_DELAY
            samples = 0
            for now in range(start, ended, 23):
                pose = motion.update(now)
                x, y, opening, yaw, pitch, _ = pose
                self.assertTrue(-1 <= x <= 1 and -1 <= y <= 1 and 0 <= opening <= 1)
                self.assertTrue(-26 <= yaw <= 26 and -13 <= pitch <= 10)
                if name in peaks:
                    channel, target = peaks[name]
                    samples += pose[channel] == target
            if name in peaks:
                self.assertGreaterEqual(samples * 23, 700 if name.startswith("peek") else 260)
            self.assertEqual(motion.update(ended)[3:], (0, 0, "idle"))

    def test_touch_restarts_the_idle_timer(self):
        motion = Motion(0)
        tap = motion.next_move - 100
        motion.pet(tap)
        end = tap + SCORES[motion.index][-1][0] + HEAD_DELAY
        motion.update(end)
        self.assertTrue(22 * 60000 <= motion.next_move - end <= 28 * 60000)
