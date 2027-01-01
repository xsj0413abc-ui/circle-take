import io
import json
import shutil
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

from circle_take import library, mcp, notes, server

http = build_opener(ProxyHandler({}))


class Room(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        for name in ("S07_v1.mp4", "S07_v2.mp4", "S08.mp4", "shot_01.mp4", "shot_02.mp4"):
            (self.dir / name).write_bytes(b"0123456789" * 10)
        (self.dir / "script.md").write_text("## Scene 1\nZHOU: Hello.\n", encoding="utf-8")
        self.httpd = server.make_server(self.dir)
        self.url = "http://127.0.0.1:%d/" % self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        shutil.rmtree(str(self.dir), ignore_errors=True)

    def get(self, path, headers=None):
        with http.open(Request(self.url + path, headers=headers or {}), timeout=5) as r:
            return r.status, r.read()

    def post(self, path, payload):
        req = Request(self.url + path, json.dumps(payload).encode(), {"Content-Type": "application/json"})
        with http.open(req, timeout=5) as r:
            return json.load(r)

    def test_cards(self):
        cards = {c.id: c for c in library.cards_in(self.dir)}
        self.assertEqual([f.take for f in cards["takes:S07"].videos], [1, 2])
        self.assertEqual(len(cards["reel"].videos), 3)  # "shot_01" and "shot_02" are shots, not takes
        self.assertIn("script:script", cards)

    def test_pages_and_ranges(self):
        for path in ("", "boot.js", "viewer.en.js", "viewer.zh.js", "viewer.en.css", "cards.html", "notes.html"):
            self.assertEqual(self.get(path)[0], 200, path)
        status, body = self.get("S08.mp4", {"Range": "bytes=2-5"})
        self.assertEqual((status, body), (206, b"2345"))

    def test_only_the_folder_is_served(self):
        for path in ("../secret", "%2e%2e/secret", "script.md/../../secret", ".circle-take/../../secret"):
            with self.assertRaises(Exception):
                self.get(path)
        with self.assertRaises(Exception):
            self.get("cards.html", {"Host": "evil.example"})

    def test_notes_reach_the_agent(self):
        text = "Use take 2\n[S07_v2 00:01.40] too bright {circle: upper left, x 1–2%, y 3–4%}"
        got = self.post("api/submit", {"items": [{"id": "takes:S07", "title": "S07", "decision": text}]})
        self.assertTrue(got["ok"])
        subs = notes.wait_for(self.dir, timeout=2)
        choice, frame = subs[0]["cards"][0]["notes"]
        self.assertEqual((choice["kind"], choice["file"]), ("choice", "S07_v2.mp4"))
        self.assertEqual((frame["time"], frame["text"], len(frame["circle"])), (1.4, "too bright", 1))
        self.assertEqual(notes.wait_for(self.dir, timeout=0.3), [])
        self.assertEqual(notes.mark_done(self.dir, [frame["id"]], "dimmed"), [frame["id"]])
        self.assertIn("dimmed", (self.dir / ".circle-take" / "notes.md").read_text("utf-8"))

    def test_mcp(self):
        messages = [
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
            {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
            {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "list_clips", "arguments": {}}},
        ]
        out = io.BytesIO()
        import sys
        keep = sys.stdout
        try:
            mcp.run(self.dir, io.BytesIO("".join(json.dumps(m) + "\n" for m in messages).encode()), out)
        finally:
            sys.stdout = keep
        replies = {m["id"]: m for m in (json.loads(line) for line in out.getvalue().splitlines())}
        self.assertEqual(len(replies[2]["result"]["tools"]), 5)
        self.assertIn("S07_v2.mp4", replies[3]["result"]["content"][0]["text"])


if __name__ == "__main__":
    unittest.main()
