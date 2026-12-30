"""Read local activity metadata and publish only short, allowlisted status labels."""

import hashlib
import json
import os
import re
import sqlite3
import threading
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote, urlsplit

WORDS = json.loads((Path(__file__).parent / "web/work-zh-CN.json").read_text())["operations"]
BRANDS = {"gpt": "Codex", "claude": "Claude Code", "cursor": "Cursor", "agy": "Antigravity"}
ACTIVE = ("running", "waiting")
FRESH = 15 * 60
RECENT = 12
AGY_DONE_SETTLE = 10
SOURCE_GRACE = 20
TAIL_MIN = 131072
TAIL_MAX = 8 * 1024 * 1024
_STATE_KINDS = ("user", "assistant", "api-request", "turn_ended",
                "permission_request", "PermissionRequest", "system")


def stamp(raw, default):
    try:
        return int(datetime.fromisoformat(raw.replace("Z", "+00:00")).timestamp())
    except (TypeError, AttributeError, ValueError, OverflowError):
        return default


def project_label(path):
    folder = Path(str(path or "")).name
    if not re.fullmatch(r"[\w .+-]{1,48}", folder) or re.search(
            r"(?i)(?:secret|password|token|api.?key|sk-|[a-f0-9]{16}|\d{8})", folder):
        return ""
    return folder[:24]


def database(path):
    option = "mode=ro"
    if not Path(str(path) + "-wal").exists():
        option += "&immutable=1"
    return closing(sqlite3.connect(path.as_uri() + "?" + option, uri=True, timeout=1.0))


def task(icon, key, path, state, start, updated, events, now):
    history = []
    for ts, action in events:
        if action not in WORDS:
            continue
        if history and history[-1][1] == WORDS[action]:
            history[-1][0] = ts
            continue
        history.append([ts, WORDS[action]])
    if state != "running":
        history.append([updated, WORDS[state]])
    if not history:
        history.append([updated, WORDS["think"]])
    if len(history) < 2:
        if history[0][1] == WORDS["start"]:
            history.append([updated, WORDS["think"]])
        else:
            history.insert(0, [start, WORDS["start"]])
    return {"id": hashlib.sha256((icon + key).encode()).hexdigest()[:16],
            "agent": BRANDS[icon], "icon": icon, "project": project_label(path), "state": state,
            "seconds": max(0, (now if state in ACTIVE else updated) - start),
            "updated": updated, "lines": [e[1] for e in history[-2:]], "events": history[-6:]}


def command_type(command):
    # Only the command prefix identifies the action. Arguments may contain source text.
    prefix = re.sub(r"^(?:\S*/)?(?:ba|z)?sh\s+-[a-z]*c\s+['\"]?", "", command or "")
    prefix = re.sub(r"^(?:[A-Za-z_]\w*=\S+\s+)+", "", prefix)
    words = re.split(r"[\s;|&]+", prefix.strip(), maxsplit=5)
    program = Path(words[0].strip("'\u0022")).name
    args = [v.strip("'\u0022") for v in words[1:]]
    if program == "git" and args:
        return {"status": "status", "diff": "review", "show": "review", "log": "review"}.get(args[0])
    if program in ("python", "python3"):
        args = [v for v in args if v not in ("-B", "-u")]
        if args and Path(args[0]).name == "build-lights.py":
            return "build"
        if len(args) > 1 and args[0] == "-m":
            return {"unittest": "test", "pytest": "test", "py_compile": "validate"}.get(args[1])
    if program == "node" and args:
        if args[0] == "--check":
            return "validate"
        if Path(args[0]).name == "build-panel.cjs":
            return "build"
    if program == "npm" and args:
        if args[:2] == ["run", "build"]:
            return "build"
        return {"test": "test", "install": "install"}.get(args[0])
    if program == "idf.py" and args and args[0].startswith("build"):
        return "build"
    return {"pytest": "test", "impeccable": "preview", "curl": "requestData", "rg": "search",
            "grep": "search", "sed": "read", "head": "read", "tail": "read", "cat": "read",
            "ls": "list", "find": "search", "wc": "read"}.get(program)


def codex_action(kind, status, action, operation):
    if kind == "commandExecution":
        if action in ("read", "search", "listFiles"):
            op = "list" if action == "listFiles" else action
            return op + "Done" if status == "completed" else op
        if operation == "test":
            return "testDone" if status in ("completed", "failed") else "test"
        if operation:
            if status == "completed" and operation in ("read", "list", "search"):
                return operation + "Done"
            return operation
        return "commandDone" if status == "completed" else "command"
    return {"userMessage": "start", "agentMessage": "update", "fileChange": "fileChange" if status == "completed" else "edit",
            "webSearch": "web", "imageView": "image", "imageGeneration": "imageGeneration",
            "reasoning": "think", "collabAgentToolCall": "agent", "subAgentActivity": "agent",
            "contextCompaction": "context"}.get(kind, "tool")


def codex(home, now, completed=None):
    folder = home / ".codex"
    history = folder / "thread_history_1.sqlite"
    if not history.exists():
        return []
    result = []
    with database(history) as db, database(folder / "state_5.sqlite") as catalog:
        turns = db.execute("""SELECT thread_id,turn_id,status,started_at,completed_at
            FROM thread_turns WHERE status='inProgress' OR completed_at>=?
            ORDER BY started_at DESC LIMIT 64""", (now - RECENT,)).fetchall()
        seen = set()
        for thread, turn, status, start, end in turns:
            info = catalog.execute("SELECT cwd,archived FROM threads WHERE id=? AND "
                                   "coalesce(thread_source,'') <> 'guardian_review'", (thread,)).fetchone()
            if not info or info[1]:
                continue
            if status == "completed" and end and completed is not None:
                completed.append([hashlib.sha256(("gpt" + turn).encode()).hexdigest()[:16], end])
            if thread in seen:
                continue
            seen.add(thread)
            rows = db.execute("""SELECT created_at_ms,item_type,json_extract(item_json,'$.status'),
                json_extract(item_json,'$.commandActions[0].type'),
                CASE WHEN item_type='commandExecution' THEN substr(json_extract(item_json,'$.command'),1,350) END,
                json_array_length(item_json,'$.questions')
                FROM thread_items WHERE thread_id=? AND turn_id=?
                ORDER BY rollout_ordinal DESC LIMIT 20""", (thread, turn)).fetchall()
            updated = end or max([start] + [(r[0] or 0) // 1000 for r in rows])
            state = {"completed": "done", "failed": "failed", "interrupted": "stopped"}.get(status, "running")
            if now - updated > (FRESH if state in ACTIVE else RECENT):
                continue
            events = []
            waiting = False
            for ts, kind, step, action, command, question in reversed(rows):
                if kind == "userMessage":
                    waiting = False
                if question or step in ("waitingOnApproval", "waitingOnUserInput"):
                    waiting = True
                if kind != "reasoning" or not events or events[-1][1] == "start":
                    events.append(((ts or start * 1000) // 1000, codex_action(kind, step, action, command_type(command) if command else None)))
            if state == "running" and waiting:
                state = "waiting"
            result.append(task("gpt", turn, info[0], state, start, updated, events, now))
    return result


def read_tail(path):
    with path.open("rb") as stream:
        size = os.fstat(stream.fileno()).st_size
        window = TAIL_MIN
        while True:
            pos = max(0, size - window)
            stream.seek(pos)
            chunk = stream.read(size - pos)
            if pos > 0:
                nl = chunk.find(b"\n")
                if nl == -1:
                    if window < TAIL_MAX:
                        window = min(TAIL_MAX, window * 4)
                        continue
                    return []
                chunk = chunk[nl + 1:]
            rows = []
            for line in chunk.splitlines():
                try:
                    entry = json.loads(line)
                    if isinstance(entry, dict):
                        rows.append(entry)
                except (ValueError, UnicodeError):
                    continue
            has_state = any((r.get("type") or r.get("role")) in _STATE_KINDS for r in rows)
            has_cwd = any(r.get("cwd") for r in rows)
            if pos == 0 or window >= TAIL_MAX or (has_state and (has_cwd or window >= 1024 * 1024)):
                return rows
            window = min(TAIL_MAX, window * 4)


def transcripts(home, now, icon):
    claude = icon == "claude"
    root = home / (".claude" if claude else ".cursor") / "projects"
    pattern = "*/*.jsonl" if claude else "*/agent-transcripts/*/*.jsonl"
    result = []
    for path in root.glob(pattern):
        modified = int(path.stat().st_mtime)
        if now - modified > FRESH:
            continue
        state, location, events = None, "", []
        start = modified
        for row in read_tail(path):
            kind = row.get("type") or row.get("role")
            ts = stamp(row.get("timestamp"), modified)
            if row.get("isSidechain"):
                continue
            location = row.get("cwd") or location
            if kind == "user":
                if state not in ACTIVE:
                    start, events = ts, []
                state = "running"
                events.append((ts, "start" if not events else "check"))
            elif kind == "assistant":
                message = row.get("message") or {}
                state = "running"
                if message.get("stop_reason") in ("end_turn", "stop_sequence"):
                    state = "done"
                if row.get("isApiErrorMessage") or row.get("is_error"):
                    state = "failed"
                tools = [part.get("name") for part in message.get("content", [])
                         if isinstance(part, dict) and part.get("type") == "tool_use"]
                tool = tools[-1] if tools else None
                if tool == "AskUserQuestion":
                    state = "waiting"
                events.append((ts, {"Read": "read", "Write": "edit", "Edit": "edit", "Grep": "search",
                                    "Glob": "list", "Bash": "command", "WebSearch": "web",
                                    "Agent": "agent"}.get(tool, "tool" if tool else "output")))
            elif kind in ("permission_request", "PermissionRequest"):
                state = "waiting"
            elif kind == "turn_ended":
                state = {"success": "done", "error": "failed"}.get(row.get("status"), "stopped")
            elif kind == "system" and row.get("subtype") == "turn_duration":
                state = "done"
            elif claude and kind == "api-request":
                if state not in ACTIVE:
                    start, events = ts, []
                state = "running"
                events.append((ts, "request" if not events else "think"))
            elif claude and state is None and now - modified <= 30 and kind in (
                    "mode", "permission-mode", "api-request-route", "attachment", "file-history-snapshot"):
                start = ts
                state = "running"
                events.append((ts, "start"))
        if not state or (state not in ACTIVE and now - modified > RECENT):
            continue
        if not location and not claude:
            location = path.parents[2].name.split("-")[-1]
        result.append(task(icon, path.stem, location, state, start, modified, events, now))
    return result


def antigravity(home, now):
    result = {}
    for path in (home / ".gemini").glob("antigravity*/conversation_summaries.db"):
        with database(path) as db:
            rows = db.execute("""SELECT conversation_id,status,last_modified_time,last_user_input_time,
                step_count,workspace_uris,not_fully_idle,killed FROM conversation_summaries
                ORDER BY last_modified_time DESC LIMIT 32""")
            for key, raw, modified, start, steps, workspaces, busy, killed in rows:
                end = stamp(modified, 0)
                status = (raw or "").rsplit("_", 1)[-1].upper()
                if killed:
                    state = "stopped"
                elif status in ("WAITING", "APPROVAL", "INPUT", "BLOCKED"):
                    state = "waiting"
                elif status in ("RUNNING", "ACTIVE", "STREAMING", "WORKING") or busy:
                    state = "running"
                elif status in ("ERROR", "FAILED"):
                    state = "failed"
                elif status == "IDLE":
                    state = "done"
                else:
                    continue
                if now - end > (FRESH if state in ACTIVE else RECENT):
                    continue
                try:
                    location = unquote(urlsplit(json.loads(workspaces)[0]).path)
                except (IndexError, TypeError, ValueError, KeyError):
                    location = ""
                began = stamp(start, end)
                item = task("agy", key, location, state, began, end, [(began, "start"), (end, "think")], now)
                if isinstance(steps, int) and steps > 0:
                    item["lines"][0] = WORDS["step"].format(n=steps)
                result[key] = item
    return list(result.values())


class WorkFeed:
    def __init__(self, home=None, agy_settle=AGY_DONE_SETTLE):
        self.home = home or Path.home()
        self.lock = threading.Lock()
        self.last = 0
        self.cache = None
        self.order = {}
        self.starts = {}
        self.agy_settle = agy_settle
        self.agy_active = {}
        self.agy_idle_since = {}
        self.agy_settled = {}
        self.source_cache = {}

    def _reconcile_agy(self, source_entries, now):
        by_id = {e["id"]: e for e in source_entries}
        reconciled = []
        for e in source_entries:
            tid = e["id"]
            if e["state"] in ACTIVE:
                self.agy_active[tid] = (dict(e), now - e["seconds"])
                self.agy_idle_since.pop(tid, None)
                self.agy_settled.pop(tid, None)
                reconciled.append(e)
            elif e["state"] in ("failed", "stopped"):
                self.agy_active.pop(tid, None)
                self.agy_idle_since.pop(tid, None)
                self.agy_settled.pop(tid, None)
                reconciled.append(e)
            elif e["state"] == "done" and tid in self.agy_active:
                idle_since = self.agy_idle_since.setdefault(tid, now)
                if now - idle_since < self.agy_settle:
                    cached_item, began_ts = self.agy_active[tid]
                    held = dict(cached_item)
                    held["seconds"] = max(0, now - began_ts)
                    reconciled.append(held)
                else:
                    self.agy_active.pop(tid, None)
                    self.agy_idle_since.pop(tid, None)
                    self.agy_settled[tid] = (dict(e), now)
                    reconciled.append(e)
            else:
                reconciled.append(e)
        for tid in list(self.agy_active.keys()):
            if tid in by_id:
                continue
            idle_since = self.agy_idle_since.setdefault(tid, now)
            cached_item, began_ts = self.agy_active[tid]
            if now - idle_since < self.agy_settle:
                held = dict(cached_item)
                held["seconds"] = max(0, now - began_ts)
                reconciled.append(held)
            else:
                self.agy_active.pop(tid, None)
                self.agy_idle_since.pop(tid, None)
                done_item = dict(cached_item)
                done_item["state"] = "done"
                done_item["updated"] = idle_since
                done_item["seconds"] = max(0, idle_since - began_ts)
                done_item["lines"] = [cached_item["lines"][0], WORDS["done"]]
                done_events = list(cached_item.get("events", []))[-5:]
                done_events.append([idle_since, WORDS["done"]])
                done_item["events"] = done_events
                self.agy_settled[tid] = (done_item, now)
                reconciled.append(done_item)
        present = {e["id"] for e in reconciled}
        for tid, (done_item, settled_at) in list(self.agy_settled.items()):
            if now - settled_at > RECENT:
                self.agy_settled.pop(tid, None)
            elif tid not in present:
                reconciled.append(dict(done_item))
        return reconciled

    def get(self):
        with self.lock:
            now = int(time.time())
            if self.cache and now == self.last:
                return self.cache
            entries, unavailable, completed = [], [], []
            for source, read in (("gpt", codex), ("claude", transcripts), ("cursor", transcripts), ("agy", antigravity)):
                try:
                    if read is codex:
                        source_entries = codex(self.home, now, completed)
                    else:
                        source_entries = read(self.home, now, source) if read is transcripts else read(self.home, now)
                    active_copy = [dict(e) for e in source_entries if e["state"] in ACTIVE]
                    self.source_cache[source] = (active_copy, now)
                    if source == "agy":
                        entries.extend(self._reconcile_agy(source_entries, now))
                    else:
                        entries.extend(source_entries)
                except (OSError, sqlite3.Error, KeyError, ValueError, TypeError, AttributeError):
                    unavailable.append(source)
                    if source in self.source_cache:
                        cached_entries, cached_at = self.source_cache[source]
                        if now - cached_at <= SOURCE_GRACE:
                            elapsed = max(0, now - cached_at)
                            for c in cached_entries:
                                held = dict(c)
                                held["seconds"] = c["seconds"] + elapsed
                                entries.append(held)
            for item in entries:
                if item["icon"] == "cursor":
                    began = self.starts.setdefault(item["id"], item["updated"])
                    item["seconds"] = max(0, (now if item["state"] in ACTIVE else item["updated"]) - began)
                if item["id"] not in self.order:
                    self.order[item["id"]] = max(self.order.values(), default=0) + 1
            entries.sort(key=lambda t: self.order[t["id"]])
            self.order = {t["id"]: i for i, t in enumerate(entries)}
            self.starts = {key: value for key, value in self.starts.items() if key in self.order}
            self.last = now
            self.cache = {"tasks": entries, "completed": completed, "unavailable": unavailable, "now": now}
            return self.cache
