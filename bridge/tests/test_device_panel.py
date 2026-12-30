import json
import sys
import unittest
import zlib
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.dict(sys.modules, M5=SimpleNamespace(), network=SimpleNamespace()):
    from device import main as screen
    from device import panel, stackchan_body


class PanelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = Path(screen.__file__).parent
        with (path / "panel.bin").open("rb") as stream:
            entries = json.loads(stream.readline())
            cls.raw_length = len(zlib.decompress(stream.read(), 12))
        cls.expected = sum(w * h * 2 for _, w, h, _ in entries)
        cls.assets = {name: (name, advance, h) for name, _, h, advance in entries}
        cls.labels = json.loads((path / "zh-CN.json").read_text())

    def setUp(self):
        self.desk = screen.Desk(self.labels)
        self.desk.assets = self.assets
        self.desk.status = "live"
        gfx = SimpleNamespace(FrameBuffer=Mock(), RGB565=1)
        context = patch.dict(sys.modules, framebuf=gfx)
        context.start()
        self.addCleanup(context.stop)

    def test_asset_lengths_and_dial_states(self):
        self.assertEqual(self.raw_length, self.expected)
        self.assertTrue(all("arc-" + str(v) in self.assets for v in range(101)))

    def test_both_pages_and_daily_card(self):
        self.desk.cards = [
            {"name": "Cursor", "windows": [{"name": part, "remaining": 99} for part in
                                          ("Cursor Models", "Other Models", "Grok Bot", "Total")]},
            {"name": "ChatGPT", "windows": [{"name": "7 days", "remaining": 40}], "resets": {"count": 1}},
            {"name": "Antigravity", "windows": [{"name": group + " \u00b7 " + period, "remaining": 30.4}
                                               for group in ("Gemini", "Claude & GPT")
                                               for period in ("7 days", "5 hours")]},
            {"name": "DeepSeek", "balances": [{"amount": 102.34, "display": "$102.34"}]},
            {"provider": "kiro", "name": self.labels["panel"]["kiroName"], "readError": True},
            {"provider": "ccmax", "name": self.labels["panel"]["ccName"], "balances": [{"amount": 146, "unit": "$"}]},
        ]
        self.desk.total_usage = {"day": "1970-01-01", "tokens": 63374201, "input": 4567000,
                                 "output": 123032, "cacheHitRate": 92.13, "requests": 600, "cost": 32, "costCurrency": "USD"}
        for page in (0, 1):
            self.desk.page = page
            frame = screen.overview(self.desk, 0)
            self.assertEqual(frame.native, [])
            self.assertEqual(frame.moving, [])
        self.assertEqual(screen.card_origin(3), (245, 273))
        self.assertEqual(screen.card_slot(456, 457), 3)

    def test_overflow_scrolls_only_the_name(self):
        self.desk.cards = [{"name": "Cursor", "windows": [{"name": "Model " * 8, "remaining": 100}]}]
        frame = screen.overview(self.desk, 0)
        self.assertEqual(len(frame.moving), 1)
        self.assertEqual(frame.moving[0][:3], ("label", "Model " * 8, 24))
        self.assertFalse(frame.native)

    def test_caption_switches_only_at_zero(self):
        frame = panel.Frame(self.assets)
        title = self.labels["panel"]["brightness"]
        with patch.object(frame, "label", wraps=frame.label) as draw:
            for level in (0, 1, 15, 32, 33, 34, 35, 70, 100):
                draw.reset_mock()
                frame.slider(level, title)
                style, text = draw.call_args_list[0].args[:2]
                self.assertEqual(style == "light", level == 0)
                self.assertEqual(text, title)
                self.assertFalse(frame.native)

    def test_all_settings_glyphs(self):
        for state in ("center", "wifi", "servo", "align", "result", "error"):
            self.desk.drawer = state
            frame = panel.Frame(self.assets)
            if state == "center":
                frame.control(self.desk)
            else:
                frame.settings(self.desk)
            self.assertFalse(frame.native, state)
            self.assertFalse(frame.moving, state)

    def test_both_sliders_have_complete_glyphs_and_distinct_targets(self):
        frame = panel.Frame(self.assets)
        for volume, key, top in ((False, "brightness", panel.BRIGHTNESS_TOP),
                                 (True, "volume", panel.VOLUME_TOP)):
            self.assertEqual(panel.slider_at(top + 29), key)
            for level in (0, 1, 12, 33, 79, 80, 88, 93, 99, 100):
                frame.slider(level, self.labels["panel"][key], volume)
                self.assertFalse(frame.native)
                self.assertFalse(frame.moving)
        self.assertIsNone(panel.slider_at(455))

    def test_light_picker_preview_apply_and_back(self):
        with patch.object(stackchan_body.time, "ticks_ms", return_value=0, create=True):
            lights = stackchan_body.BodyLights(Mock())
        desk = self.desk
        desk.body = SimpleNamespace(lights=lights, light_error=None)
        desk.prefs = Mock()
        desk.drawer = "center"

        def tap(x, y):
            desk.gesture((x, y), (x, y), 350)

        tap(312, 263)
        self.assertEqual(desk.drawer, "light")
        for group, modes in enumerate(lights.groups):
            tap(90 + group * 150, 102)
            for slot, mode in enumerate(modes):
                tap(100 + slot % 2 * 230, 171 + slot // 2 * 82)
                self.assertEqual(desk.light_preview, mode)
                self.assertEqual(lights.mode, mode)
                frame = panel.Frame(self.assets)
                frame.settings(desk)
                self.assertFalse(frame.native or frame.moving)
        desk.gesture((470, 270), (370, 270), 450)
        self.assertEqual((desk.drawer, lights.mode), ("center", 0))
        desk.prefs.commit.assert_not_called()
        tap(312, 263)
        tap(390, 102)
        tap(110, 330)
        tap(335, 36)
        self.assertEqual(lights.touched, 350)
        tap(255, 433)
        desk.prefs.set_i32.assert_called_once_with("light", lights.auto)
        desk.prefs.commit.assert_called_once()
        tap(312, 263)
        self.assertEqual(desk.light_group, 2)
        tap(340, 330)
        tap(70, 419)
        self.assertEqual((desk.drawer, lights.mode), ("center", lights.auto))
        tap(312, 263)
        tap(340, 330)
        desk.prefs.commit.side_effect = OSError()
        tap(245, 422)
        self.assertEqual((desk.drawer, lights.mode, desk.feedback), ("error", lights.auto, "saveFailed"))

