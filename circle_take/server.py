"""Loopback web server for one folder. Listens on 127.0.0.1 only and never calls out."""
import hashlib
import json
import os
import re
import socket
import sys
import threading
import time
import uuid
from datetime import datetime
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from . import __version__, library, notes, page
from .library import STORE

HOST = "127.0.0.1"
PKG = Path(__file__).resolve().parent
WEB = PKG / "web"
TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".jsonl": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
    ".gif": "image/gif", ".avif": "image/avif", ".bmp": "image/bmp",
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".ogv": "video/ogg",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg", ".flac": "audio/flac",
}
ASSETS = re.compile(r"^(boot\.js|viewer\.(?:en|zh)\.(?:js|css))$")


def load_extensions(folder):
    """Optional features (clip info, lineup, …). If they break, watching and sending still work."""
    try:
        from .ext import ext
        return ext.App(folder)
    except Exception as exc:
        print("extensions off:", type(exc).__name__, exc, file=sys.stderr, flush=True)
        return None


class Room:
    """Everything one running server knows about its folder."""

    def __init__(self, folder):
        self.folder = Path(folder).resolve()
        self.id = library.folder_id(self.folder)
        self.lock = threading.RLock()
        self._cards, self._had, self._files, self._at = [], {}, {}, 0.0
        store = notes.store(self.folder)
        if any(p.is_symlink() for p in store.rglob("*")):
            raise OSError("Refusing links inside the review store")
        self.ext = load_extensions(self.folder)
        if self.ext:
            self.ext.file = self.resolve_media
            if "api/prev" in self.ext.posts:
                ask, *rest = self.ext.posts["api/prev"]
                self.ext.posts["api/prev"] = (lambda req: self.last_round(ask(req), req.json["id"]), *rest)

    def resolve_media(self, src):
        if not isinstance(src, str) or not src or "\0" in src:
            raise ValueError("bad_src")
        parsed = urlparse(src)
        path = self.media(unquote(parsed.path).lstrip("/")) if not parsed.scheme and not parsed.netloc else None
        if not path or path.suffix.lower() not in library.IMAGE | library.VIDEO | library.AUDIO:
            raise ValueError("bad_src")
        return path

    def cards(self, max_age=1.5):
        with self.lock:
            if time.time() - self._at >= max_age:
                self._had, self._files = self._files, {}
                self._cards, self._at = library.cards_in(self.folder, notes.load(self.folder)["submissions"], self.landed), time.time()
            return self._cards

    def landed(self, f):
        """A clip that is still downloading isn't here yet. Until it has been still for three seconds, the room keeps what it had."""
        if self._at and abs(time.time() - f.mtime) < 3:
            f = self._had.get(f.rel)
        if f:
            self._files[f.rel] = f
        return f

    def last_round(self, got, card_id):
        """What was said about this card last time, with what the agent said about each note."""
        past = [(s["id"], c) for s in notes.load(self.folder)["submissions"] for c in s["cards"]]
        if got["found"]:
            past = [c for receipt, c in past if (receipt, c["id"]) == (got["receipt"], got["id"])]
            got["decision"] = self.still_here(got, card_id)
        else:  # pictures and scripts have no old version to line up, but the agent may have replied
            past = [c for _, c in past if c["id"] == card_id][-1:]
        got["done"] = [{"head": notes.head_of(n), "text": n["text"], "reply": n["reply"]} for c in past for n in c["notes"] if n["done"]]
        return got

    def still_here(self, got, card_id):
        """Each note is checked once, on the card its shot is on now."""
        now = {f.rel: c.id for c in self.cards() for f in c.files + c.older}
        was = {c["name"]: unquote(c["src"].split("?")[0]) for c in got["clips"]}
        lines, here = [], got["id"] == card_id
        for line in got["decision"].split("\n"):
            m = notes.BLOCK.match(line)
            if m:
                stamp = notes.STAMP.match(m.group(1))
                here = now.get(was.get(stamp.group(1) if stamp else m.group(1)), got["id"]) == card_id
            if here:
                lines.append(line)
        return "\n".join(lines)

    def media(self, rel):
        """Only files the scan found, or files inside .circle-take/, are ever served."""
        if not rel or "\0" in rel or ".." in Path(rel).parts:
            return None
        target = self.folder / rel
        if target.resolve() != target or self.folder not in target.parents or not target.is_file():
            return None
        if (self.folder / STORE) in target.parents:
            return target if target.suffix.lower() in library.IMAGE | library.VIDEO | library.AUDIO else None
        for age in (30, 0):
            for c in self.cards(age):
                for f in c.files + c.older:
                    if f.rel == rel:
                        return f.path
        return None

    def standby(self):
        for c in self.cards():
            if c.images:
                return c.images[0].path
        return None


class Handler(BaseHTTPRequestHandler):
    server_version = "CircleTake/" + __version__
    room = None

    def log_message(self, fmt, *args):
        pass

    def send_bytes(self, code, data, ctype):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def send_json(self, code, payload):
        self.send_bytes(code, json.dumps(payload, ensure_ascii=False).encode("utf-8"), TYPES[".json"])

    def send_file(self, path, ctype=None):
        try:
            size = path.stat().st_size
            f = path.open("rb")
        except OSError:
            return self.send_error(404)
        with f:
            start, end, code = 0, size - 1, 200
            m = re.match(r"bytes=(\d*)-(\d*)$", (self.headers.get("Range") or "").split(",")[0].strip())
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
                else:
                    start = max(0, size - int(m.group(2)))
                if start > end or start >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", "bytes */%d" % size)
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                code = 206
            length = max(0, end - start + 1)
            self.send_response(code)
            self.send_header("Content-Type", ctype or TYPES.get(path.suffix.lower(), "application/octet-stream"))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if code == 206:
                self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
            self.send_header("Content-Length", str(length))
            self.end_headers()
            if self.command == "HEAD":
                return
            f.seek(start)
            while length > 0:
                chunk = f.read(min(length, 256 * 1024))
                if not chunk:
                    break
                self.wfile.write(chunk)
                length -= len(chunk)

    def local_host(self):
        port = self.server.server_address[1]
        return self.headers.get("Host", "").lower() in ("127.0.0.1:%d" % port, "localhost:%d" % port)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        try:
            if not self.local_host():  # a web page elsewhere must not be able to read your folder
                return self.send_error(403)
            self.route_get()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self.close_connection = True

    def route_get(self):
        room = self.room
        parsed = urlparse(self.path)
        rel = unquote(parsed.path).lstrip("/")
        query = parse_qs(parsed.query)
        if rel in ("", "index.html"):
            return self.send_file(WEB / "index.html")
        if ASSETS.match(rel):
            return self.send_file(WEB / rel)
        if rel == "cards.html":
            return self.send_bytes(200, page.render(room.cards(0), room.id).encode("utf-8", "replace"), TYPES[".html"])
        if rel == "notes.html":
            return self.send_bytes(200, notes_page(room.folder, (query.get("lang") or ["en"])[0]).encode("utf-8", "replace"), TYPES[".html"])
        if rel == "history.jsonl":
            lines = [json.dumps({"submitted_at": s["at"], "items": [{"id": c["id"], "title": c["title"], "decision": c["raw"]} for c in s["cards"]]}, ensure_ascii=False)
                     for s in notes.load(room.folder)["submissions"][-40:]]
            return self.send_bytes(200, "\n".join(lines).encode("utf-8"), TYPES[".jsonl"])
        if rel == "_ct/standby.jpg":
            image = room.standby()
            return self.send_file(image) if image else self.send_error(404)
        if rel == "api/health":
            return self.send_json(200, {"ok": True, "app": "circle-take", "version": __version__, "folder": room.id})
        if rel == "api/stamp":
            return self.send_json(200, {"stamp": library.signature(room.cards(1.0))})
        if rel == "api/latest":
            subs = notes.load(room.folder)["submissions"]
            last = subs[-1] if subs else None
            latest = notes.read_json(room.folder / STORE / "latest.json", {})
            return self.send_json(200, {"items": latest.get("items", []), "submitted_at": last and last["at"], "receipt": last and last["id"]})
        if rel.startswith("api/delivery/"):
            receipt = rel.rsplit("/", 1)[-1]
            status = "confirmed" if receipt in notes.read_ids(room.folder) else "pending" if notes.someone_waiting(room.folder) else "attention"
            return self.send_json(200, {"status": status, "read_with": 'circle-take wait "%s"' % room.folder})
        if rel.startswith("api/"):
            out = room.ext and room.ext.do_get(rel, parsed.query)
            return self.send_bytes(out.code, out.data, out.ctype) if out else self.send_error(404)
        target = room.media(rel)
        return self.send_file(target) if target else self.send_error(404)

    def do_POST(self):
        try:
            self.route_post()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self.close_connection = True

    def route_post(self):
        room = self.room
        parsed = urlparse(self.path)
        rel = unquote(parsed.path).lstrip("/")
        limit, kinds, fn, tail = 8_000_000, ("application/json",), None, ""
        if rel != "api/submit":
            found, tail = room.ext.find(room.ext.posts, rel) if room.ext else (None, "")
            if not found:
                return self.send_error(404)
            fn, limit, kinds = found
        host = self.headers.get("Host", "").lower()
        if (not self.local_host() or
                self.headers.get("Origin", "http://" + host) != "http://" + host or
                self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none") or
                self.headers.get_content_type() not in kinds):
            return self.send_json(403, {"ok": False, "error": "same_origin_json_required"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > limit:
            return self.send_json(400, {"ok": False, "error": "invalid_length"})
        body = self.rfile.read(length)
        if fn:
            from .ext import ext
            out = room.ext.run(fn, ext.Req(rel, tail, parsed.query, body, self.headers.get_content_type()))
            return self.send_bytes(out.code, out.data, out.ctype)
        try:
            payload = json.loads(body.decode("utf-8"))
        except ValueError:
            return self.send_json(400, {"ok": False, "error": "invalid_json"})
        if not isinstance(payload, dict):
            return self.send_json(400, {"ok": False, "error": "invalid_json"})
        items = payload.get("items")
        if (not isinstance(items, list) or not items or
                any(not isinstance(it, dict) or
                    any(not isinstance(it.get(k), str) or not it[k].strip() for k in ("id", "decision")) or
                    not isinstance(it.get("title", ""), str) or
                    not isinstance(it.get("review_version", ""), str) for it in items)):
            return self.send_json(400, {"ok": False, "error": "invalid_items"})
        for it in items:
            it.setdefault("title", it["id"])
        rec = {"receipt": uuid.uuid4().hex, "submitted_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "count": len(items), "items": items}
        op = payload.get("op")
        if op is not None:
            if not isinstance(op, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,96}", op):
                return self.send_json(400, {"ok": False, "error": "invalid_operation"})
            keys = [(x["id"], x.get("review_version"), x["decision"]) for x in items]
            rec.update(op=op, fingerprint=hashlib.sha256(json.dumps(keys).encode()).hexdigest())
        with room.lock:
            try:
                if op:
                    prior = next((s for s in reversed(notes.load(room.folder)["submissions"]) if s.get("op") == op), None)
                    if prior:
                        if prior["fingerprint"] != rec["fingerprint"]:
                            return self.send_json(409, {"ok": False, "error": "operation_mismatch"})
                        return self.send_json(200, {"ok": True, "count": len(items), "submitted_at": prior["at"], "receipt": prior["id"]})
                sub = notes.record(room.folder, rec, room.cards(0))
                notes.write_atomic(notes.store(room.folder) / "latest.json", json.dumps(rec, ensure_ascii=False))
            except OSError as exc:
                return self.send_json(500, {"ok": False, "error": type(exc).__name__})
        if room.ext:
            room.ext.submitted(rec)
        print("notes in: %d card(s), %d note(s)" % (len(items), sum(len(c["notes"]) for c in sub["cards"])), flush=True)
        return self.send_json(200, {"ok": True, "count": len(items), "submitted_at": rec["submitted_at"], "receipt": rec["receipt"]})


def notes_page(folder, lang):
    zh = lang == "zh"
    t = (lambda en, cn: cn) if zh else (lambda en, cn: en)
    out = []
    for sub in reversed(notes.load(folder)["submissions"]):
        out.append("<h2>%s</h2>" % escape(sub["at"]))
        for card in sub["cards"]:
            out.append("<h3>%s</h3><ul>" % escape(card["title"]))
            for n in card["notes"]:
                head = notes.head_of(n) or t("Overall", "整体")
                text = t(": ", "：").join(x for x in (n["verdict"] and {"keep": t("Keep", "通过"), "tweak": t("Tweak", "微调"), "retake": t("Retake", "重拍")}[n["verdict"]], n["text"]) if x)
                shot = "".join('<a href="%s"><img src="%s" alt="%s" loading="lazy"></a>' %
                               (quote(n[key]), quote(n[key]), label)
                               for key, label in (("screenshot", t("Frame", "整帧")), ("crop", t("Detail", "局部")))
                               if notes.attachment(folder, n.get(key)))
                done = '<em>%s%s</em>' % (t("Done", "已改"), escape("  " + n["reply"]) if n["reply"] else "") if n["done"] else ""
                out.append("<li%s><b>%s</b><p>%s</p>%s%s</li>" % (' class="done"' if n["done"] else "", escape(head), escape(text), done, shot))
            out.append("</ul>")
    return ('<!doctype html><html lang="%s"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>%s</title><style>'
            'body{margin:0 auto;max-width:720px;padding:48px 24px;background:#111012;color:#e9e6e3;font:15px/1.6 -apple-system,"Segoe UI","PingFang SC",sans-serif}'
            'a{color:inherit}h1{font-size:34px;margin:0 0 6px}h2{font-size:13px;color:#8d8885;margin:44px 0 0}h3{font-size:21px;margin:10px 0}ul{list-style:none;padding:0;margin:0}'
            'li{padding:14px 0;border-top:2px solid #000}p{margin:2px 0;white-space:pre-wrap}em{color:#8fbf8f;font-style:normal}li.done p{color:#8d8885}img{display:block;max-width:min(100%%,420px);margin-top:8px}</style>'
            '<a href="./">%s</a><h1>%s</h1>%s</html>') % (lang if zh else "en", t("All notes", "全部意见"), t("Back to the picture", "回到画面"), t("All notes", "全部意见"),
                                                     "".join(out) or "<p>%s</p>" % t("Nothing sent yet.", "还没交过意见。"))


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"  # on Windows this would let two servers share a port

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


def preferred_port(folder):
    """Stable per folder, so drafts kept by the browser survive restarts."""
    return 4800 + int(library.folder_id(folder)[:6], 16) % 190


def in_use(port):
    with socket.socket() as s:
        s.settimeout(0.25)
        return s.connect_ex((HOST, port)) == 0


def make_server(folder, port=None):
    handler = type("BoundHandler", (Handler,), {"room": Room(folder)})
    first = port or preferred_port(folder)
    for p in list(range(first, first + 20)) + [0]:
        if p and in_use(p):
            continue
        try:
            return Server((HOST, p), handler)
        except OSError:
            continue
    raise OSError("no free port")


def state_file(folder):
    return Path(folder) / STORE / "server.json"


def running(folder):
    """The URL of a server already showing this folder, or None."""
    from urllib.request import ProxyHandler, build_opener
    state = notes.read_json(state_file(folder), {})
    port = state.get("port")
    if not isinstance(port, int) or not in_use(port):
        return None
    url = "http://%s:%d/" % (HOST, port)
    try:
        with build_opener(ProxyHandler({})).open(url + "api/health", timeout=2) as r:  # loopback only, never through a proxy
            got = json.load(r)
    except (OSError, ValueError):
        return None
    return url if got.get("folder") == library.folder_id(folder) else None
