from __future__ import annotations

import argparse
import hashlib
import hmac
import ipaddress
import json
import math
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from collections import Counter
from contextlib import ExitStack
from datetime import datetime, timezone
from http import HTTPStatus
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from work_status import WorkFeed

ROOT = Path(__file__).resolve().parent
WEB_ROOT = ROOT / "web"
CLAUDEBAR_READER = Path("/Applications/ClaudeBar.app/Contents/Resources/"
                         "ClaudeBarKit_Providers.bundle/Contents/Resources/antigravity-usage.js")
ANTIGRAVITY_WINDOWS = {
    ("weekly", None, 604800): ("Gemini", "7 days"),
    ("session", None, 18000): ("Gemini", "5 hours"),
    ("model", "Claude 7d", 604800): ("Claude & GPT", "7 days"),
    ("model", "Claude 5h", 18000): ("Claude & GPT", "5 hours"),
}
QUOTA_PATH = "/api/quotas"
WORK_PATH = "/api/work"
MAX_RESPONSE = 2 * 1024 * 1024
PRIVATE_NETWORKS = tuple(
    ipaddress.IPv4Network(cidr) for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
)
PRIVATE_TEXT = re.compile(
    r"@|://|(?:sk-|gh[pours]_|github_pat_|Bearer\s|eyJ[a-zA-Z0-9_-]{6})"
    r"|[a-zA-Z0-9_-]{32,}|[\x00-\x1f\x7f]", re.IGNORECASE
)
NUMBER = r"[+-]?(?:\d+(?:,\d{3})*(?:\.\d+)?|\.\d+)"
UNIT = r"(?:[A-Za-z]{1,12}|[$¥€£₩₹￥]|元|积分|点)"
BALANCE_PATTERN = re.compile(
    rf"(?:(?P<prefix>{UNIT})\s*)?(?P<amount>{NUMBER})(?:\s*(?P<suffix>{UNIT}))?"
)


def safe_label(value, default=""):
    if not isinstance(value, str) or len(value) > 96 or PRIVATE_TEXT.search(value):
        return default
    return value.strip() or default


def numeric(value):
    if type(value) in (int, float) and math.isfinite(value):
        return value
    return None


def timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if date.tzinfo is None:
        return None
    return date.isoformat()


def balance_values(raw, provider=""):
    if not isinstance(raw, str):
        return []
    match = BALANCE_PATTERN.fullmatch(raw.strip())
    if not match:
        return []
    amount = numeric(float(match["amount"].replace(",", "")))
    if amount is None:
        return []
    unit = match["prefix"] or match["suffix"] or ""
    balance = {"name": "Balance", "amount": amount, "unit": unit}
    if provider.casefold() == "deepseek" and unit.upper() in ("CNY", "RMB", "¥", "￥", "元"):
        balance["display"] = "$" + match["amount"]
    return [balance]


def window_view(window):
    estimate = window.get("holds")
    holds = None
    if isinstance(estimate, dict):
        routed = estimate.get("routed") or {}
        holds = {
            "tokens": numeric(estimate.get("tokens")),
            "cost": numeric(estimate.get("cost")),
            "priced": estimate.get("priced") is True,
            "used": numeric(estimate.get("used")),
            "since": timestamp(estimate.get("since")),
            "prevAt": timestamp(estimate.get("prevAt")),
            "routed": {k: numeric(routed.get(k)) for k in ("calls", "tokens", "cacheRead", "cacheWrite", "cost")}
            if isinstance(routed, dict) else {},
        }
    why = window.get("holdsWhy")
    return {
        "name": safe_label(window.get("name"), "Window"),
        "remaining": numeric(window.get("remaining")),
        "used": numeric(window.get("used")),
        "resetsAt": timestamp(window.get("resetsAt")),
        "aside": window.get("aside") is True,
        "pool": safe_label(window.get("pool")),
        "holds": holds,
        "holdsWhy": why if why in ("low", "clock", "span", "log", "none", "credits") else None,
    }


def reset_view(resets):
    if not isinstance(resets, dict) or numeric(resets.get("count")) is None:
        return None
    expiries = []
    for entry in resets.get("each") or []:
        when = timestamp(entry.get("until")) if isinstance(entry, dict) else None
        if when:
            expiries.append(when)
    return {"count": resets["count"], "until": timestamp(resets.get("until")), "expiries": expiries}


def display_cards(rows, salt):
    cards = []
    counts = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("provider"), str):
            raise ValueError("Unexpected quota card")
        provider = safe_label(row.get("provider"), "provider")
        name = safe_label(row.get("name"), provider)
        identity = json.dumps([provider, name, row.get("user")], ensure_ascii=False)
        index = counts.get(identity, 0)
        counts[identity] = index + 1
        card_id = hmac.new(salt, f"{identity}:{index}".encode(), hashlib.sha256).hexdigest()[:16]
        windows = row.get("windows") or []
        cards.append({
            "id": card_id,
            "provider": provider,
            "name": name,
            "plan": safe_label(row.get("plan")),
            "kind": safe_label(row.get("kind")),
            "windows": [window_view(window) for window in windows if isinstance(window, dict)],
            "balances": balance_values(row.get("balance"), provider),
            "readAt": timestamp(row.get("readAt")),
            "asOf": timestamp(row.get("asOf")),
            "lastServedAt": timestamp(row.get("lastServedAt")),
            "last": row.get("last") is True,
            "readError": bool(row.get("readError") or row.get("error")),
            "resets": reset_view(row.get("resets")),
        })
        if provider == "agy-cli" and row.get("quotaSource") == "claudebar-cli":
            cards[-1]["quotaSource"] = "claudebar-cli"
    totals = Counter(card["name"].casefold() for card in cards)
    seen = Counter()
    for card in cards:
        name = card["name"].casefold()
        if totals[name] > 1:
            seen[name] += 1
            card["name"] = f'{card["name"]} #{seen[name]}'
    return cards


def read_magpie(port, path):
    connection = HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        connection.request("GET", path, headers={"Accept": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError("Magpie endpoint unavailable")
        raw = response.read(MAX_RESPONSE + 1)
        if len(raw) > MAX_RESPONSE:
            raise ValueError("Unexpected Magpie response size")
        result = json.loads(raw)
        if not isinstance(result, dict):
            raise ValueError("Unexpected Magpie response")
        return result
    finally:
        connection.close()


def read_claudebar():
    if not CLAUDEBAR_READER.is_file():
        return []
    executable = shutil.which("agy", path=os.pathsep.join((
        "/opt/homebrew/bin", "/usr/local/bin", str(Path.home() / ".local/bin"), os.defpath
    )))
    if not executable:
        return []
    # Use the installed CLI login and pass the response directly to ClaudeBar's provider.
    usage = subprocess.run([executable, "usage", "--json"], cwd=ROOT, stdin=subprocess.DEVNULL,
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=16, check=True)
    if len(usage.stdout) > MAX_RESPONSE:
        return []
    result = subprocess.run(
        ["/usr/bin/osascript", "-l", "JavaScript", ROOT / "claudebar.js", CLAUDEBAR_READER],
        input=usage.stdout, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=3, check=True,
    )
    return json.loads(result.stdout)


def antigravity_windows(quotas, previous):
    if not isinstance(quotas, list):
        return []
    old = {item.get("name"): item for item in previous if isinstance(item, dict)}
    windows = {}
    for quota in quotas:
        if not isinstance(quota, dict):
            continue
        key = (quota.get("type"), quota.get("name"), quota.get("windowSeconds"))
        if key not in ANTIGRAVITY_WINDOWS:
            continue
        remaining = numeric(quota.get("percentRemaining"))
        if remaining is None or not 0 <= remaining <= 100 or key in windows:
            return []
        reset = quota.get("resetsAt")
        if reset is not None:
            if numeric(reset) is None or reset <= 0:
                return []
            reset = datetime.fromtimestamp(reset, timezone.utc).isoformat()
        pool, period = ANTIGRAVITY_WINDOWS[key]
        name = f"{pool} · {period}"
        current = old.get(name, {})
        if timestamp(current.get("resetsAt")) != reset:
            current = {}
        windows[key] = dict(current, name=name, pool=pool, remaining=remaining,
                            used=100 - remaining, resetsAt=reset, aside=True)
    # Keep one consistent reading across the four windows, including the reset clocks.
    if len(windows) != len(ANTIGRAVITY_WINDOWS):
        return []
    return [windows[key] for key in ANTIGRAVITY_WINDOWS]


def refresh_antigravity(rows):
    local = [row for row in rows if isinstance(row, dict) and row.get("provider") == "agy-cli"]
    if len(local) != 1:
        return
    row = local[0]
    try:
        windows = antigravity_windows(read_claudebar(), row.get("windows") or [])
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, OverflowError):
        return
    if windows:
        now = datetime.now(timezone.utc).isoformat()
        row.update(windows=windows, readAt=now, asOf=now, readError=False, error=None,
                   quotaSource="claudebar-cli")


def read_quota(port):
    rows = read_magpie(port, "/v1/magpie/quotas").get("data")
    if not isinstance(rows, list):
        raise ValueError("Unexpected quota response")
    refresh_antigravity(rows)
    return rows


def local_day():
    return datetime.now().astimezone().date().isoformat()


def usage_view(data, day):
    if data.get("period") != "today" or data.get("day", day) != day:
        raise ValueError("Unexpected usage period")
    series = data.get("series")
    if not isinstance(series, list):
        raise ValueError("Unexpected usage series")
    if series:
        first = series[0]
        when = timestamp(first.get("time")) if isinstance(first, dict) else None
        if not when or when[:10] != day:
            raise ValueError("Usage belongs to a different day")

    result = {"day": day, "scope": "total", "costCurrency": "USD"}
    for dest, source in (("input", "input"), ("output", "output"),
                         ("cacheRead", "cache_read"), ("cacheWrite", "cache_write"),
                         ("requests", "calls"), ("errors", "errors"), ("unpriced", "unpriced")):
        value = data.get(source)
        result[dest] = value if type(value) is int and value >= 0 else None

    counts = [result[k] for k in ("input", "output", "cacheRead", "cacheWrite")]
    if result["requests"] is None and all(value is None for value in counts):
        raise ValueError("Missing usage totals")
    result["tokens"] = sum(counts) if None not in counts else None
    cost = numeric(data.get("cost"))
    if (cost is not None and cost < 0) or (
        result["requests"] and result["unpriced"] == result["requests"]
    ):
        cost = None
    result["cost"] = cost

    # Vendors that omit cache accounting are excluded from Magpie's hit-rate denominator.
    unknown = data.get("cache_unknown", 0)
    prompt = (result["input"], result["cacheRead"], result["cacheWrite"])
    result["cacheHitRate"] = None
    if None not in prompt and type(unknown) is int and unknown >= 0:
        measured = sum(prompt) - unknown
        if measured > 0 and result["cacheRead"] <= measured:
            result["cacheHitRate"] = 100 * result["cacheRead"] / measured
    return result


def read_today_usage(port, day):
    data = read_magpie(port, "/v1/magpie/usage/requests?period=today&limit=1")
    return usage_view(data, day)


class QuotaCache:
    def __init__(self, read, read_usage=None):
        self.read = read
        self.read_usage = read_usage
        self.salt = secrets.token_bytes(32)
        self.lock = threading.Lock()
        self.next_read = 0.0
        self.next_usage = 0.0
        self.usage_day = None
        self.snapshot = {"status": "offline", "syncedAt": None, "cards": [], "todayUsage": None}

    def get(self):
        with self.lock:
            now = time.monotonic()
            if now >= self.next_read:
                try:
                    cards = display_cards(self.read(), self.salt)
                    self.snapshot = dict(self.snapshot, status="live", cards=cards,
                                         syncedAt=datetime.now(timezone.utc).isoformat())
                    lifetime = 20
                except (OSError, HTTPException, ValueError, TypeError, OverflowError):
                    if self.snapshot["syncedAt"]:
                        self.snapshot = dict(self.snapshot, status="stale")
                    lifetime = 5
                self.next_read = time.monotonic() + lifetime
            day = local_day()
            if self.read_usage and (now >= self.next_usage or day != self.usage_day):
                try:
                    usage = self.read_usage(day)
                    if local_day() != day:
                        usage = None
                except (OSError, HTTPException, ValueError, TypeError, OverflowError):
                    usage = None
                self.snapshot = dict(self.snapshot, todayUsage=usage)
                self.usage_day = day
                self.next_usage = time.monotonic() + (20 if usage is not None else 5)
            return self.snapshot


class CompanionHandler(BaseHTTPRequestHandler):
    def log_request(self, code="-", size="-"):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        super().end_headers()

    def reply(self, code, body=b"", content_type="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def allowed(self, path):
        host = self.headers.get("Host", "")
        if host not in self.server.allowed_hosts:
            self.reply(HTTPStatus.FORBIDDEN)
            return False
        if (
            not self.server.device_token
            and self.command == "GET"
            and path in ("/", "/index.html")
            and self.headers.get("Sec-Fetch-Mode") == "navigate"
            and self.headers.get("Sec-Fetch-Dest") == "document"
        ):
            return True
        origin = self.headers.get("Origin")
        if origin and (self.server.device_token or origin != f"http://{host}"):
            self.reply(HTTPStatus.FORBIDDEN)
            return False
        if self.headers.get("Sec-Fetch-Site") == "cross-site":
            self.reply(HTTPStatus.FORBIDDEN)
            return False
        return True

    def do_GET(self):
        try:
            url = urlsplit(self.path)
        except ValueError:
            self.reply(HTTPStatus.BAD_REQUEST)
            return
        if url.scheme or url.netloc:
            self.reply(HTTPStatus.BAD_REQUEST)
            return
        if not self.allowed(url.path):
            return
        if url.path in (QUOTA_PATH, WORK_PATH):
            token = self.server.device_token
            if token and not hmac.compare_digest(
                self.headers.get("Authorization", "").encode(), f"Bearer {token}".encode()
            ):
                self.reply(HTTPStatus.UNAUTHORIZED)
                return
            if url.path == WORK_PATH:
                response = self.server.work.get()
            else:
                snapshot = self.server.cache.get()
                response = dict(snapshot, servedAt=datetime.now(timezone.utc).isoformat())
            payload = json.dumps(response, ensure_ascii=False).encode()
            self.reply(HTTPStatus.OK, payload, "application/json; charset=utf-8")
            return
        if self.server.device_token:
            self.reply(HTTPStatus.NOT_FOUND)
            return
        try:
            path = (WEB_ROOT / (unquote(url.path).lstrip("/") or "index.html")).resolve()
            relative = path.relative_to(WEB_ROOT)
            if any(part.startswith(".") for part in relative.parts) or not path.is_file():
                raise FileNotFoundError()
            body = path.read_bytes()
        except (OSError, ValueError):
            self.reply(HTTPStatus.NOT_FOUND)
            return
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        self.reply(HTTPStatus.OK, body, mime)

    def do_HEAD(self):
        if self.server.device_token:
            self.reply(HTTPStatus.METHOD_NOT_ALLOWED)
            return
        self.do_GET()


class CompanionServer(ThreadingHTTPServer):
    def __init__(self, address, cache, device_token=None):
        super().__init__(address, CompanionHandler)
        self.cache = cache
        self.work = WorkFeed()
        self.device_token = device_token
        host, port = self.server_address
        hosts = [host] if device_token else [host, "localhost"]
        self.allowed_hosts = {f"{name}:{port}" for name in hosts}
        if port == 80:
            self.allowed_hosts.update(hosts)


def settings():
    values = {}
    path = ROOT / ".env"
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, separator, value = line.strip().partition("=")
            if separator and key in {"COMPANION_TOKEN", "MAGPIE_PORT"}:
                values[key] = value.strip().strip("\"'")
    for key in ("COMPANION_TOKEN", "MAGPIE_PORT"):
        if key in os.environ:
            values[key] = os.environ[key]
    return values


def port_number(value):
    port = int(value)
    if not 1 <= port <= 65535:
        raise ValueError("Port must be between 1 and 65535")
    return port


def main():
    parser = argparse.ArgumentParser(description="Preview the Magpie companion on this Mac.")
    parser.add_argument("--port", type=port_number, default=8746)
    parser.add_argument("--device-only", action="store_true", help="Serve only the paired device endpoint")
    parser.add_argument("--device-bind", type=ipaddress.IPv4Address, metavar="PRIVATE_IPV4")
    parser.add_argument("--device-port", type=port_number, default=8747)
    args = parser.parse_args()
    if args.device_only and not args.device_bind:
        parser.error("--device-only requires --device-bind PRIVATE_IPV4")
    config = settings()
    try:
        upstream_port = port_number(config.get("MAGPIE_PORT", "3425"))
    except ValueError:
        parser.error("MAGPIE_PORT must be a port number between 1 and 65535")
    token = config.get("COMPANION_TOKEN", "")
    if args.device_bind:
        if not any(args.device_bind in network for network in PRIVATE_NETWORKS):
            parser.error("--device-bind requires the Mac's private LAN IPv4 address")
        if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
            parser.error("Set COMPANION_TOKEN to 32-128 random URL-safe characters in .env")
    cache = QuotaCache(lambda: read_quota(upstream_port),
                       lambda day: read_today_usage(upstream_port, day))
    try:
        with ExitStack() as listeners:
            if not args.device_only:
                preview = listeners.enter_context(CompanionServer(("127.0.0.1", args.port), cache))
                print(f"Preview: http://127.0.0.1:{args.port}", flush=True)
            if args.device_bind:
                device = listeners.enter_context(CompanionServer((str(args.device_bind), args.device_port), cache, token))
                print(f"Device: http://{args.device_bind}:{args.device_port}{QUOTA_PATH}", flush=True)
                if args.device_only:
                    device.serve_forever()
                    return
                threading.Thread(target=device.serve_forever, daemon=True).start()
                listeners.callback(device.shutdown)
            preview.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as error:
        parser.exit(1, f"Unable to start server: {error}\n")


if __name__ == "__main__":
    main()
