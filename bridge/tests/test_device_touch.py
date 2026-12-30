import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.dict(sys.modules, M5=SimpleNamespace(), network=SimpleNamespace()):
    from device import main as screen
    from device.main import TouchGesture, font_runs


class ScreenInputTests(unittest.TestCase):
    def setUp(self):
        clock = patch.object(screen.time, "ticks_diff", lambda a, b: a - b, create=True)
        clock.start()
        self.addCleanup(clock.stop)

    def sequence(self, frames, guard=None):
        touch = Mock()
        reader = TouchGesture()
        reader.guarded_until = guard
        for stamp, point in frames:
            touch.getCount.return_value = int(point is not None)
            touch.getDetail.return_value = (0, 0, 0, 0, bool(point))
            if point:
                touch.getX.return_value, touch.getY.return_value = point
            self.assertIsNone(reader.read(touch, stamp))
        touch.getCount.return_value = 0
        self.assertIsNone(reader.read(touch, stamp + 6))
        start, end = reader.read(touch, stamp + 6 + screen.RELEASE_MS)
        return start, end, reader.allow_tap

    def test_partial_swipes_and_rebound_never_open_cards(self):
        desk = screen.Desk({})
        desk.cards = [{"id": str(n)} for n in range(6)]
        for trace in ([(0, (165, 145)), (15, (147, 144))],
                      [(0, (165, 145)), (15, (105, 145)), (34, (165, 146))],
                      [(0, (165, 145))]):
            start, end, tap = self.sequence(trace)
            self.assertFalse(tap)
            desk.gesture(start, end, 90, tap)
            self.assertIsNone(desk.selected)
            self.assertEqual(desk.page, 0)

    def test_brief_gap_and_trailing_touch_make_one_page_turn(self):
        desk = screen.Desk({})
        desk.cards = [{"id": str(n)} for n in range(6)]
        start, end, tap = self.sequence([(0, (350, 150)), (10, None), (22, (291, 147)), (42, (183, 150))])
        desk.gesture(start, end, 82, tap)
        self.assertEqual(desk.page, 1)
        for t, expected in ((96, None), (245, "3")):
            start, end, tap = self.sequence([(t, (172, 150)), (t + 15, (172, 150))], 187)
            desk.gesture(start, end, t + 60, tap)
            self.assertEqual(desk.selected, expected)

    def test_glide_stops_at_edges_and_on_contact(self):
        desk = screen.Desk({})
        desk.detail_page = Mock()
        desk.detail_page.limit.return_value = 400
        scroll = screen.DetailScroll()
        touch = Mock(start=(160, 300), last=(160, 300))
        scroll.drag(desk, touch, 0)
        touch.last = (160, 240)
        scroll.drag(desk, touch, 40)
        self.assertEqual(desk.scroll, 60)
        scroll.release(desk, 85)
        scroll.advance(desk, 117)
        self.assertGreater(desk.scroll, 60)
        scroll.begin()
        self.assertFalse(scroll.coasting)
        desk.scroll = 399
        scroll.speed = 1100
        scroll.sampled = 150
        scroll.release(desk, 175)
        scroll.advance(desk, 205)
        self.assertEqual(desk.scroll, 400)
        self.assertFalse(scroll.coasting)

    def test_zero_level_keeps_slider_reachable(self):
        desk = screen.Desk({})
        desk.screen = Mock()
        desk.prefs = Mock()
        desk.brightness(16, True)
        self.assertEqual(desk.level, 0)
        desk.prefs.set_i32.assert_called_once_with("level", 0)
        self.assertGreater(desk.screen.setBrightness.call_args.args[0], 0)
        desk.brightness(164)
        self.assertEqual(desk.level, 33)

    def test_release_frame_keeps_last_pressed_coordinates(self):
        gesture = TouchGesture()
        touch = Mock()
        touch.getCount.return_value = 1
        touch.getDetail.return_value = (0, 0, 0, 0, True)
        touch.getX.side_effect = (350, 110, -1)
        touch.getY.side_effect = (201, 198, -1)
        for stamp in (0, 12, 24):
            self.assertIsNone(gesture.read(touch, stamp))
        touch.getDetail.return_value = (0, 0, 0, 0, False)
        self.assertIsNone(gesture.read(touch, 32))
        self.assertEqual(gesture.read(touch, 68), ((350, 201), (110, 198)))
        touch.getCount.return_value = 0
        self.assertIsNone(gesture.read(touch, 80))

    def test_tap_ends_when_driver_drops_touch_count(self):
        gesture = TouchGesture()
        touch = Mock()
        touch.getCount.side_effect = (1, 1, 0, 0)
        touch.getDetail.return_value = (0, 0, 0, 0, True)
        touch.getX.return_value, touch.getY.return_value = 440, 30
        self.assertIsNone(gesture.read(touch, 0))
        self.assertIsNone(gesture.read(touch, 12))
        self.assertIsNone(gesture.read(touch, 18))
        self.assertEqual(gesture.read(touch, 52), ((440, 30), (440, 30)))

    def test_font_runs_keep_currency_and_digits_together(self):
        self.assertEqual(list(font_runs("余额 $102.34")), [("余额", False), (" $102.34", True)])
        self.assertEqual(list(font_runs("")), [])

    def test_punctuation_uses_supported_latin_glyphs(self):
        runs = list(font_runs("A \u00b7 B\u2014C\u3002\uff08\u00a012%\uff09"))
        self.assertEqual(runs, [("A / B--C.( 12%)", True)])

    def test_volume_commits_only_on_release_and_leaves_brightness_alone(self):
        desk = screen.Desk({})
        desk.work = Mock()
        desk.drawer = "center"
        desk.volume(200)
        desk.volume(400)
        desk.work.audio.adjust.assert_not_called()
        desk.gesture((80, 410), (440, 412), 120)
        desk.work.audio.adjust.assert_called_once_with(desk, 95, preview=True)
        self.assertIsNone(desk.volume_drag)
        self.assertEqual(desk.level, 70)
        desk.gesture((315, 420), (316, 280), 240)
        self.assertEqual(desk.drawer, "")
        desk.work.audio.adjust.assert_called_once()

    def test_controls_preserve_page_and_require_confirmation(self):
        desk = screen.Desk({})
        desk.body = Mock()
        desk.wake = Mock()
        desk.prefs = Mock()
        desk.cards = [{"id": str(n)} for n in range(6)]
        desk.gesture((330, 190), (65, 201), 0)
        self.assertEqual(desk.page, 1)
        desk.gesture((240, 6), (242, 150), 1)
        self.assertEqual(desk.drawer, "center")
        desk.gesture((80, 113), (80, 113), 2)
        self.assertEqual(desk.drawer, "wifi")
        desk.gesture((12, 95), (135, 104), 3)
        self.assertEqual(desk.drawer, "center")
        desk.gesture((100, 254), (100, 254), 4)
        desk.body.begin_alignment.assert_not_called()
        desk.gesture((24, 27), (24, 27), 5)
        desk.gesture((310, 130), (310, 130), 6)
        desk.wake.set.assert_called_once()
        desk.gesture((100, 380), (475, 381), 7)
        self.assertEqual(desk.level, 100)
        desk.prefs.set_i32.assert_called_once_with("level", 100)
        desk.gesture((280, 447), (280, 138), 8)
        self.assertFalse(desk.drawer)
        self.assertEqual(desk.page, 1)
        desk.gesture((95, 147), (95, 147), 9)
        self.assertEqual(desk.selected, "3")
        desk.gesture((8, 147), (85, 147), 10)
        self.assertIsNone(desk.selected)
        self.assertEqual(desk.page, 1)

    def test_low_warning_matches_rounded_percent(self):
        self.assertTrue(screen.panel.low(30.48))
        self.assertFalse(screen.panel.low(30.5))
        self.assertFalse(screen.panel.low(None))

    def test_robot_and_daily_card_open_from_overview(self):
        desk = screen.Desk({})
        with patch.object(screen.time, "ticks_add", lambda a, b: a + b, create=True):
            desk.gesture((45, 30), (45, 30), 100)
        self.assertEqual(desk.face_until, 4300)
        desk.gesture((240, 240), (240, 240), 200)
        self.assertIsNone(desk.face_until)
        desk.gesture((350, 345), (350, 345), 300)
        self.assertIs(desk.selected, screen.TOTAL_VIEW)
        desk.gesture((27, 30), (27, 30), 400)
        self.assertIsNone(desk.selected)
