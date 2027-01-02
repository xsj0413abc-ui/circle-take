import io
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest.mock import patch

from circle_take import budget, library, notes

ROOT = str(Path(__file__).resolve().parent.parent)
OK = [sys.executable, "-c", "print('generated')"]
AS_AGENTS_WRITE_IT = """circle-take budget spend f --scene S01 --cost 12 -- \\
  curl -sS https://api.example.com/my-gen \\
  -H "Authorization: Bearer $(cat key.txt)" \\
  -d '{
    "model": "x-t2v",
    "prompt": "Rain; then the lamp | slow push in"
  }'"""


class Gate(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.film = Path(temp.name).resolve()
        (self.film / "art").mkdir()
        self.ref = self.film / "art" / "s01.png"
        self.ref.write_bytes(b"one")

    def cli(self, *args, stdin=""):
        return subprocess.run([sys.executable, "-B", "-m", "circle_take", "budget", *args], cwd=ROOT, input=stdin.encode(), capture_output=True, timeout=20)

    def spend(self, cost):
        return self.cli("spend", str(self.film), "--scene", "S01", "--cost", str(cost), "--", *OK)

    def blocked(self, run, words):
        self.assertEqual(run.returncode, 2)
        self.assertIn(words, run.stderr.decode())

    def test_lifecycle(self):
        self.blocked(self.spend(10), "Nothing approved")
        budget.approve_visual(self.film, "S01", ["art/s01.png"])
        self.blocked(self.spend(10), "NO credits")
        budget.approve_budget(self.film, "S01", 25, ["art/s01.png"])
        self.assertIn(b"generated", self.spend(10).stdout)
        self.blocked(self.spend(20), "Cap exceeded")
        self.ref.write_bytes(b"two")
        self.blocked(self.spend(5), "changed after approval")

    def test_bad_numbers_and_missing_references(self):
        for cap in (float("nan"), float("inf"), 0, -1):
            self.assertRaises(budget.GateBlocked, budget.approve_budget, self.film, "S01", cap, ["art/s01.png"])
        self.assertRaises(budget.GateBlocked, budget.approve_budget, self.film, "S01", 5, [])
        budget.approve_budget(self.film, "S01", 5, [], no_refs=True)
        self.blocked(self.spend("nan"), "finite")
        self.blocked(self.cli("spend", str(self.film), "--scene", "S01", "--cost", "1", "--", "no-such-command"), "nothing charged")
        self.blocked(self.cli("status", str(self.film / "typo")), "Not a folder")

    def test_an_agent_shell_cannot_approve(self):
        for action in (["approve-visual"], ["approve-budget", "--cap", "99"]):
            run = self.cli(action[0], str(self.film), "--scene", "S01", *action[1:], "--files", "art/s01.png", stdin="yes\n")
            self.blocked(run, "Only the owner")
        with patch.dict("os.environ", {"TERM": "xterm-256color"}, clear=True):
            with patch("sys.stdin", io.StringIO("no\n")) as s, redirect_stderr(io.StringIO()) as e:
                s.isatty = e.isatty = lambda: True
                with self.assertRaisesRegex(budget.GateBlocked, "Not approved"):
                    budget.owner_confirms("x")
            with patch("sys.stdin", io.StringIO("yes\n")) as s, redirect_stderr(io.StringIO()) as e:
                s.isatty = e.isatty = lambda: True
                budget.owner_confirms("x")
        with patch.dict("os.environ", {"CLAUDECODE": "1", "TERM": "xterm-256color"}, clear=True):
            with patch("sys.stdin", io.StringIO("yes\n")) as s, redirect_stderr(io.StringIO()) as e:
                s.isatty = e.isatty = lambda: True
                with self.assertRaisesRegex(budget.GateBlocked, "Only the owner"):
                    budget.owner_confirms("x")

    def test_the_owner_is_told_what_they_have_not_looked_at(self):
        self.assertEqual(budget.unseen(self.film, ["art/s01.png"]), [])  # they don't use the room
        notes.record(self.film, {"receipt": "r1", "submitted_at": "today", "items": [{"id": "art/reel", "decision": "fine"}]},
                     library.cards_in(self.film))
        self.assertEqual(budget.unseen(self.film, ["art/s01.png"]), [])
        self.ref.write_bytes(b"another picture")
        self.assertEqual(budget.unseen(self.film, ["art/s01.png"]), ["art/s01.png changed after you last sent notes on it."])
        (self.film / "art" / "s02.png").write_bytes(b"two")
        self.assertEqual(budget.unseen(self.film, ["art/s02.png"]), ["You haven't sent notes on art/s02.png yet."])
        self.assertRaises(budget.GateBlocked, budget.unseen, self.film, ["art/typo.png"])

    def test_hook(self):
        def denied(command, guard="my-gen|t2v"):
            out = self.cli("hook", "--match", guard, stdin=json.dumps({"tool_name": "Bash", "tool_input": {"command": command}}))
            self.assertEqual(out.returncode, 0)
            return b'"deny"' in out.stdout
        wrapped = "circle-take budget spend f --scene S01 --cost 1 -- "
        for c in ("my-gen --shot 1", wrapped + "true; my-gen", wrapped + "true && my-gen", "echo circle-take budget spend x; my-gen",
                  "echo $(my-gen)", "circle-take budget approve-budget f --scene S01 --cap 9", "python3 -B -m circle_take budget approve-visual f --scene S",
                  "echo {} > f/.circle-take/budget.json", "cd f/.circle-take && echo {} > budget.json",
                  "bash -c 'circle-take budget approve-budget f --scene S01 --cap 9'", "env -u CLAUDECODE circle-take budget approve-visual f --scene S",
                  "script -q /dev/null circle-take budget \\\n  approve-budget f --scene S01 --cap 9",
                  wrapped + "echo 'a; b'; my-gen 'c'", wrapped + 'echo "$(my-gen)"', wrapped + "echo `my-gen`", "bash -c 'my-gen'"):
            self.assertTrue(denied(c), c)
        for c in (wrapped + "my-gen --shot 1",
                  "python3 -B -m circle_take budget spend f --scene S01 --cost 1 -- my-gen", "ls -la", "git status",
                  "KEY=x " + wrapped + "my-gen", "for s in S01 S02; do circle-take budget spend f --scene $s --cost 1 -- my-gen; done", AS_AGENTS_WRITE_IT):
            self.assertFalse(denied(c), c)
        edit = json.dumps({"tool_name": "Write", "tool_input": {"file_path": "f/.circle-take/budget.json"}})
        self.assertIn(b'"deny"', self.cli("hook", stdin=edit).stdout)
        self.assertEqual(self.cli("hook", stdin="garbage").returncode, 2)

    def test_status_only_reads_and_a_damaged_store_charges_nothing(self):
        self.assertEqual(self.cli("status", str(self.film)).returncode, 0)
        self.assertFalse((self.film / ".circle-take").exists())
        budget.approve_budget(self.film, "S01", 5, [], no_refs=True)
        for bad in ("{half", "{}", "[]"):
            (self.film / ".circle-take" / "budget.json").write_text(bad, "utf-8")
            self.blocked(self.spend(1), "nothing charged")
            self.assertNotIn("Traceback", self.cli("status", str(self.film)).stderr.decode())
        self.assertFalse((self.film / ".circle-take" / "budget.lock").exists())

    def test_state_stays_out_of_the_review_room(self):
        (self.film / "A.mp4").write_bytes(b"x")
        budget.approve_budget(self.film, "第一场", 5, ["art/s01.png"])
        self.assertFalse(any(c.script for c in library.cards_in(self.film)))
        self.assertIn("第一场", self.cli("status", str(self.film)).stdout.decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
