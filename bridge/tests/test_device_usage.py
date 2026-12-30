import asyncio
import json
import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

with patch.dict(sys.modules, M5=SimpleNamespace(), network=SimpleNamespace()):
    from device import main as screen


LABELS = json.loads((Path(screen.__file__).parent / "zh-CN.json").read_text())


class SyncTests(unittest.TestCase):
    def test_first_read_is_immediate_and_live_refresh_waits_fifteen_minutes(self):
        desk = screen.Desk(LABELS)
        payload = {"cards": [], "status": "live"}
        with patch.object(screen, "valid_settings", return_value=True), \
                patch.object(screen, "wifi_profile", return_value=None), \
                patch.object(screen, "read_bridge", new=AsyncMock(return_value=payload)) as read, \
                patch.object(screen.asyncio, "sleep", side_effect=RuntimeError("stop")) as sleep:
            with self.assertRaisesRegex(RuntimeError, "stop"):
                asyncio.run(screen.sync(desk, {}))
        read.assert_awaited_once()
        sleep.assert_awaited_once_with(900)


class DailyUsageTests(unittest.TestCase):
    def test_beijing_date_is_independent_of_device_timezone(self):
        for hours in (8, -7):
            with self.subTest(hours=hours), patch.object(
                    screen.time, "localtime", lambda seconds: time.gmtime(seconds + hours * 3600)):
                stamp = "2026-12-11T17:33:00+08:00"
                epoch = screen.stamp_epoch(stamp)
                self.assertEqual(epoch, screen.stamp_epoch("2026-12-11T02:33:00-07:00"))
                self.assertEqual(screen.local_day(epoch), "2026-12-11")
                self.assertEqual(screen.short_time(stamp), "12-11 17:33")
                midnight = screen.stamp_epoch("2026-12-11T16:00:00Z")
                self.assertEqual(screen.local_day(midnight - 1), "2026-12-11")
                self.assertEqual(screen.local_day(midnight), "2026-12-12")

    def test_daily_usage_remains_independent_of_quota_status(self):
        usage = {"day": "2026-12-11", "tokens": 12}
        for status in ("live", "stale", "offline"):
            desk = screen.Desk(LABELS)
            with self.subTest(status=status), patch.object(screen.time, "ticks_ms", return_value=100, create=True):
                desk.receive({"cards": [], "status": status, "todayUsage": usage,
                              "syncedAt": "2026-12-10T08:00:00Z", "servedAt": "2026-12-11T10:00:00Z"})
                desk.selected = screen.TOTAL_VIEW
                rows = desk.usage_rows(desk.clock_epoch)
                self.assertIn((LABELS["detailUi"]["tokens"], "12"), rows)
                tomorrow = screen.stamp_epoch("2026-12-11T16:00:00Z")
                self.assertNotIn((LABELS["detailUi"]["tokens"], "12"), desk.usage_rows(tomorrow))

    def test_legacy_bridge_date(self):
        desk = screen.Desk(LABELS)
        with patch.object(screen.time, "ticks_ms", return_value=100, create=True):
            desk.receive({"cards": [], "status": "live", "syncedAt": "2026-12-11T09:33:00Z",
                          "todayUsage": {"day": "2026-12-11", "tokens": 0}})
        self.assertEqual(screen.local_day(desk.clock_epoch), "2026-12-11")
        self.assertEqual(desk.total_usage["tokens"], 0)

    def test_tile_renders_real_zero_and_no_missing_glyph(self):
        def strings(usage):
            frame = Mock()
            screen.usage_tile(frame, usage, LABELS)
            return [call.args[1] for call in frame.label.call_args_list]

        populated = strings({"tokens": 276338002, "requests": 2301})
        self.assertIn("276.34M", populated)
        self.assertIn("2,301", populated)
        self.assertNotIn(LABELS["usageWaiting"], populated)
        self.assertIn("0", strings({"tokens": 0}))
        self.assertEqual(strings({}), [LABELS["detailUi"]["todayTitle"], LABELS["usageWaiting"]])


if __name__ == "__main__":
    unittest.main()
