import json
import math
import runpy
import sqlite3
import struct
import tempfile
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import work_status as feed
from device import work


class WorkTests(unittest.TestCase):
    def setUp(self):
        clock = SimpleNamespace(ticks_add=lambda t, delta: (t + delta) % 65536,
                                ticks_diff=lambda a, b: (a - b + 32768) % 65536 - 32768)
        self.enter = patch.object(work, "time", clock)
        self.enter.start()
        self.addCleanup(self.enter.stop)
        self.audio = Mock()
        self.ui = work.Work(self.audio)

    def sample(self, stamp, *states):
        rows = [feed.task("gpt", str(i), "sample", state, 0, 34,
                          [(1, "start"), (33, "edit")], 34) for i, state in enumerate(states)]
        return self.ui.receive({"tasks": rows}, stamp)

    def test_each_transition_chimes_once_and_restores(self):
        self.sample(59000, "running", "running")
        self.sample(60000, "waiting", "running")
        self.sample(63000, "waiting", "running")
        self.sample(500, "running", "done")
        self.sample(3500, "done", "done")
        self.sample(4200, "done", "done")
        self.assertFalse(self.ui.tick(6499))
        self.assertTrue(self.ui.tick(6500))
        self.assertEqual([c.args[0] for c in self.audio.play.call_args_list], ["waiting", "finished", "finished"])
        self.assertFalse(self.ui.tasks)
        self.assertFalse(self.sample(6501, "done", "done"))

    def test_error_is_not_a_success_or_repeated_on_poll(self):
        self.sample(0, "running")
        self.sample(3000, "failed")
        self.sample(5000, "failed")
        self.ui.tick(6200)
        self.sample(7000, "failed")
        self.audio.play.assert_called_once_with("failed")
        self.assertFalse(self.ui.tasks)

    def test_new_work_cancels_return_and_offline_is_silent(self):
        self.sample(0, "running")
        self.sample(1000, "done")
        self.sample(2500, "running")
        self.assertFalse(self.ui.tick(4800))
        self.assertTrue(self.ui.tick(13000))
        self.assertTrue(self.ui.stale)
        self.audio.play.reset_mock()
        self.sample(15000, "done")
        self.audio.play.assert_not_called()

    def test_mute_does_not_start_speaker(self):
        speaker = Mock()
        work.Chimes(speaker, muted=True).play("failed")
        speaker.begin.assert_not_called()

    def test_simultaneous_completions_chime_once_with_other_tasks_running(self):
        self.sample(0, "running", "running", "running")
        self.sample(3000, "done", "done", "running")
        self.sample(6000, "done", "done", "running")
        self.audio.play.assert_called_once_with("finished")
        self.assertIsNone(self.ui.until)
        self.assertEqual(len(self.ui.tasks), 3)

    def test_short_turn_between_two_polls_is_audible_once(self):
        self.ui.receive({"tasks": [], "now": 4, "completed": [["old", 3]]}, 0)
        self.ui.receive({"tasks": [], "now": 7, "completed": [["old", 3], ["fast", 6]]}, 3000)
        self.ui.receive({"tasks": [], "now": 10, "completed": [["fast", 6]]}, 6000)
        self.audio.play.assert_called_once_with("finished")

    def test_finished_clip_uses_selected_volume(self):
        from unittest.mock import mock_open
        speaker = Mock()
        with patch("builtins.open", mock_open(read_data=b"wave")):
            work.Chimes(speaker).play("finished")
        speaker.setVolume.assert_called_with(204)
        speaker.playWav.assert_called_once_with(b"wave")

    def test_adjustment_plays_one_preview_and_mute_keeps_level(self):
        desk, speaker = Mock(), Mock()
        audio = work.Chimes(speaker)
        audio.clips["finished"] = b"clip"
        audio.adjust(desk, 92, preview=True)
        desk.save.assert_called_once_with("volume", 92)
        speaker.setVolume.assert_called_with(235)
        speaker.playWav.assert_called_once_with(b"clip")
        audio.adjust(desk, 0, preview=True)
        desk.save.assert_called_with("volume", -92)
        self.assertTrue(audio.muted)
        speaker.end.assert_called_once()
        desk.read.return_value = -92
        restored = work.Chimes.restore(speaker, desk)
        self.assertTrue(restored.muted)
        self.assertEqual(restored.volume, 92)
        restored.play("finished")
        speaker.playWav.assert_called_once()
        work.Work(restored).gesture(desk, (443, 32), (443, 32), True, False, 0)
        self.assertFalse(restored.muted)
        desk.save.assert_called_with("volume", 92)
        speaker.setVolume.assert_called_with(235)

    def test_default_and_saved_volume(self):
        for stored, mute, percent, silent, gain in (
                (0, 0, 80, False, 204), (0, 1, 80, True, 204),
                (1, 0, 1, False, 3), (100, 1, 100, False, 255), (-47, 0, 47, True, 120)):
            desk = Mock()
            desk.read.side_effect = [stored, mute]
            audio = work.Chimes.restore(Mock(), desk)
            self.assertEqual((audio.volume, audio.muted, audio.gain()), (percent, silent, gain))

    def test_failed_save_keeps_previous_setting(self):
        speaker, desk = Mock(), Mock()
        desk.save.return_value = False
        audio = work.Chimes(speaker, volume=49)
        audio.adjust(desk, 98, preview=True)
        self.assertEqual((desk.drawer, audio.volume), ("error", 49))
        speaker.begin.assert_not_called()

    def test_late_discovery_and_stopped_tasks_stay_quiet(self):
        self.ui.receive({"tasks": [], "now": 50}, 0)
        self.ui.receive({"tasks": [], "now": 53, "completed": [["earlier", 46]]}, 3000)
        self.sample(6000, "running")
        self.sample(9000, "stopped")
        self.audio.play.assert_not_called()

    def test_chime_format_and_length(self):
        for name in ("finished", "failed", "waiting"):
            with wave.open(str(Path(feed.__file__).parent / "web/sounds" / (name + ".wav")), "rb") as sound:
                self.assertEqual(sound.getparams()[:3], (1, 2, 16000))
                self.assertLess(sound.getnframes(), 8000)

    def test_chimes_have_headroom_quiet_edges_and_consistent_energy(self):
        root = Path(feed.__file__).parent
        synth = runpy.run_path(str(root / "scripts/build-chimes.py"))
        for style in synth["SCORES"]:
            clips = set()
            for name in ("waiting", "failed", "finished"):
                with self.subTest(style=style, name=name):
                    pcm = synth["render"](style, name)
                    clips.add(pcm)
                    samples = [v / 32768 for v, in struct.iter_unpack("<h", pcm)]
                    self.assertLess(len(samples), 8000)
                    self.assertLess(max(map(abs, samples)), .70)
                    self.assertLess(max(map(abs, samples[:80] + samples[-80:])), .001)
                    energy = 10 * math.log10(sum(v * v for v in samples) / synth["RATE"])
                    self.assertAlmostEqual(energy, synth["LEVELS"][name][1], delta=1)
                    if style == synth["DEFAULT_STYLE"]:
                        with wave.open(str(root / "web/sounds" / (name + ".wav")), "rb") as sound:
                            self.assertTrue(sound.readframes(sound.getnframes()) == pcm)
            self.assertEqual(len(clips), 3)

    def test_display_limits(self):
        for count in range(1, 5):
            for i in range(count):
                x, y, w, h = work.box(count, i)
                self.assertTrue(10 <= x and x + w <= 470 and 66 <= y and y + h <= 470)
        self.assertEqual(work.duration(3712), "1:01:52")

    def test_entries_only_expose_allowed_metadata(self):
        row = feed.task("gpt", "internal-id", "/private/hidden/Project", "running", 1, 100,
                        [(2, "private-prompt"), (60, "test"), (80, "test")], 100)
        self.assertEqual(len(row["lines"]), 2)
        self.assertEqual(row["project"], "Project")
        self.assertNotIn("private", json.dumps(row))
        self.assertNotIn("internal-id", json.dumps(row))
        self.assertEqual(row["events"][-1][0], 80)
        self.assertFalse(feed.project_label("api-key-sensitive"))

    def test_command_classification_respects_executable(self):
        self.assertEqual(feed.command_type("/bin/bash -lc 'wc -l scripts/build-panel.cjs'"), "read")
        self.assertEqual(feed.command_type("/bin/bash -lc 'node scripts/build-panel.cjs'"), "build")
        self.assertEqual(feed.command_type("/bin/zsh -lc 'git status'"), "status")
        self.assertEqual(feed.command_type("python3 -B -m unittest discover"), "test")
        self.assertIsNone(feed.command_type("echo 'npm run build'"))

    def test_codex_skips_abandoned_turn_and_follows_pending_question(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder) / ".codex"
            root.mkdir()
            with sqlite3.connect(root / "state_5.sqlite") as db:
                db.execute("CREATE TABLE threads(id,cwd,archived,thread_source)")
                db.execute("INSERT INTO threads VALUES ('t','/local/sample',0,'user')")
                db.execute("INSERT INTO threads VALUES ('r','/local/sample',0,'guardian_review')")
            db.close()
            with sqlite3.connect(root / "thread_history_1.sqlite") as db:
                db.execute("CREATE TABLE thread_turns(thread_id,turn_id,status,started_at,completed_at)")
                db.execute("CREATE TABLE thread_items(thread_id,turn_id,created_at_ms,item_type,item_json,rollout_ordinal)")
                db.execute("INSERT INTO thread_turns VALUES ('t','turn','inProgress',1,NULL)")
                db.execute("INSERT INTO thread_turns VALUES ('t','prior','completed',0,25)")
                db.execute("INSERT INTO thread_turns VALUES ('r','approval','completed',25,27)")
                db.execute("INSERT INTO thread_items VALUES ('t','turn',15000,'agentMessage',?,1)",
                           (json.dumps({"questions": ["sensitive text"]}),))
            db.close()
            completed = []
            entries = feed.codex(root.parent, 30, completed)
            self.assertEqual(len(completed), 1)
            self.assertEqual(completed[0][1], 25)
            self.assertNotIn("prior", json.dumps(completed))
            self.assertEqual(len(entries), 1)
            self.assertEqual(entries[0]["state"], "waiting")
            self.assertNotIn("sensitive text", json.dumps(entries))
            self.assertFalse(feed.codex(root.parent, 5000))

    def test_local_transcript_completion(self):
        for icon, path, finish in (
            ("cursor", ".cursor/projects/sample/agent-transcripts/test/turn.jsonl", {"type":"turn_ended","status":"error"}),
            ("claude", ".claude/projects/sample/turn.jsonl", {"type":"assistant","message":{"stop_reason":"end_turn"}}),
        ):
            with tempfile.TemporaryDirectory() as folder:
                file = Path(folder) / path
                file.parent.mkdir(parents=True)
                file.write_text(json.dumps({"role":"user","message":{"content":"sample"}}) + "\n" + json.dumps(finish))
                now = int(file.stat().st_mtime)
                rows = feed.transcripts(Path(folder), now, icon)
                self.assertEqual(rows[0]["state"], "done" if icon == "claude" else "failed")
                self.assertFalse(feed.transcripts(Path(folder), now + 60, icon))

    def test_claude_oversized_lines_and_early_api_request(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder) / ".claude/projects/sample"
            base.mkdir(parents=True)

            # Case A: user line followed by >150 KB attachments and an api-request.
            case_a = base / "early.jsonl"
            lines_a = [
                json.dumps({"type": "user", "cwd": "/work/demo", "message": {"content": "hi"}}),
                json.dumps({"type": "attachment", "data": "x" * 80000}),
                json.dumps({"type": "attachment", "data": "y" * 80000}),
                json.dumps({"type": "api-request", "querySource": "repl_main_thread"}),
            ]
            case_a.write_text("\n".join(lines_a) + "\n")
            now = int(case_a.stat().st_mtime)
            rows_a = feed.transcripts(Path(folder), now, "claude")
            self.assertEqual(len(rows_a), 1)
            self.assertEqual(rows_a[0]["state"], "running")
            self.assertEqual(rows_a[0]["project"], "demo")

            # Case B: single >200 KB user line at tail.
            case_b = base / "huge.jsonl"
            case_b.write_text(json.dumps({"type": "user", "cwd": "/work/big", "content": "z" * 220000}) + "\n")
            rows_b = [r for r in feed.transcripts(Path(folder), int(case_b.stat().st_mtime), "claude") if r["project"] == "big"]
            self.assertEqual(len(rows_b), 1)
            self.assertEqual(rows_b[0]["state"], "running")

            # Case C: end_turn followed by trailing metadata lines stays done.
            case_c = base / "done.jsonl"
            lines_c = [
                json.dumps({"type": "user", "cwd": "/work/fin"}),
                json.dumps({"type": "assistant", "cwd": "/work/fin", "message": {"stop_reason": "end_turn"}}),
                json.dumps({"type": "mode", "mode": "default"}),
                json.dumps({"type": "permission-mode", "permissionMode": "default"}),
                json.dumps({"type": "ai-title", "aiTitle": "done"}),
            ]
            case_c.write_text("\n".join(lines_c) + "\n")
            rows_c = [r for r in feed.transcripts(Path(folder), int(case_c.stat().st_mtime), "claude") if r["project"] == "fin"]
            self.assertEqual(len(rows_c), 1)
            self.assertEqual(rows_c[0]["state"], "done")

    def test_antigravity_idle_debounce_and_transient_db_error(self):
        from datetime import datetime, timezone

        def iso(ts):
            return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()

        with tempfile.TemporaryDirectory() as folder:
            db_path = Path(folder) / ".gemini/antigravity/conversation_summaries.db"
            db_path.parent.mkdir(parents=True)

            def write_row(status, modified_ts, start_ts=990, busy=0):
                with sqlite3.connect(db_path) as db:
                    db.execute("""CREATE TABLE IF NOT EXISTS conversation_summaries(
                        conversation_id TEXT PRIMARY KEY, status TEXT, last_modified_time TEXT,
                        last_user_input_time TEXT, step_count INTEGER, workspace_uris TEXT,
                        not_fully_idle INTEGER, killed INTEGER)""")
                    db.execute("""INSERT OR REPLACE INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?)""",
                               ("conv-1", status, iso(modified_ts), iso(start_ts), 5,
                                json.dumps(["file:///work/proj"]), busy, 0))
                db.close()

            wf = feed.WorkFeed(home=Path(folder), agy_settle=10)
            clock = {"now": 1000}
            with patch.object(feed.time, "time", side_effect=lambda: clock["now"]):
                write_row("CASCADE_RUN_STATUS_RUNNING", 1000, busy=1)
                snap = wf.get()
                self.assertEqual(len(snap["tasks"]), 1)
                self.assertEqual(snap["tasks"][0]["state"], "running")

                # Flicker to IDLE with stale last_modified_time so antigravity() omits it.
                clock["now"] = 1003
                write_row("CASCADE_RUN_STATUS_IDLE", 980, busy=0)
                snap = wf.get()
                self.assertEqual(len(snap["tasks"]), 1)
                self.assertEqual(snap["tasks"][0]["state"], "running")

                # Bounce back to RUNNING cancels settle timer.
                clock["now"] = 1007
                write_row("CASCADE_RUN_STATUS_RUNNING", 1007, busy=1)
                snap = wf.get()
                self.assertEqual(snap["tasks"][0]["state"], "running")

                # Turn IDLE and stay idle: still running at +5s, done at +10s.
                clock["now"] = 1010
                write_row("CASCADE_RUN_STATUS_IDLE", 1010, busy=0)
                self.assertEqual(wf.get()["tasks"][0]["state"], "running")

                clock["now"] = 1015
                self.assertEqual(wf.get()["tasks"][0]["state"], "running")

                clock["now"] = 1020
                snap = wf.get()
                self.assertEqual(len(snap["tasks"]), 1)
                self.assertEqual(snap["tasks"][0]["state"], "done")

                # Re-activate and simulate transient SQLite error.
                clock["now"] = 1025
                write_row("CASCADE_RUN_STATUS_RUNNING", 1025, busy=1)
                self.assertEqual(wf.get()["tasks"][0]["state"], "running")

                clock["now"] = 1028
                with patch.object(feed, "antigravity", side_effect=sqlite3.OperationalError("database is locked")):
                    snap = wf.get()
                    self.assertEqual(snap["unavailable"], ["agy"])
                    self.assertEqual(len(snap["tasks"]), 1)
                    self.assertEqual(snap["tasks"][0]["state"], "running")

