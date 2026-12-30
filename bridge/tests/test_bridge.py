import json
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import Mock, patch

import server


class QuotaTests(unittest.TestCase):
    def test_claudebar_matches_both_pools_and_preserves_other_cards(self):
        quotas = [
            {"type": "session", "windowSeconds": 18000, "percentRemaining": 100},
            {"type": "weekly", "windowSeconds": 604800, "percentRemaining": 42.5,
             "resetsAt": 1797213912},
            {"type": "model", "name": "Claude 5h", "windowSeconds": 18000, "percentRemaining": 0},
            {"type": "model", "name": "Claude 7d", "windowSeconds": 604800, "percentRemaining": 24},
        ]
        original = {"provider": "agy-cli", "readError": True, "windows": [
            {"name": "Gemini · 7 days", "resetsAt": "2026-12-14T02:05:12Z", "holds": {"tokens": 45}},
            {"name": "Gemini · 5 hours", "resetsAt": "2026-12-13T00:00:00Z", "holds": {"tokens": 99}}
        ]}
        other = {"provider": "other", "windows": [{"name": "Weekly", "remaining": 33}]}
        rows = [other, original]
        before = server.display_cards(rows, b"salt")
        with patch.object(server, "read_claudebar", return_value=quotas):
            server.refresh_antigravity(rows)
        untouched, card = server.display_cards(rows, b"salt")
        self.assertEqual(untouched, before[0])
        self.assertEqual(card["id"], before[1]["id"])
        self.assertEqual(card["quotaSource"], "claudebar-cli")
        self.assertFalse(card["readError"])
        self.assertEqual([w["remaining"] for w in card["windows"]], [42.5, 100, 24, 0])
        self.assertEqual([w["used"] for w in card["windows"]], [57.5, 0, 76, 100])
        self.assertEqual(card["windows"][0]["holds"]["tokens"], 45)
        self.assertIsNone(card["windows"][1]["resetsAt"])
        self.assertIsNone(card["windows"][1]["holds"])

    def test_unavailable_incomplete_or_ambiguous_quota_keeps_magpie(self):
        row = {"provider": "agy-cli", "windows": [{"name": "Week", "remaining": 14}]}
        partial = [{"type": "weekly", "windowSeconds": 604800, "percentRemaining": 1}]
        with patch.object(server, "read_claudebar", side_effect=[partial, OSError(), []]) as read:
            for _ in range(3):
                rows = [dict(row)]
                server.refresh_antigravity(rows)
                self.assertEqual(rows, [row])
            server.refresh_antigravity([row, dict(row)])
            server.refresh_antigravity([{"provider": "other"}])
            self.assertEqual(read.call_count, 3)

    def test_balance_formats_and_absent_balance(self):
        for raw, amount, unit in (("¥0.00", 0, "¥"), ("$1,024.09", 1024.09, "$"), ("2.50 EUR", 2.5, "EUR")):
            with self.subTest(raw=raw):
                self.assertEqual(server.balance_values(raw), [{"name": "Balance", "amount": amount, "unit": unit}])
        self.assertEqual(server.balance_values("Unknown"), [])

    def test_deepseek_keeps_the_source_value_and_displays_a_dollar_sign(self):
        for raw, amount, unit, display in (
                ("¥102.34", 102.34, "¥", "$102.34"),
                ("0.001250 CNY", 0.00125, "CNY", "$0.001250"),
                ("RMB -1,234.50", -1234.50, "RMB", "$-1,234.50"),
                ("0元", 0, "元", "$0")):
            with self.subTest(raw=raw):
                row = {"provider": "DeepSeek", "balance": raw}
                self.assertEqual(server.display_cards([row], b"salt")[0]["balances"],
                                 [{"name": "Balance", "amount": amount, "unit": unit, "display": display}])
        for provider, raw, unit in (("DeepSeek", "$102.34", "$"), ("other", "¥102.34", "¥"),
                                    ("DeepSeek", "102.34 JPY", "JPY")):
            self.assertEqual(server.balance_values(raw, provider),
                             [{"name": "Balance", "amount": 102.34, "unit": unit}])

    def test_private_fields_and_duplicate_labels(self):
        address = "one@example.invalid"
        row = {
            "provider": "provider", "name": address, "user": address, "private": address,
            "readError": address, "windows": [{"name": "Week", "remaining": 0, "holdsWhy": address}],
            "resets": {"count": 1, "each": [{"id": address, "until": "2026-12-01T00:00:00Z"}]},
        }
        cards = server.display_cards([row, dict(row, user="two@example.invalid")], b"test")
        self.assertNotIn(address, json.dumps(cards))
        self.assertEqual([c["name"] for c in cards], ["provider #1", "provider #2"])
        self.assertNotEqual(cards[0]["id"], cards[1]["id"])
        self.assertEqual(cards[0]["windows"][0]["remaining"], 0)
        self.assertTrue(cards[0]["readError"])
        self.assertEqual(len(cards[0]["resets"]["expiries"]), 1)

    def test_cache_preserves_the_last_success_including_an_empty_result(self):
        upstream = Mock(side_effect=[OSError(), [], OSError()])
        cache = server.QuotaCache(upstream)
        self.assertEqual(cache.get(), {"status": "offline", "syncedAt": None, "cards": [], "todayUsage": None})
        cache.next_read = 0
        good = cache.get()
        self.assertEqual(good["status"], "live")
        self.assertEqual(cache.get(), good)
        cache.next_read = 0
        self.assertEqual(cache.get(), dict(good, status="stale"))
        self.assertEqual(upstream.call_count, 3)


class TodayUsageTests(unittest.TestCase):
    day = "2026-12-11"

    def ledger(self, **changes):
        data = {
            "period": "today", "series": [{"time": self.day + "T00:00:00+08:00"}],
            "calls": 5, "errors": 1, "input": 200, "output": 125, "cache_read": 600,
            "cache_write": 100, "cache_unknown": 100, "reasoning": 75,
            "cost": 0.12, "unpriced": 2,
            "rows": [{"account": "private@example.invalid", "session": "session-id"}],
            "by": {"provider": [{"id": "provider-id"}]},
        }
        return dict(data, **changes)

    def test_all_source_totals_are_projected_without_ledger_or_identities(self):
        with patch.object(server, "read_magpie", return_value=self.ledger()) as read:
            usage = server.read_today_usage(3425, self.day)
        read.assert_called_once_with(3425, "/v1/magpie/usage/requests?period=today&limit=1")
        self.assertEqual(usage, {
            "scope": "total", "day": self.day, "tokens": 1025, "requests": 5, "errors": 1,
            "input": 200, "output": 125, "cacheRead": 600, "cacheWrite": 100,
            "cost": 0.12, "costCurrency": "USD", "unpriced": 2, "cacheHitRate": 75,
        })

    def test_true_zeros_missing_values_and_unpriced_cost(self):
        raw = self.ledger(series=[], calls=0, errors=0, input=0, output=0, cache_read=0,
                          cache_write=0, cache_unknown=0, cost=0, unpriced=0)
        empty = server.usage_view(raw, self.day)
        self.assertEqual((empty["tokens"], empty["cost"], empty["requests"]), (0, 0, 0))
        self.assertIsNone(empty["cacheHitRate"])
        partial = server.usage_view(self.ledger(calls=3, unpriced=3, output=None), self.day)
        self.assertIsNone(partial["cost"])
        self.assertIsNone(partial["tokens"])
        self.assertEqual(partial["input"], 200)
        self.assertIsNone(server.usage_view(self.ledger(cache_unknown=900), self.day)["cacheHitRate"])
        self.assertEqual(server.usage_view(self.ledger(cache_read=0, cache_unknown=0), self.day)["cacheHitRate"], 0)
        self.assertEqual(server.usage_view(self.ledger(cost=0, unpriced=0), self.day)["cost"], 0)
        with self.assertRaises(ValueError):
            server.usage_view({"period": "today", "series": []}, self.day)

    def test_other_days_and_wrong_period_are_rejected(self):
        for data in (self.ledger(period="7d"), self.ledger(day="2026-12-10"),
                     self.ledger(series=[{"time": "2026-12-10T00:00:00+08:00"}])):
            with self.subTest(data=data), self.assertRaises(ValueError):
                server.usage_view(data, self.day)

    def test_usage_and_quotas_refresh_independently_across_failure_and_midnight(self):
        usage = server.usage_view(self.ledger(), self.day)
        tomorrow = "2026-12-12"
        next_usage = dict(usage, day=tomorrow, tokens=0)
        quota_reader = Mock(side_effect=[OSError(), []])
        usage_reader = Mock(side_effect=[usage, OSError(), next_usage])
        cache = server.QuotaCache(quota_reader, usage_reader)
        with patch.object(server, "local_day", return_value=self.day):
            self.assertEqual(cache.get()["todayUsage"], usage)
            self.assertEqual(cache.get()["status"], "offline")
            cache.next_read = 0
            self.assertEqual(cache.get()["status"], "live")
            usage_reader.assert_called_once_with(self.day)
        with patch.object(server, "local_day", return_value=tomorrow):
            same_cards = cache.get()
            self.assertIsNone(same_cards["todayUsage"])
            self.assertEqual(same_cards["status"], "live")
            cache.next_usage = 0
            self.assertEqual(cache.get()["todayUsage"], next_usage)
            quota_reader.assert_called_with()
            self.assertEqual(quota_reader.call_count, 2)

    def test_request_spanning_midnight_discards_yesterdays_result(self):
        yesterday = server.usage_view(self.ledger(), self.day)
        tomorrow = "2026-12-12"
        reader = Mock(side_effect=[yesterday, dict(yesterday, day=tomorrow)])
        cache = server.QuotaCache(lambda: [], reader)
        with patch.object(server, "local_day", side_effect=[self.day, tomorrow, tomorrow, tomorrow]):
            self.assertIsNone(cache.get()["todayUsage"])
            self.assertEqual(cache.get()["todayUsage"]["day"], tomorrow)


class ListenerTests(unittest.TestCase):
    def test_device_only_opens_one_authenticated_listener(self):
        token = server.secrets.token_urlsafe(32)
        args = ["server.py", "--device-only", "--device-bind", "192.168.1.20"]
        with patch("sys.argv", args), patch.object(server, "settings", return_value={"COMPANION_TOKEN": token}), \
                patch.object(server, "CompanionServer") as listener, patch("builtins.print"):
            server.main()
        listener.assert_called_once()
        address, cache, passed_token = listener.call_args.args
        self.assertEqual(address, ("192.168.1.20", 8747))
        self.assertIsInstance(cache, server.QuotaCache)
        self.assertEqual(passed_token, token)
        listener.return_value.__enter__.return_value.serve_forever.assert_called_once_with()

    def request(self, listener, path, headers=None, method="GET"):
        client = HTTPConnection(*listener.server_address, timeout=2)
        try:
            client.request(method, path, headers=headers or {})
            reply = client.getresponse()
            return reply.status, reply.read()
        finally:
            client.close()

    def start_listener(self, token=None):
        listener = server.CompanionServer(("127.0.0.1", 0), server.QuotaCache(lambda: []), token)
        thread = threading.Thread(target=listener.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(listener.server_close)
        self.addCleanup(listener.shutdown)
        return listener

    def test_preview_and_origin_checks(self):
        listener = self.start_listener()
        self.assertEqual(self.request(listener, "/")[0], 200)
        self.assertEqual(self.request(listener, "/api/quotas", {"Host": "unrelated.invalid"})[0], 403)
        self.assertEqual(self.request(listener, "/api/quotas", {"Origin": "https://unrelated.invalid"})[0], 403)
        self.assertEqual(self.request(listener, "/%2e%2e/server.py")[0], 404)
        self.assertEqual(json.loads(self.request(listener, "/api/quotas")[1])["cards"], [])

    def test_response_supplies_current_time_even_when_quotas_are_offline(self):
        listener = self.start_listener()
        listener.cache.read = Mock(side_effect=OSError)
        before = server.datetime.now(server.timezone.utc)
        first, second = [json.loads(self.request(listener, "/api/quotas")[1]) for _ in range(2)]
        after = server.datetime.now(server.timezone.utc)
        for response in (first, second):
            served = server.datetime.fromisoformat(response["servedAt"])
            self.assertEqual(served.tzinfo, server.timezone.utc)
            self.assertLessEqual(before, served)
            self.assertLessEqual(served, after)
            self.assertEqual(response["status"], "offline")
            self.assertIsNone(response["syncedAt"])
        self.assertLess(first["servedAt"], second["servedAt"])
        self.assertNotIn("servedAt", listener.cache.snapshot)

    def test_device_listener_only_serves_authenticated_quota_requests(self):
        token = server.secrets.token_urlsafe(32)
        listener = self.start_listener(token)
        authorization = {"Authorization": f"Bearer {token}"}
        self.assertEqual(self.request(listener, "/", authorization)[0], 404)
        self.assertEqual(self.request(listener, "/api/quotas")[0], 401)
        self.assertEqual(self.request(listener, "/api/quotas", authorization)[0], 200)
        self.assertEqual(self.request(listener, "/api/quotas", authorization, "HEAD")[0], 405)
        self.assertEqual(self.request(listener, "/api/quotas", dict(authorization, Origin="null"))[0], 403)

    def test_external_page_can_link_to_preview(self):
        listener = self.start_listener()
        headers = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"}
        for path in ("/", "/index.html"):
            self.assertEqual(self.request(listener, path, headers)[0], 200)
        self.assertEqual(self.request(listener, "/api/quotas", headers)[0], 403)
        self.assertEqual(self.request(listener, "/", dict(headers, Host="unrelated.invalid"))[0], 403)
        self.assertEqual(self.request(listener, "/", dict(headers, **{"Sec-Fetch-Dest": "iframe"}))[0], 403)
        device = self.start_listener(server.secrets.token_urlsafe(32))
        self.assertEqual(self.request(device, "/", headers)[0], 403)

    def test_work_feed_requires_pairing_and_skips_quota_reads(self):
        token = server.secrets.token_urlsafe(32)
        device = self.start_listener(token)
        device.cache.get = Mock(side_effect=AssertionError("Unexpected quota read"))
        device.work.get = Mock(return_value={"tasks": [], "unavailable": []})
        self.assertEqual(self.request(device, "/api/work")[0], 401)
        device.work.get.assert_not_called()
        status, body = self.request(device, "/api/work", {"Authorization": "Bearer " + token})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["tasks"], [])
        device.cache.get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
