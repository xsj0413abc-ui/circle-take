import base64
import binascii
import json
import os
import re
import struct
import threading
from datetime import date

ONE = 3 * 1024 * 1024
TOTAL = int(os.environ.get("CIRCLE_TAKE_FRAMES_CAP") or 400 * 1024 * 1024)
PREFIX = "data:image/jpeg;base64,"
FOLDER, LEDGER = "shots", "index.jsonl"
lock = threading.Lock()


def safe(s, most=120):
    s = re.sub(r'[\x00-\x1f\x7f/\\:*?"<>|\u2028\u2029]+', "-", str(s))
    s = re.sub(r"\s+", "", s).strip(".-_ ")
    while len(s.encode("utf-8")) > most:
        s = s[:-1]
    return s or "untitled"


def jpeg_size(data):
    if len(data) < 64 or data[:3] != b"\xff\xd8\xff" or data[-2:] != b"\xff\xd9":
        return None
    i = 2
    while i + 4 <= len(data):
        if data[i] != 0xFF:
            return None
        mark = data[i + 1]
        if mark == 0xFF:
            i += 1
            continue
        if mark == 0x01 or 0xD0 <= mark <= 0xD9:
            i += 2
            continue
        n = struct.unpack_from(">H", data, i + 2)[0]
        if 0xC0 <= mark <= 0xCF and mark not in (0xC4, 0xC8, 0xCC):
            if i + 9 > len(data):
                return None
            h, w = struct.unpack_from(">HH", data, i + 5)
            return (w, h) if 0 < w <= 8192 and 0 < h <= 8192 else None
        if mark == 0xDA or n < 2:
            return None
        i += 2 + n
    return None


def stamp(t):
    x = int(round(float(t) * 100))
    if not 0 <= x < 100 * 3600 * 100:
        raise ValueError("bad_time")
    return "%02d-%02d.%02d" % (x // 6000, x // 100 % 60, x % 100)


def trim(root, keep):
    ledger = root / LEDGER
    try:
        rows = [json.loads(s) for s in ledger.read_text("utf-8").splitlines() if s.strip()]
    except (OSError, ValueError):
        return
    total = sum(r["n"] for r in rows)
    if total <= TOTAL:
        return
    held, olds, gone = {}, {}, set()
    for i, r in enumerate(rows):
        held[r.get("c", "")] = held.get(r.get("c", ""), 0) + r["n"]
        if root / r["f"] != keep:
            olds.setdefault(r.get("c", ""), []).append(i)
    while total > TOTAL * .9 and any(olds.values()):
        who = max((c for c in olds if olds[c]), key=lambda c: held[c])
        i = olds[who].pop(0)
        p = root / rows[i]["f"]
        gone.add(i)
        total -= rows[i]["n"]
        held[who] -= rows[i]["n"]
        try:
            if root.resolve() in p.resolve().parents and not p.is_symlink():
                p.unlink()
                for d in (p.parent, p.parent.parent):
                    if d != root and not any(d.iterdir()):
                        d.rmdir()
        except OSError:
            pass
    left = [r for i, r in enumerate(rows) if i not in gone]
    tmp = ledger.with_suffix(".tmp")
    tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in left), "utf-8")
    tmp.replace(ledger)


def register(app):
    @app.post("api/frame", limit=ONE * 4 // 3 + 8192)
    def frame(req):
        body = req.json
        card, clip, url, crew = body.get("card"), body.get("clip"), body.get("jpeg"), app.crew(body.get("crew"))
        if not all(isinstance(x, str) and x for x in (card, clip, url)) or not url.startswith(PREFIX):
            raise ValueError("bad_fields")
        try:
            data = base64.b64decode(url[len(PREFIX):], validate=True)
        except binascii.Error:
            raise ValueError("bad_base64")
        if len(data) > ONE:
            raise ValueError("too_big")
        if not jpeg_size(data):
            raise ValueError("not_jpeg")
        t = body.get("t")
        if t is not None and (isinstance(t, bool) or not isinstance(t, (int, float))):
            raise ValueError("bad_time")
        name = safe(clip, 150) + ("" if t is None else "_" + stamp(t))
        name += ("_circle" if body.get("circle") else "") + ("_crop" if body.get("crop") else "")

        with lock:
            root = app.store / FOLDER
            folder = root / date.today().isoformat() / safe(card)
            folder.mkdir(parents=True, exist_ok=True)
            if app.base not in folder.resolve().parents:
                raise ValueError("outside")
            for k in range(1, 1000):
                path = folder / (name + ("" if k == 1 else "_%d" % k) + ".jpg")
                if path.is_symlink():
                    continue
                if not path.exists():
                    break
                if path.read_bytes() == data:
                    return {"file": app.rel(path)}
            else:
                raise ValueError("too_many")
            tmp = folder / ".frame.tmp"
            tmp.write_bytes(data)
            tmp.replace(path)
            with (root / LEDGER).open("a", encoding="utf-8") as f:
                f.write(json.dumps(dict({"f": path.relative_to(root).as_posix(), "n": len(data)}, **({"c": crew} if crew else {})), ensure_ascii=False) + "\n")
            trim(root, path)
        return {"file": app.rel(path)}

    app.can["frames"] = True
