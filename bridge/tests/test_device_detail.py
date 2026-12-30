import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

with patch.dict(sys.modules, M5=SimpleNamespace(), network=SimpleNamespace()):
    from device import main as screen
    from device import detail_view

LABELS = json.loads((Path(screen.__file__).parent / "zh-CN.json").read_text())


class DetailsTests(unittest.TestCase):
    def setUp(self):
        self.desk = screen.Desk(LABELS)
        self.desk.cards = [
            {"id": "a", "name": "Cursor", "plan": "Ultra", "windows": [
                {"name": "Weekly", "remaining": 73, "used": 27, "resetsAt": "2026-12-12T10:02:00Z",
                 "holds": {"tokens": 15000, "routed": {"calls": 3}}},
            ], "resets": {"count": 2, "expiries": ["2026-12-13T10:02:00Z"]}},
            {"id": "b", "name": "Second", "balances": [{"name": "Balance", "unit": "USD", "amount": 1}]},
        ]
        self.desk.select("a")

    def paint(self, lcd=None):
        with patch.object(screen, "typeset", side_effect=lambda lcd, value, size, *point: len(value) * size // 2), patch.object(screen, "text"):
            screen.render(self.desk, lcd or Mock(), False, 0)
        return self.desk.detail_page

    def test_estimate_expands_from_its_touch_target(self):
        page = self.paint()
        self.assertIn(73, [value for _, kind, value in page.items if kind == "bar"])
        left, top, right, bottom, _ = next(t for t in page.targets if t[-1] == "w0")
        point = ((left + right) // 2, detail_view.TOP + (top + bottom) // 2)
        self.desk.gesture(point, point, 0)
        values = [value[0] for _, kind, value in self.paint().items if kind == "text"]
        self.assertIn("15,000", values)
        self.desk.gesture(point, point, 2)
        self.assertNotIn("w0", self.desk.opened)

    def test_vertical_drag_preserves_account_and_edges_return(self):
        self.desk.cards[0]["windows"] *= 4
        page = self.paint()
        self.assertGreater(page.limit(), 0)
        self.assertTrue(self.desk.drag_detail((150, 360), (151, 300)))
        self.assertEqual(self.desk.scroll, min(60, page.limit()))
        self.desk.gesture((150, 360), (151, 285), 10)
        self.assertIsNone(self.desk.drag_origin)
        self.desk.gesture((90, 230), (310, 235), 11)
        self.assertEqual(self.desk.selected, "a")
        self.assertEqual(self.desk.scroll, min(75, page.limit()))
        self.desk.gesture((14, 190), (90, 190), 12)
        self.assertIsNone(self.desk.selected)
        self.desk.select("b")
        self.desk.gesture((466, 191), (380, 191), 13)
        self.assertIsNone(self.desk.selected)

    def test_drag_reverses_immediately_at_bounds_and_keeps_fixed_bands(self):
        self.desk.cards[0]["windows"] *= 4
        lcd = Mock()
        page = self.paint(lcd)
        viewport = self.desk.viewport
        cache = page.cache
        lcd.newCanvas.assert_called_once_with(480, detail_view.HEIGHT, 16, True)
        self.desk.dirty = False
        lcd.reset_mock()
        start = (135, 180)
        self.assertFalse(self.desk.drag_detail(start, (134, 183)))
        self.assertTrue(self.desk.drag_detail(start, (134, 210)))
        self.assertEqual(self.desk.scroll, 0)
        self.desk.drag_detail(start, (134, 204))
        self.assertEqual(self.desk.scroll, 6)
        screen.scroll_detail(self.desk, lcd)
        cache.push.assert_called_once_with(0, -6)
        viewport.push.assert_called_once_with(0, detail_view.TOP)
        lcd.fillRect.assert_not_called()
        lcd.drawString.assert_not_called()
        self.desk.gesture(start, (134, 204), 10)
        self.assertFalse(self.desk.dirty)
        self.assertFalse(self.desk.opened)
        self.desk.select("b")
        cache.delete.assert_called_once()

    def test_long_page_uses_only_viewport(self):
        self.desk.cards[0]["windows"] *= 24
        lcd = Mock()
        page = self.paint(lcd)
        self.assertIsNone(page.cache)
        lcd.reset_mock()
        self.desk.scroll = page.limit()
        with patch.object(screen, "typeset", return_value=0):
            screen.scroll_detail(self.desk, lcd)
        lcd.fillRect.assert_not_called()
        self.desk.viewport.push.assert_called_once_with(0, detail_view.TOP)

    def test_window_keeps_reset_on_right_and_family_once(self):
        self.desk.cards[0]["windows"][0].update(name="Claude & GPT \u00b7 5 hours", pool="Claude & GPT")
        items = [(y, v) for y, k, v in self.paint().items if k == "text"]
        self.assertTrue(any(v[0] == "Claude & GPT " + LABELS["fiveHours"] for _, v in items))
        self.assertNotIn(LABELS["pool"], [v[0] for _, v in items])
        row = next(y for y, v in items if v[0].startswith(LABELS["used"]))
        self.assertTrue(any(y == row and v[0].startswith(LABELS["resetsAt"]) and v[-1] for y, v in items))
        self.assertTrue(all(v[2] >= 22 for _, v in items))

    def test_all_daily_fields_fit_one_screen(self):
        self.desk.select(screen.TOTAL_VIEW)
        self.desk.total_usage = dict(day="1970-01-01", tokens=123456789, input=1234, output=3456,
                                     cacheRead=123456, cacheWrite=789, requests=100, errors=0,
                                     unpriced=0, cacheHitRate=95.3, cost=122.5, costCurrency="USD")
        page = self.paint()
        self.assertEqual(page.limit(), 0)
        rows = [v for _, k, v in page.items if k == "text"]
        self.assertEqual(len(rows), 22)
        self.assertTrue(all(v[2] >= 24 for v in rows))

    def test_daily_layout_and_empty_state(self):
        self.desk.select(screen.TOTAL_VIEW)
        self.desk.total_usage = {"day": "1970-01-01", "tokens": 1000003, "errors": 0, "cost": 0.04, "costCurrency": "USD"}
        parts = [value for _, kind, value in self.paint().items if kind == "text"]
        self.assertEqual([v[0] for v in parts[:4]], [LABELS["usageDay"], "1970-01-01", LABELS["detailUi"]["tokens"], "1,000,003"])
        self.assertTrue(all(parts[n][-1] for n in range(1, len(parts), 2)))
        self.assertEqual(parts[-1][0], "$0.04")
        self.desk.total_usage = None
        self.desk.detail_page = None
        values = [v[0] for _, kind, v in self.paint().items if kind == "text"]
        self.assertEqual(values, [LABELS["detailUi"]["noTotalUsage"]])


if __name__ == "__main__":
    unittest.main()
