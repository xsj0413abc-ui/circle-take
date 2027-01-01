""
import struct
from collections import Counter

STANDARD = (24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 90, 120)
MAX_HEAD = 64 * 1024 * 1024
MAX_AT = 60000
CACHE = {}


def snap(fps, tol=2e-4):
    ""
    best = min(STANDARD, key=lambda s: abs(s - fps))
    return best if abs(best - fps) <= best * tol else fps


def uneven(gaps, slack):
    ""
    gaps = gaps[:-1] if len(gaps) > 2 else gaps
    if not gaps:
        return False
    usual = Counter(gaps).most_common(1)[0][0]
    return any(abs(g - usual) > max(slack, usual * .04) for g in gaps)


# ---------------------------------------------------------------- mp4 / mov
def boxes(data, a=0, b=None):
    ""
    b = len(data) if b is None else b
    while a + 8 <= b:
        size, kind = struct.unpack_from(">I4s", data, a)
        head = 8
        if size == 1:
            if a + 16 > b:
                return
            size, head = struct.unpack_from(">Q", data, a + 8)[0], 16
        elif size == 0:
            size = b - a
        if size < head or a + size > b:
            return
        yield kind, a + head, a + size
        a += size


def child(data, a, b, *path):
    for want in path:
        for kind, x, y in boxes(data, a, b):
            if kind == want:
                a, b = x, y
                break
        else:
            return None
    return a, b


def top_boxes(f, size):
    ""
    moov, moofs, pos, total = None, [], 0, 0
    while pos + 8 <= size:
        f.seek(pos)
        head = f.read(16)
        if len(head) < 8:
            break
        n, kind = struct.unpack_from(">I4s", head)
        skip = 8
        if n == 1:
            if len(head) < 16:
                break
            n, skip = struct.unpack_from(">Q", head, 8)[0], 16
        elif n == 0:
            n = size - pos
        if n < skip:
            break
        if kind in (b"moov", b"moof"):
            total += n
            if total > MAX_HEAD or pos + n > size:
                break
            f.seek(pos + skip)
            body = f.read(n - skip)
            if kind == b"moov":
                moov = body
            else:
                moofs.append(body)
        pos += n
    return moov, moofs


def times(data, a, kind):
    ""
    ver = data[a]
    if ver == 1:
        return struct.unpack_from(">IQ", data, a + 20)
    return struct.unpack_from(">II", data, a + 12)


def mp4_track(d, a, b, moofs, trex):
    t = {"kind": None, "n": 0, "ticks": 0, "scale": 0, "deltas": Counter(), "w": 0, "h": 0, "id": 0, "edit": None, "mdur": 0,
         "gaps": [], "shift": [], "from": 0, "wait": 0}
    tk = child(d, a, b, b"tkhd")
    if tk:
        x, y = tk
        ver = d[x]
        t["id"] = struct.unpack_from(">I", d, x + (20 if ver == 1 else 12))[0]
        w, h = struct.unpack_from(">II", d, y - 8)
        m = struct.unpack_from(">9i", d, y - 44)
        w, h = w >> 16, h >> 16
        if m[0] == 0 and m[4] == 0 and m[1] and m[3]:
            w, h = h, w
        t["w"], t["h"] = w, h
    md = child(d, a, b, b"mdia")
    if not md:
        return t
    hd = child(d, md[0], md[1], b"mdhd")
    if hd:
        t["scale"], t["mdur"] = times(d, hd[0], "mdhd")
    hl = child(d, md[0], md[1], b"hdlr")
    if hl:
        t["kind"] = d[hl[0] + 8:hl[0] + 12]
    el = child(d, a, b, b"edts", b"elst")
    if el:
        x = el[0]
        ver, count = d[x], struct.unpack_from(">I", d, x + 4)[0]
        step, fmt = (20, ">Qq") if ver == 1 else (12, ">Ii")
        rows = [struct.unpack_from(fmt, d, x + 8 + i * step) for i in range(min(count, (el[1] - x - 8) // step))]
        t["edit"] = sum(r[0] for r in rows)
        t["wait"] = sum(r[0] for r in rows[:1] if r[1] == -1)
        t["from"] = next((r[1] for r in rows if r[1] >= 0), 0)
    st = child(d, md[0], md[1], b"minf", b"stbl")
    if not st:
        return t
    sd = child(d, st[0], st[1], b"stsd")
    if sd and t["kind"] == b"vide" and not (t["w"] and t["h"]) and sd[1] - sd[0] >= 44:
        t["w"], t["h"] = struct.unpack_from(">HH", d, sd[0] + 8 + 32)
    tts = child(d, st[0], st[1], b"stts")
    if tts:
        x = tts[0]
        count = struct.unpack_from(">I", d, x + 4)[0]
        for i in range(min(count, (tts[1] - x - 8) // 8)):
            n, delta = struct.unpack_from(">II", d, x + 8 + i * 8)
            t["deltas"][delta] += n
            t["n"] += n
            t["ticks"] += n * delta
            if t["n"] <= MAX_AT:
                t["gaps"] += [delta] * n
    cts = child(d, st[0], st[1], b"ctts")
    if cts and t["n"] <= MAX_AT:
        x = cts[0]
        for i in range(min(struct.unpack_from(">I", d, x + 4)[0], (cts[1] - x - 8) // 8)):
            n, off = struct.unpack_from(">Ii", d, x + 8 + i * 8)
            t["shift"] += [off] * min(n, MAX_AT)
    sz = child(d, st[0], st[1], b"stsz") or child(d, st[0], st[1], b"stz2")
    if sz:
        n = struct.unpack_from(">I", d, sz[0] + 8)[0]
        if n:
            t["n"] = n

    for m in moofs:
        for kind, x, y in boxes(m):
            if kind != b"traf":
                continue
            fh = child(m, x, y, b"tfhd")
            if not fh:
                continue
            flags, tid = struct.unpack_from(">II", m, fh[0])
            flags &= 0xFFFFFF
            if tid != t["id"]:
                continue
            p = fh[0] + 8 + (8 if flags & 1 else 0) + (4 if flags & 2 else 0)
            dflt = struct.unpack_from(">I", m, p)[0] if flags & 8 else trex.get(tid, 0)
            for k2, u, v in boxes(m, x, y):
                if k2 != b"trun":
                    continue
                fl, n = struct.unpack_from(">II", m, u)
                fl &= 0xFFFFFF
                q = u + 8 + (4 if fl & 1 else 0) + (4 if fl & 4 else 0)
                row = 4 * sum(bool(fl & bit) for bit in (0x100, 0x200, 0x400, 0x800))
                n = min(n, (v - q) // row) if row else min(n, 10_000_000)
                late = 4 * sum(bool(fl & bit) for bit in (0x100, 0x200, 0x400))
                for i in range(n):
                    delta = struct.unpack_from(">I", m, q + i * row)[0] if fl & 0x100 else dflt
                    t["deltas"][delta] += 1
                    t["ticks"] += delta
                    if len(t["gaps"]) <= MAX_AT:
                        t["gaps"].append(delta)
                        t["shift"].append(struct.unpack_from(">i", m, q + i * row + late)[0] if fl & 0x800 else 0)
                t["n"] += n
    return t


def mp4(f, size):
    moov, moofs = top_boxes(f, size)
    if moov is None:
        raise ValueError("no_moov")
    d = moov
    mv = child(d, 0, len(d), b"mvhd")
    mscale, mdur = times(d, mv[0], "mvhd") if mv else (0, 0)
    trex = {}
    ex = child(d, 0, len(d), b"mvex")
    if ex:
        for kind, x, y in boxes(d, ex[0], ex[1]):
            if kind == b"trex":
                tid, _, delta = struct.unpack_from(">III", d, x + 4)
                trex[tid] = delta
    tracks = [mp4_track(d, x, y, moofs, trex) for kind, x, y in boxes(d) if kind == b"trak"]
    v = next((t for t in tracks if t["kind"] == b"vide" and t["n"] and t["scale"]), None)
    if not v:
        raise ValueError("no_video")
    ticks = v["ticks"] or v["mdur"]
    if not ticks:
        raise ValueError("no_duration")
    delta, most = v["deltas"].most_common(1)[0] if v["deltas"] else (0, 0)
    fps = v["scale"] / delta if delta and most >= .8 * v["n"] else v["n"] * v["scale"] / ticks

    dur = mdur / mscale if mscale and mdur and mdur < 0xFFFFFFFF else (
        v["edit"] / mscale if v["edit"] and mscale else ticks / v["scale"])
    out = {"fps": snap(fps), "frames": v["n"], "dur": round(dur, 5), "w": v["w"], "h": v["h"],
           "audio": any(t["kind"] == b"soun" for t in tracks)}
    if v["n"] <= MAX_AT and len(v["gaps"]) == v["n"] and uneven(v["gaps"], 1.01):
        at, now, shift = [], 0, v["shift"] + [0] * (v["n"] - len(v["shift"]))
        for gap, off in zip(v["gaps"], shift):
            at.append(now + off - v["from"])
            now += gap
        lead = v["wait"] / mscale if mscale else 0
        out["at"] = sorted({round(x / v["scale"] + lead, 5) for x in at if x >= 0})
    return out


# ---------------------------------------------------------------- webm / mkv
def vint(f, keep_marker):
    ""
    first = f.read(1)
    if not first:
        return None, 0
    b0 = first[0]
    if not b0:
        raise ValueError("bad_ebml")
    n = 9 - b0.bit_length()
    rest = f.read(n - 1)
    if len(rest) != n - 1:
        return None, 0
    v = b0 if keep_marker else b0 & ((1 << (8 - n)) - 1)
    for c in rest:
        v = (v << 8) | c
    if not keep_marker and v == (1 << (7 * n)) - 1:
        return None, n
    return v, n


def uint(b):
    return int.from_bytes(b, "big")


def flt(b):
    return struct.unpack(">d" if len(b) == 8 else ">f", b)[0] if len(b) in (4, 8) else 0.0



INTO = {0x18538067, 0x1549A966, 0x1654AE6B, 0xAE, 0xE0, 0x1F43B675, 0xA0}


def webm(f, size):
    scale, dur, tracks, cur, cluster, stamps = 1_000_000, 0.0, [], None, 0, {}
    pos = 0
    while pos < size:
        f.seek(pos)
        eid, a = vint(f, True)
        if eid is None:
            break
        n, b = vint(f, False)
        if not b:
            break
        body = pos + a + b
        if eid in INTO:
            if eid == 0xAE:
                cur = {"num": 0, "type": 0, "dd": 0, "w": 0, "h": 0, "dw": 0, "dh": 0}
                tracks.append(cur)
            pos = body
            continue
        if n is None:
            break
        if eid in (0xA3, 0xA1):
            f.seek(body)
            tn, c = vint(f, False)
            rel = f.read(2)
            if tn is not None and len(rel) == 2:
                stamps.setdefault(tn, []).append(cluster + struct.unpack(">h", rel)[0])
        elif eid in (0x2AD7B1, 0x4489, 0xE7, 0xD7, 0x83, 0x23E383, 0xB0, 0xBA, 0x54B0, 0x54BA) and n <= 8:
            f.seek(body)
            raw = f.read(n)
            if eid == 0x2AD7B1:
                scale = uint(raw)
            elif eid == 0x4489:
                dur = flt(raw)
            elif eid == 0xE7:
                cluster = uint(raw)
            elif cur is not None:
                key = {0xD7: "num", 0x83: "type", 0x23E383: "dd", 0xB0: "w", 0xBA: "h", 0x54B0: "dw", 0x54BA: "dh"}[eid]
                cur[key] = uint(raw)
        pos = body + n
    v = next((t for t in tracks if t["type"] == 1), None)
    if not v:
        raise ValueError("no_video")
    at = sorted(stamps.get(v["num"], []))
    if not at:
        raise ValueError("no_frames")
    span = (at[-1] - at[0]) * scale / 1e9
    if v["dd"]:
        fps = snap(1e9 / v["dd"])
    elif len(at) > 1 and span > 0:
        fps = snap((len(at) - 1) / span, 1.5e-3 if span < 4 else 6e-4)
    else:
        raise ValueError("no_rate")
    total = dur * scale / 1e9 or span + 1 / fps
    out = {"fps": fps, "frames": len(at), "dur": round(total, 5), "w": v["w"], "h": v["h"],
           "audio": any(t["type"] == 2 for t in tracks)}
    if len(at) <= MAX_AT and uneven([b - a for a, b in zip(at, at[1:])] + [0], 2.01e6 / scale):
        out["at"] = [round(x * scale / 1e9, 5) for x in at]
    return out


# ----------------------------------------------------------------
def probe(path):
    st = path.stat()
    key = (str(path), st.st_size, st.st_mtime_ns)
    if key in CACHE:
        return CACHE[key]
    try:
        with path.open("rb") as f:
            magic = f.read(12)
            out = webm(f, st.st_size) if magic[:4] == b"\x1a\x45\xdf\xa3" else mp4(f, st.st_size)
        if not (0 < out["fps"] <= 1000):
            raise ValueError("bad_rate")
    except (struct.error, IndexError, ZeroDivisionError, OverflowError):
        raise ValueError("bad_file")
    if len(CACHE) > 2000:
        CACHE.clear()
    CACHE[key] = out
    return out


def register(app):
    @app.get("api/clip")
    def clip(req):
        path = app.file(req.query.get("src", ""))
        try:
            return probe(path)
        except ValueError as e:
            return 422, {"ok": False, "error": str(e)}

    app.can["clip"] = True
