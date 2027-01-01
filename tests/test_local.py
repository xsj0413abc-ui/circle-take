"""End-to-end checks use a temporary copy of the supplied silent sample."""
import base64
import json
import os
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import ProxyHandler, Request, build_opener

from circle_take import cli, library, mcp, notes, server

http = build_opener(ProxyHandler({}))


class LocalReview(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.root = self.base / "The Keeper"
        self.root.mkdir()
        (self.root / "A.mp4").write_bytes(b"placeholder")
        self.srv = server.make_server(self.root)
        self.url = "http://127.0.0.1:%d/" % self.srv.server_port
        threading.Thread(target=self.srv.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)

    def call(self, path, payload=None, headers=None):
        body = json.dumps(payload).encode() if payload is not None else None
        req = Request(self.url + path, body, {"Content-Type": "application/json", **(headers or {})})
        with http.open(req, timeout=8) as reply:
            data = reply.read()
            return json.loads(data) if "application/json" in reply.headers["Content-Type"] else data

    def accept(self, decision, **fields):
        item = {"id": "reel", "title": "The Keeper", "review_version": "one", "decision": decision, **fields}
        return self.call("api/submit", {"op": "local-check", "items": [item]})

    def test_retry_has_one_receipt(self):
        first = self.accept("[A] Keep")
        self.assertEqual(first, self.accept("[A] Keep"))
        self.assertEqual(len(notes.load(self.root)["submissions"]), 1)
        with self.assertRaises(HTTPError) as err:
            self.accept("[A] Retake")
        self.assertEqual(err.exception.code, 409)
        with self.assertRaises(HTTPError) as err:
            self.call("api/submit", {}, {"Origin": "https://invalid.example"})
        self.assertEqual(err.exception.code, 403)

    def test_private_files_are_not_served_or_attached(self):
        (self.root / "inside.dat").write_bytes(b"private")
        self.accept("[A 00:00.02] Keep", frames=[{"mark": "A 00:00.02", "file": "../other.jpg"}])
        for rel in ("inside.dat", ".circle-take/notes.json", "api/clip?src=inside.dat", "api/clip?src=script.md"):
            with self.assertRaises(HTTPError):
                self.call(rel)
        for rel in ("../other.jpg", "keyframes/not-an-attachment.jpg", ".circle-take/shots/../../other.jpg"):
            self.assertIsNone(notes.attachment(self.root, rel))
        subs = notes.load(self.root)["submissions"]
        self.assertIsNone(subs[0]["cards"][0]["notes"][0]["screenshot"])
        self.assertEqual([item["type"] for item in mcp.note_content(self.root, subs)], ["text"])

    def test_linked_images_and_stores_are_skipped(self):
        private = self.base / "private.jpg"
        private.write_bytes(b"\xff\xd8\xffnot an attachment")
        linked = self.root / "link.jpg"
        try:
            linked.symlink_to(private)
        except OSError:
            self.skipTest("symbolic links unavailable")
        self.assertNotIn(linked, [f.path for c in library.cards_in(self.root) for f in c.files])
        self.assertRaises(HTTPError, self.call, "link.jpg")
        shots = notes.store(self.root) / "shots"
        shots.mkdir(exist_ok=True)
        (shots / "link.jpg").symlink_to(private)
        self.assertIsNone(notes.attachment(self.root, ".circle-take/shots/link.jpg"))
        self.assertRaises(OSError, server.Room, self.root)

    def test_optional_features_can_be_absent(self):
        with patch("circle_take.ext.lineup.level", return_value=False), \
             patch("circle_take.ext.shots.level", return_value=False), \
             patch("circle_take.ext.shots.tool", return_value=None):
            can = server.Room(self.root).ext.can
        self.assertNotIn("lineup", can)
        self.assertNotIn("shots", can)
        self.assertNotIn("hear", can)
        self.assertTrue(can["clip"] and can["frames"] and can["rounds"])

    @unittest.skipUnless((cli.PKG / "demo").is_dir(), "no sample")
    def test_sample_cards_have_three_distinct_takes(self):
        cards = library.cards_in(cli.PKG / "demo")
        self.assertEqual([(c.kind, len(c.videos)) for c in cards[:2]], [("reel", 5), ("takes", 3)])
        self.assertEqual([v.take for v in cards[1].videos], [1, 2, 3])
        self.assertEqual(len({v.path.read_bytes() for v in cards[1].videos}), 3)
        self.assertEqual(sum(len(c.images) for c in cards), 9)
        self.assertFalse(any(c.audios for c in cards))

    @unittest.skipUnless((cli.PKG / "demo").is_dir(), "no sample")
    def test_crops_and_neighbouring_frames(self):
        data = (cli.PKG / "demo/keyframes/S01_lighthouse.jpg").read_bytes()
        url = "data:image/jpeg;base64," + base64.b64encode(data).decode()
        def image(t, crop=False):
            return self.call("api/frame", {"card": "reel", "clip": "A", "t": t,
                                            "circle": True, "crop": crop, "jpeg": url})["file"]
        whole, detail, next_frame = image(1.0), image(1.0, True), image(1.02)
        marks = [{"mark": "A 00:01.02", "file": next_frame},
                 {"mark": "A 00:01.00", "file": whole, "crop": detail}]
        self.accept("【A 00:01.00】［圈：左上］微调：提亮\n[A 00:01.02] Retake: dark", frames=marks)
        subs = notes.load(self.root)["submissions"]
        a, b = subs[0]["cards"][0]["notes"]
        self.assertEqual((a["screenshot"], a["crop"], a["verdict"], a["text"]), (whole, detail, "tweak", "提亮"))
        self.assertEqual((b["screenshot"], b["crop"]), (next_frame, None))
        self.assertEqual(self.call(quote(detail)), data)
        self.assertIn(quote(detail).encode(), self.call("notes.html?lang=zh"))
        self.assertEqual(sum(i["type"] == "image" for i in mcp.note_content(self.root, subs)), 3)
        self.assertEqual(len(mcp.note_content(self.root, subs, images=False)), 1)
        text_only = mcp.call("wait_for_notes", {"images": False, "timeout_seconds": 2},
                             self.root, lambda: False, lambda *_: None)
        self.assertEqual([x["type"] for x in text_only], ["text"])
        self.assertIn(detail, (notes.store(self.root) / "notes.md").read_text("utf-8"))

    @unittest.skipUnless(os.environ.get("CIRCLE_TAKE_TEST_MEDIA") == "1", "opt in to local decoder tests")
    def test_decoder_continuity_and_revisions(self):
        cli.demo_folder(self.root)
        clips = [{"name": f.stem, "src": f.name} for f in sorted(self.root.glob("S0[34]_*.mp4"))]
        can = self.call("api/can")
        src = clips[0]["src"]
        self.assertEqual(self.call("api/clip?src=" + src)["fps"], 24)
        refs = [{"name": f.stem, "ref": "cast/" + f.name} for f in (self.root / "cast").glob("*.jpg")]
        def until(path, data=None, ready=lambda x: x["state"] != "working"):
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                result = self.call(path, data)
                if ready(result):
                    return result
                time.sleep(.2)
            self.fail("timed out: " + path)
        self.accept("[S03_whos_there] Retake", clips=clips)
        prior = until("api/prev", {"id": "reel", "version": "two", "clips": clips}, lambda x: x["found"])
        self.assertTrue(prior["clips"][0]["same"])
        self.assertEqual(self.call(quote(prior["clips"][0]["kept"])), (self.root / src).read_bytes())
        if can.get("shots"):
            self.assertEqual(until("api/shots?src=" + src)["state"], "done")
        if can.get("lineup"):
            task = self.call("api/lineup", {"clips": clips, "cast": refs})
            result = until("api/lineup/" + task["job"])
            self.assertEqual(result["state"], "done", result.get("error"))
            self.assertEqual(result["level"], can["lineup"])
            self.assertEqual(result["done"], len(clips))
            self.assertGreater(len(result["seams"]), 0)
            self.assertTrue(result["faces"])
            for img in result["faces"]:
                self.assertGreater(len(self.call(quote(img["img"]))), 100)
            print("Checked", can["lineup"], "view. Images", len(result["faces"]), "Cuts", len(result["seams"]))
