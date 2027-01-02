"""What happens after the notes go out: the fix comes back, the shot keeps its place,
and every note is checked once, next to the version it was about."""
import json
import os
import re
import shutil
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

from circle_take import library, notes, page, server

http = build_opener(ProxyHandler({}))


class SecondRound(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, str(self.dir), True)
        for name in ("S01", "S02", "S03"):
            self.put(name + ".mp4")
        self.httpd = server.make_server(self.dir)
        self.url = "http://127.0.0.1:%d/" % self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def put(self, name, body=None, age=60):
        (self.dir / name).write_bytes((body or name).encode() * 9)
        os.utime(str(self.dir / name), (time.time() - age,) * 2)

    def cards(self):
        """{card id: [files]}, with a * on the cards the director still has to answer."""
        cards = library.cards_in(self.dir, notes.load(self.dir)["submissions"])
        return {c.id + ("" if c.answered else "*"): [f.stem for f in c.videos + c.images] for c in cards}

    def call(self, path, payload):
        req = Request(self.url + path, json.dumps(payload).encode(), {"Content-Type": "application/json"})
        with http.open(req, timeout=8) as r:
            return json.load(r)

    def clips(self, card):
        cards = {c.id: c for c in library.cards_in(self.dir, notes.load(self.dir)["submissions"])}
        return [{"name": f.label, "src": f.rel + "?v=" + f.stamp} for f in cards[card].videos]

    def send(self, card, text):
        """Sends like the page does. Returns the notes."""
        before, clips = self.cards(), self.clips(card)
        receipt = self.call("api/submit", {"items": [{"id": card, "title": card, "decision": text, "review_version": str(before),
                                                      "clips": clips}]})["receipt"]
        self.assertEqual([k.rstrip("*") for k in self.cards()], [k.rstrip("*") for k in before], "sending must not move anything")
        kept = self.dir / ".circle-take"
        deadline = time.time() + 8  # the last round is filed in the background
        while clips and time.time() < deadline and not any(receipt in p.read_text("utf-8") for p in kept.rglob("*.jsonl")):
            time.sleep(0.02)
        return notes.load(self.dir)["submissions"][-1]["cards"][0]["notes"]

    def last_round(self, card):
        """Opens the page, then asks what was said about this card last time."""
        with http.open(self.url + "cards.html", timeout=8) as r:
            prev = re.search(r'data-id="%s".*?data-prev="(.*?)"' % re.escape(card), r.read().decode("utf-8")).group(1)
        while True:
            got = self.call("api/prev", {"id": card, "version": "now", "prev": prev, "clips": self.clips(card)})
            if not got.get("aligning"):
                return got
            time.sleep(0.05)

    def test_one_fix_takes_the_old_ones_place(self):
        self.assertEqual(self.cards(), {"reel*": ["S01", "S02", "S03"]})
        note = self.send("reel", "[S02 00:00.40] hands look wrong")[0]
        self.assertEqual(self.cards(), {"reel": ["S01", "S02", "S03"]})
        self.put("S02_v2.mp4")
        notes.mark_done(self.dir, [note["id"]], "redrew the hands")
        self.assertEqual(self.cards(), {"reel*": ["S01", "S02_v2", "S03"]})
        with http.open(self.url + "S02.mp4", timeout=8) as r:
            self.assertEqual(r.read(), b"S02.mp4" * 9)  # replaced, but still there to compare with
        got = self.last_round("reel")
        self.assertEqual(got["decision"], "[S02 00:00.40] hands look wrong")
        self.assertEqual(got["done"], [{"head": "S02 00:00.40", "text": "hands look wrong", "reply": "redrew the hands"}])
        self.send("reel", "All good, keep going")
        self.assertEqual(self.cards(), {"reel": ["S01", "S02_v2", "S03"]})
        self.put("S02_v3.mp4")
        self.assertEqual(self.cards(), {"reel*": ["S01", "S02_v3", "S03"]})

    def test_several_fixes_get_their_own_card_and_take_the_note_along(self):
        self.send("reel", "a bit slow overall\n[S01] Keep\n[S02 00:00.40] hands look wrong\nboth of them\n[S03] Retake: too dark")
        self.put("S02_v2.mp4")
        self.put("S02_v3.mp4")
        self.assertEqual(self.cards(), {"reel": ["S01", "S03"], "takes:S02*": ["S02", "S02_v2", "S02_v3"]})
        self.assertEqual(self.last_round("takes:S02")["decision"], "[S02 00:00.40] hands look wrong\nboth of them")
        self.send("takes:S02", "Use take 2\n[S02_v2 00:00.10] still a bit stiff")
        self.put("S03_v2.mp4")
        self.assertEqual(self.cards(), {"reel*": ["S01", "S03_v2"], "takes:S02": ["S02", "S02_v2", "S02_v3"]})
        self.assertEqual(self.last_round("reel")["decision"], "a bit slow overall\n[S01] Keep\n[S03] Retake: too dark")
        self.put("S02_v4.mp4")
        self.assertEqual(self.cards()["takes:S02*"], ["S02", "S02_v2", "S02_v3", "S02_v4"])
        self.assertIn("still a bit stiff", self.last_round("takes:S02")["decision"])

    def test_replies_reach_cards_without_clips(self):
        (self.dir / "stills").mkdir()
        self.put("stills/K1.png")
        note = self.send("stills/reel", "[Frame 1 · K1] too dark")[0]
        notes.mark_done(self.dir, [note["id"]], "lit the window")
        self.put("stills/K1_v2.png")
        self.assertEqual(self.cards()["stills/reel*"], ["K1", "K1_v2"])
        self.assertEqual(self.last_round("stills/reel")["done"], [{"head": "Frame 1 · K1", "text": "too dark", "reply": "lit the window"}])

    def test_only_something_new_brings_a_card_back(self):
        self.send("reel", "[S03] Retake")
        (self.dir / "S03.mp4").unlink()
        self.assertEqual(self.cards(), {"reel": ["S01", "S02"]})
        self.assertEqual(self.last_round("reel")["decision"], "[S03] Retake")  # gone, not moved: still worth a look
        self.put("S01.mp4", "rendered over the old file")
        self.assertEqual(self.cards(), {"reel*": ["S01", "S02"]})

    def test_an_overwritten_old_version_is_not_hidden(self):
        self.send("reel", "[S01] Retake")
        self.put("S01_v2.mp4")
        self.send("reel", "[S01_v2] Retake")
        self.put("S01.mp4", "rendered over the first one")
        self.assertEqual(self.cards(), {"reel*": ["S01", "S02", "S03"]})

    def test_takes_you_start_with_stay_together(self):
        self.put("S04_take1.mp4")
        self.put("S04_take2.mp4")
        self.send("takes:S04", "Use take 2")
        self.assertEqual(self.cards(), {"reel*": ["S01", "S02", "S03"], "takes:S04": ["S04_take1", "S04_take2"]})
        self.put("S04_take3.mp4")
        self.assertEqual(self.cards()["takes:S04*"], ["S04_take1", "S04_take2", "S04_take3"])

    def test_pictures_stay_on_their_card_when_the_last_clip_leaves(self):
        for name in ("S02.mp4", "S03.mp4"):
            (self.dir / name).unlink()
        self.put("K1.png")
        self.send("reel", "[S01] Retake")
        self.put("S01_v2.mp4")
        self.put("S01_v3.mp4")
        self.assertEqual(self.cards(), {"takes:S01*": ["S01", "S01_v2", "S01_v3"], "reel": ["K1"]})

    def test_notes_that_cannot_be_read_are_kept(self):
        self.send("reel", "[S01] Retake")
        path = self.dir / ".circle-take" / "notes.json"
        half = path.read_text("utf-8")[:-3]
        path.write_text(half, "utf-8")
        self.send("reel", "[S02] Retake")
        self.assertEqual((path.parent / "notes.broken.json").read_text("utf-8"), half)

    def test_rooms_from_0_2_0_open_as_they_were(self):
        self.send("reel", "[S01] Keep")
        path = self.dir / ".circle-take" / "notes.json"
        data = json.loads(path.read_text("utf-8"))
        del data["submissions"][0]["cards"][0]["stamps"]
        path.write_text(json.dumps(data), "utf-8")
        self.assertEqual(self.cards(), {"reel": ["S01", "S02", "S03"]})
        self.put("S01_v2.mp4")
        self.assertEqual(self.cards(), {"reel*": ["S01_v2", "S02", "S03"]})

    def test_a_clip_that_is_still_downloading_is_not_here_yet(self):
        def shown():
            with http.open(self.url + "cards.html", timeout=8) as r:
                return re.findall(r'src="(S\d+\.mp4)\?v=(.*?)"', r.read().decode("utf-8"))

        before = shown()
        self.assertEqual([name for name, _ in before], ["S01.mp4", "S02.mp4", "S03.mp4"])
        (self.dir / "S02.mp4").write_bytes(b"")
        self.assertEqual(shown(), before)
        self.put("S02.mp4", "half of a new one", age=1)
        self.put("S04.mp4", "half", age=1)
        self.assertEqual(shown(), before)
        self.put("S02.mp4", "all of the new one")
        self.put("S04.mp4", "all of it")
        after = shown()
        self.assertEqual([name for name, _ in after], ["S01.mp4", "S02.mp4", "S03.mp4", "S04.mp4"])
        self.assertNotEqual(after[1], before[1])
        (self.dir / "S03.mp4").unlink()
        gone = shown()
        self.put("S03.mp4", "half, and the old one is no longer there", age=1)
        self.assertEqual([name for name, _ in gone], ["S01.mp4", "S02.mp4", "S04.mp4"])
        self.assertEqual(shown(), gone)

    def test_the_page_knows_what_was_answered(self):
        self.send("reel", "[S01] Retake")
        cards = library.cards_in(self.dir, notes.load(self.dir)["submissions"])
        self.assertRegex(page.render(cards, "x"), r'data-answered="\d{4}-\d\d-\d\d ')
        self.put("S01_v2.mp4")
        cards = library.cards_in(self.dir, notes.load(self.dir)["submissions"])
        self.assertIn('data-answered=""', page.render(cards, "x"))


if __name__ == "__main__":
    unittest.main()
