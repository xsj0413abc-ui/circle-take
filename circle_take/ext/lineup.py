""
import array
import base64
import collections
import contextlib
import ctypes
import hashlib
import json
import math
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
EYE, SRC, MAKE = HERE / "bin/lineup-mac", HERE / "mac/lineup.m", HERE / "mac/build.sh"
BRAIN = "8"
FEAT = "1"
MOVIE, PICTURE = {".mp4", ".mov", ".m4v"}, {".jpg", ".jpeg", ".png", ".webp", ".heic", ".tif", ".tiff"}




def eye_id():
    return hashlib.sha256(SRC.read_bytes()).hexdigest()[:12] if SRC.exists() else "none"


def tool(name):
    for p in (shutil.which(name), "/opt/homebrew/bin/" + name, "/usr/local/bin/" + name):
        if p and os.path.exists(p):
            return p


def level():
    ""
    force = os.environ.get("CIRCLE_TAKE_LINEUP", "")
    if force == "off":
        return False
    if sys.platform == "darwin" and force != "ffmpeg":
        import platform
        ver = [int(x) for x in (platform.mac_ver()[0] or "0").split(".")[:1]]
        if ver and ver[0] >= 12 and eye():
            return "face" if ver[0] >= 14 and force != "frame" else "frame"
    return "frame" if tool("ffmpeg") and tool("ffprobe") else False


def eye():
    ""
    if sys.platform != "darwin" or os.environ.get("CIRCLE_TAKE_LINEUP") == "ffmpeg":
        return None
    if not EYE.is_file() or EYE.is_symlink():
        return None
    try:
        result = subprocess.run([str(EYE), "--level"], capture_output=True, text=True, timeout=4)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return str(EYE) if result.returncode == 0 and result.stdout.split()[-1:] == [eye_id()] else None





GAMMA = [(v / 255 / 12.92 if v <= 10 else ((v / 255 + .055) / 1.055) ** 2.4) for v in range(256)]


def lab(r, g, b):
    r, g, b = GAMMA[r], GAMMA[g], GAMMA[b]
    x, y, z = ((.4124 * r + .3576 * g + .1805 * b) / .9505, .2126 * r + .7152 * g + .0722 * b, (.0193 * r + .1192 * g + .9505 * b) / 1.089)
    x, y, z = (t ** (1 / 3) if t > .008856 else 7.787 * t + 16 / 116 for t in (x, y, z))
    return 116 * y - 16, 500 * (x - y), 200 * (y - z)


def pct(v, p):
    v = sorted(v)
    return v[min(len(v) - 1, int(p * len(v)))] if v else 0


def eye_color(e):
    ""
    b = base64.b64decode(e)
    P = [lab(*b[i * 3:i * 3 + 3])[1:] for i in range(196) if math.hypot(i % 14 - 6.5, i // 14 - 6.5) < 6.6]
    P = sorted(P, key=lambda p: -math.hypot(*p))[:len(P) * 3 // 10]
    return tuple(sum(p[i] for p in P) / len(P) for i in (0, 1))


def coat(f):
    ""
    th = base64.b64decode(f["th"])
    P = [((i % 32 + .5) / 32, (i // 32 + .5) / 32) + lab(*th[i * 4:i * 4 + 3]) + (th[i * 4 + 3],) for i in range(1024) if th[i * 4 + 3] > 140]
    k, zone, tone = f["kp"], {}, {}
    eyes = [p for p in k[:2] if p[2] > .3]
    ex, ey = (sum(p[i] for p in eyes) / len(eyes) for i in (0, 1)) if eyes else (.5, .45)
    nx, ny = k[2][:2] if k[2][2] > .3 else (ex, ey + .13)
    cx, cy = (ex + nx) / 2, (ey + ny) / 2
    if len(P) < 30:
        P = P or [(.5, .5, 50, 0, 0, 255)]
    away = [math.hypot(p[0] - cx, p[1] - cy) for p in P]
    top = max(pct([p[2] for p in P], .93), 4)

    def spot(x, y, r):
        s = [p for p in P if math.hypot(p[0] - x, p[1] - y) < r]
        return tuple(sum(p[i] for p in s) / len(s) / (top if i == 2 else 1) for i in (2, 3, 4)) if len(s) >= 4 else None

    ears = [e for e in (spot(p[0], p[1], .05) for p in k[5:7] if p[2] > .3) if e]
    far = sorted((p for p, d in zip(P, away) if d > .29), key=lambda p: -p[2])
    far = far[:max(6, len(far) * 6 // 10)] if len(far) >= 12 else []
    zone = {"muz": spot(nx, ny, .075), "mid": spot(cx, cy, .075), "brow": spot(ex + (ex - nx) * .35, ey - .10, .07),
            "ear": tuple(sum(e[i] for e in ears) / len(ears) for i in range(3)) if ears else None,
            "neck": tuple(sum(p[i] for p in far) / len(far) / (top if i == 2 else 1) for i in (2, 3, 4)) if far else None}
    face = [p for p, d in zip(P, away) if d < .14]
    face = face if len(face) >= 8 else P
    rest = [p for p, d in zip(P, away) if d > .27]
    rest = rest if len(rest) >= 20 else P
    mean = lambda s, i: sum(p[i] for p in s) / len(s)
    dark, light = pct([p[2] for p in face], .4) / top, pct([p[2] for p in rest], .7) / top
    fa, fb = mean(face, 3), mean(face, 4)
    v = [light - dark, dark, light * .5, min(f["tx"][0], 12) * .06, math.hypot(fa, fb) * .04, (fb - mean(rest, 4)) * .025]
    S = [(p, d) for p, d in zip(P, away) if p[5] > 200]
    if len(S) >= 40:
        hi, lo = pct([p[2] for p, _ in S], .93), pct([p[2] for p, _ in S], .03) * .6
        H, N = [p for p, d in S if d < .2], [p for p, _ in S if p[1] > cy + .24]
        if len(H) > 8:
            for q in (15, 30, 50):
                tone["t%d" % q] = (pct([p[2] for p in H], q / 100) - lo) / max(hi - lo, 4)
            tone["ha"], tone["hb"] = pct([p[3] for p in H], .5), pct([p[4] for p in H], .5)
        if len(N) > 12:
            tone["na"], tone["nb"] = pct([p[3] for p in N], .5), pct([p[4] for p in N], .5)
            tone["nl"] = (pct([p[2] for p in N], .5) - lo) / max(hi - lo, 4)
            hue, tint = [0] * 12, [0] * 12
            for p in N:
                h, c = int(math.atan2(p[4], p[3]) / math.pi * 6 + 12) % 12, math.hypot(p[3], p[4])
                hue[h] += (c > (45 if h in (1, 2) else 25)) / len(N)
                tint[h] += (c > 14) / len(N)
            tone["wear"], tone["tint"] = [round(x, 2) for x in hue], [round(x, 2) for x in tint]
        tone["tx"] = math.log(1 + min(f["tx"][0], 14))
    iris = [] if f["kind"] == "person" or f["front"] < .45 or f["q"] < .35 else [e for e in (eye_color(e) for e in f.get("eye", []) if e) if math.hypot(*e) > 18 and math.hypot(e[0] - fa, e[1] - fb) > 17]
    if iris:
        tone["iris"] = [sum(e[i] for e in iris) / len(iris) for i in (0, 1)]
    rd = lambda t: round(t, 3) if isinstance(t, (int, float)) else t and [round(x, 3) for x in t]
    return {"Z": {a: rd(b) for a, b in zone.items()}, "v": rd(v), "tone": {a: rd(b) for a, b in tone.items()}}




class Alike:
    ""

    def __init__(self):
        self.S, self.F = [], []
        try:
            self.blas = ctypes.CDLL("/System/Library/Frameworks/Accelerate.framework/Accelerate")
        except OSError:
            self.blas = None

    def dots(self, new, old):
        a, b, m = len(new), len(old), len(new[0])
        if not self.blas:
            return [[sum(x * y for x, y in zip(p, q)) for q in old] for p in new]
        X, Y = array.array("f"), array.array("f")
        for p in new:
            X.extend(p)
        for p in old:
            Y.extend(p)
        Z = (ctypes.c_float * (a * b))()
        ptr = lambda t: (ctypes.c_float * len(t)).from_buffer(t)
        self.blas.cblas_sgemm(101, 111, 112, a, b, m, ctypes.c_float(1), ptr(X), m, ptr(Y), m, ctypes.c_float(0), Z, b)
        return [Z[i * b:(i + 1) * b] for i in range(a)]

    def add(self, faces):
        if not faces:
            return
        at = len(self.F)
        self.F += faces
        G = self.dots([f["fp"] for f in faces], [f["fp"] for f in self.F])
        for i, f in enumerate(faces):
            row = [G[i][j] - self.coat(f, g) for j, g in enumerate(self.F)]
            self.S.append(row)
            for j in range(at):
                self.S[j].append(row[j])

    @staticmethod
    def coat(a, b):
        s = m = 0
        for k, w in (("muz", 1), ("mid", 1), ("brow", 1), ("ear", .6), ("neck", .6)):
            p, q = a["Z"][k], b["Z"][k]
            if p and q:
                s += w * ((p[0] - q[0]) ** 2 + ((p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) * .0005)
                m += w
        return (math.sqrt(s / m) if m else .5) + .5 * math.dist(a["v"], b["v"])




JOIN, FUSE, CLASH, NEAR = .42, .26, .35, 6
SAME = .58


def best_of(v, k):
    v = sorted(v, reverse=True)[:k]
    return sum(v) / len(v) if v else -9


def group(faces, S, apart, seeds):
    ""
    known = {i: r for r, ids in seeds.items() for i in ids}
    T = collections.OrderedDict()
    for i, f in enumerate(faces):
        T.setdefault(("k", i) if i in known else ("t", f["pl"], f["trk"]), []).append(i)
    N = list(T.values())
    m = len(N)
    if not m:
        return []
    pl, per, rid = [faces[a[0]]["pl"] for a in N], [faces[a[0]]["person"] for a in N], [known.get(a[0]) for a in N]
    q = [max(faces[i]["q"] for i in a) for a in N]
    w = [.35 + min(x, .65) for x in q]
    A = [[sum(S[i][j] for i in a for j in b) / len(a) / len(b) for b in N] for a in N]
    B = [[per[x] != per[y] or bool(rid[x] and rid[y] and rid[x] != rid[y]) or
          (pl[x] == pl[y] and (pl[x][0], faces[N[x][0]]["trk"], faces[N[y][0]]["trk"]) in apart) for y in range(m)] for x in range(m)]

    G = {}
    for x in range(m):
        if not rid[x]:
            G[x] = [x]
    for r in seeds:
        g = [x for x in range(m) if rid[x] == r]
        if g:
            G[g[0]] = g
    D = {x: {y: (sum(A[a][b] * w[a] * w[b] for a in G[x] for b in G[y]) / sum(w[a] * w[b] for a in G[x] for b in G[y]),
                 any(B[a][b] for a in G[x] for b in G[y])) for y in G if y != x} for x in G}
    W = {x: sum(w[a] for a in g) for x, g in G.items()}
    near = lambda x: max(((s, y) for y, (s, no) in D[x].items() if not no), default=(-9, None))
    top = {x: near(x) for x in G}
    while len(G) > 1:
        x = max(top, key=lambda t: top[t][0])
        s, y = top[x]
        if s <= JOIN:
            break
        G[x] += G.pop(y)
        wx, wy = W[x], W.pop(y)
        W[x] = wx + wy
        dy = D.pop(y)
        top.pop(y)
        for c in G:
            D[c].pop(y, None)
            if c != x:
                (sx, nx), (sy, ny) = D[x][c], dy[c]
                D[x][c] = D[c][x] = ((sx * wx + sy * wy) / (wx + wy), nx or ny)
        D[x].pop(y, None)
        top[x] = near(x)
        for c in G:
            if c != x and (top[c][1] in (x, y) or (D[c][x][0] > top[c][0] and not D[c][x][1])):
                top[c] = near(c)
    G = list(G.values())
    who_is = lambda g: next((rid[a] for a in g if rid[a]), None)

    def pull(a, g):
        v = sorted(((A[a][b] - .06 * (1 - w[b]), A[a][b]) for b in g if b != a and pl[b] != pl[a]), reverse=True)[:NEAR]
        if v:
            return sum(x[1] for x in v) / len(v)
        return max([A[a][b] - .08 for b in g if b != a], default=-9)

    def fuse():
        while True:
            hit, pair = FUSE, None
            for x in range(len(G)):
                for y in range(x):
                    gx, gy = G[x], G[y]
                    if per[gx[0]] != per[gy[0]] or (who_is(gx) and who_is(gy) and who_is(gx) != who_is(gy)):
                        continue
                    if sum(B[a][b] for a in gx for b in gy) > .12 * min(len(gx), len(gy)):
                        continue
                    s = (best_of([pull(a, gy) for a in gx], max(2, len(gx) // 2)) + best_of([pull(b, gx) for b in gy], max(2, len(gy) // 2))) / 2
                    if s > hit:
                        hit, pair = s, (x, y)
            if not pair:
                return
            G[pair[1]] += G[pair[0]]
            del G[pair[0]]

    def vote():
        moved, room, at = 0, collections.defaultdict(list), {a: x for x, g in enumerate(G) for a in g}
        for a in range(m):
            if not rid[a]:
                room[pl[a], per[a]].append(a)
        for (p, folk), t in room.items():
            t = sorted(t, key=lambda a: -q[a])
            cand = {}
            for a in t:
                o = []
                for y, g in enumerate(G):
                    if g and per[g[0]] == folk:
                        o.append((pull(a, [b for b in g if pl[b] != p]) if any(pl[b] != p for b in g) else (FUSE if at[a] == y else -9), y))
                o = sorted(o, reverse=True)
                cand[a] = o[:4] + [c for c in o[4:] if c[1] == at[a]]
            win = [-1e9, {}]

            def go(z, s, pick):
                if z == len(t):
                    if s > win[0]:
                        win[:] = [s, dict(pick)]
                    return
                a = t[z]
                for v, y in cand[a]:
                    clash = sum(CLASH for b, yb in pick.items() if yb == y and B[a][b])
                    pick[a] = y
                    go(z + 1, s + (v + (.015 if y == at[a] else 0) - clash) * (.4 + w[a]), pick)
                    del pick[a]
            if len(t) <= 5:
                go(0, 0, {})
            else:
                for a in t:
                    win[1][a] = max((v + (.015 if y == at[a] else 0) - sum(CLASH for b, yb in win[1].items() if yb == y and B[a][b]), y) for v, y in cand[a])[1]
            for a, y in win[1].items():
                if y != at[a]:
                    G[at[a]].remove(a)
                    G[y].append(a)
                    at[a] = y
                    moved += 1
        G[:] = [g for g in G if g]
        return moved

    for _ in range(5):
        fuse()
        if not vote():
            break

    size = lambda g: sum(len(N[a]) for a in g if not rid[a])
    total = sum(size(g) for g in G)
    main = [g for g in G if who_is(g) or size(g) >= max(3, .05 * total)]
    for g in [g for g in G if g not in main]:
        home = [x for x in main if per[x[0]] == per[g[0]]]
        for a in list(g) if home else []:
            v, y = max((pull(a, x) - CLASH * any(B[a][b] for b in x if pl[b] == pl[a]), z) for z, x in enumerate(home))
            if v > .05:
                g.remove(a)
                home[y].append(a)
    G[:] = [g for g in G if g]
    fuse()

    for g in sorted((g for g in G if not who_is(g)), key=len):
        row = sorted(((min(best_of([pull(a, x) for a in g], max(2, len(g) // 2)), .02 + best_of([pull(b, g) for b in x], max(2, len(x) // 2))), z) for z, x in enumerate(G) if x is not g and per[x[0]] == per[g[0]]), reverse=True)

        look = sorted(((best_of([A[a][b] for a in g for b in x if rid[b]], 1), z) for z, x in enumerate(G) if x is not g and who_is(x) and per[x[0]] == per[g[0]]), reverse=True)
        rest = max([v for v, _ in look[1:]] + [best_of([A[a][b] for a in g for b in x], 1) for x in G if x is not g and not who_is(x) and per[x[0]] == per[g[0]]], default=-9)
        x = None
        if row and row[0][0] > .12 and (len(row) < 2 or row[0][0] - row[1][0] > .15):
            x = G[row[0][1]]
        elif look and look[0][0] > .3 and look[0][0] - rest > .25:
            x = G[look[0][1]]
        if x:
            if who_is(x) and sum(B[a][b] for a in g for b in x) <= .12 * min(len(g), len(x)):
                x += g
                G.remove(g)
    out = []
    for g in G:
        others = [x for x in G if x is not g and per[x[0]] == per[g[0]]]
        sure = {}
        for a in g:
            if rid[a]:
                continue
            mine, rival = pull(a, g) if len(g) > 1 else FUSE, max([pull(a, x) for x in others], default=FUSE - .2)
            for i in N[a]:
                sure[i] = round(min(.98, max(.3, .55 + 1.5 * (mine - max(rival, FUSE - .3)))) * min(1, .8 + faces[i]["q"]), 2)
        out.append((who_is(g), sure, max((pull(a, x) for a in g for x in others), default=-9)))
    return out




FLOOR = {"t15": .05, "t30": .06, "t50": .08, "ha": 2, "hb": 3, "na": 2.5, "nb": 3.5, "nl": .12, "tx": .2}
PART = {"t15": ("t", 1), "t30": ("t", 1), "t50": ("t", .5), "ha": ("h", 1), "hb": ("h", 1), "na": ("n", 1), "nb": ("n", 1), "nl": ("n", .5), "tx": ("x", 1)}
HEAVY = {"t": 1, "h": .7, "n": .5, "x": .45}


def middle(v, w):
    half, c = sum(w) / 2, 0
    for x, y in sorted(zip(v, w)):
        c += y
        if c >= half:
            return x


def oddness(row, base):
    ""
    places = collections.Counter(f["pl"] for f in row)
    out, raw, rely = {}, {}, {}

    def like(f, g):
        b, c = f["bg"], g["bg"]
        return math.exp(-((f["front"] - g["front"]) / .25) ** 2 / 2 - ((b[0] - c[0]) / 20) ** 2 / 2 - ((b[1] - c[1]) ** 2 + (b[2] - c[2]) ** 2) / 162)
    for i, f in enumerate(row):
        ref = [(g, (like(f, g) + .02) / places[g["pl"]] * (.3 + min(.7, g["q"]))) for g in row if g["pl"] != f["pl"]]
        heft = sum(w for _, w in ref)
        ref += [(g, heft / len(base) * max(.1, like(f, g))) for g in base]
        sums = collections.defaultdict(lambda: [0, 0])
        for k, v in f["tone"].items():
            if k not in PART:
                continue
            o = [(g, w) for g, w in ref if k in g["tone"]]
            if len({g["pl"] for g, _ in o}) < 3:
                continue
            vals, ws = [g["tone"][k] for g, _ in o], [w for _, w in o]
            m = middle(vals, ws)
            z = min(6, abs(v - m) / math.hypot(middle([abs(x - m) for x in vals], ws) * 1.48, FLOOR[k]))
            p, x = PART[k]
            sums[p][0] += x * z * z
            sums[p][1] += x
        raw[i] = math.sqrt(sum(HEAVY[p] ** 2 * a / b_ for p, (a, b_) in sums.items()))
        rely[i] = min(1, max(0, (f["q"] - .05) / .25)) * (1 - .5 * f["near"]) * min(1, f["px"] / 110)
    for i, f in enumerate(row):
        mates = [j for j, g in enumerate(row) if j != i and g["pl"] == f["pl"] and rely[j] > .4]
        out[i] = (raw[i] if not mates else raw[i] * .65 + .35 * sum(raw[j] for j in mates) / len(mates)) * rely[i]
    m = pct(list(out.values()), .5)
    wide = pct([abs(x - m) for x in out.values()], .5) * 1.48 + .25
    few = min(1, max(0, (len(places) - 3) / 5))
    soft = {i: few * (1 - math.exp(-(max(0, x - m) / wide / 2.65) ** 2)) for i, x in out.items()}
    hard = {i: 1 - math.exp(-(plain_sight(f, row, base) * min(1, rely[i] * 1.5) / 2.6) ** 2) for i, f in enumerate(row)}
    return {i: round(max(soft[i], hard[i]), 2) for i in out}


def plain_sight(f, row, base):
    ""
    by = collections.defaultdict(list)
    for g in row:
        if g["pl"] != f["pl"]:
            by[g["pl"]].append(g["tone"])
    if len(by) < 2 and not base:
        return 0
    z, mine = 0, f["tone"].get("iris")
    if mine:
        d = [min(math.dist(mine, t["iris"]) for t in ts if "iris" in t) for ts in by.values() if any("iris" in t for t in ts)]
        b = [math.dist(mine, g["tone"]["iris"]) for g in base if "iris" in g["tone"]]
        if b or len(d) > 1:
            z = min(6, (min(b) if b else pct(d, .25)) / 7 - 1)
    mine = f["tone"].get("wear")
    if mine:
        wide = lambda w: [w[h - 1] + w[h] + w[(h + 1) % 12] for h in range(12)]
        o = [[max(x) for x in zip(*(wide(t["tint"]) for t in ts if "tint" in t))] for ts in by.values() if any("tint" in t for t in ts)]
        b = [wide(g["tone"]["tint"]) for g in base if "tint" in g["tone"]]
        if b or len(o) > 1:
            seen = [max([pct([x[h] for x in o], .75)] + [x[h] for x in b]) for h in range(12)]
            z = max(z, min(6, sum(max(0, x - 1.5 * y) for x, y in zip(mine, seen)) * 16))
    return max(0, z)


def jump(a, b):
    ""
    P, Q = ([bg[i:i + 4] for i in range(0, len(bg), 4) if bg[i + 3] > .3] for bg in (a, b))
    if len(P) < 3 or len(Q) < 3:
        P, Q = ([bg[i:i + 4] for i in range(0, len(bg), 4) if bg[i + 3] > .02] or [[0, 0, 0, 1]] for bg in (a, b))
    mean = lambda c: [sum(x[i] * x[3] for x in c) / sum(x[3] for x in c) for i in range(3)]
    far = lambda p, q: math.sqrt((p[0] - q[0]) ** 2 * .7 + 1.6 * ((p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2))
    hue = far(mean(P), mean(Q))
    near = lambda c, d: sum(min(far(x, y) for y in d) * x[3] for x in c) / sum(x[3] for x in c)
    return round(min(1, max(0, (.55 * hue + .45 * (near(P, Q) + near(Q, P)) / 2 - 2) / 34)), 2)




def dump(p, d):
    p.parent.mkdir(parents=True, exist_ok=True)
    t = p.with_name(".%s.%d.%d" % (p.name, os.getpid(), threading.get_ident()))
    t.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    t.replace(p)


def load(p, other=None):
    try:
        return json.loads(Path(p).read_text("utf-8"))
    except (OSError, ValueError):
        return other


@contextlib.contextmanager
def alone(p):
    ""
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "a") as f:
        with contextlib.suppress(ImportError):
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX)
        yield


KEEP = ("Z", "v", "tone", "front", "bg", "q", "near", "px", "kind", "person")


class Book:
    def __init__(self, store):
        self.path, self.dir = store / "cast.json", store / "cast"
        self.lock = store / "lineup/.cast-lock"
        self.read()

    def read(self):
        self.d = load(self.path) or {}
        self.d.setdefault("characters", [])
        self.d.setdefault("edits", {})
        return self

    def save(self):
        self.d["version"] = self.d.get("version", 0) + 1
        dump(self.path, self.d)

    def get(self, rid):
        return next((r for r in self.d["characters"] if r["id"] == rid), None)

    def named(self, name, person):
        return next((r for r in self.d["characters"] if name and r["name"] == name and r["person"] == person), None)

    def new(self, name, person):
        rid = "r%d" % (max([int(r["id"][1:]) for r in self.d["characters"]] or [0]) + 1)
        self.d["characters"].append({"id": rid, "name": name, "person": person, "samples": []})
        return self.d["characters"][-1]

    def learn(self, r, faces, why):
        ""
        have = {s["key"] for s in r["samples"]}
        pool = sorted((f for f in faces if f["key"] not in have), key=lambda f: -f["q"])
        room = 12 - len([s for s in r["samples"] if why == "group" or s["why"] != "group"])
        if why != "group":
            r["samples"] = [s for s in r["samples"] if s["why"] != "group"] + [s for s in r["samples"] if s["why"] == "group"][:max(0, 11 - sum(s["why"] != "group" for s in r["samples"]))]
            room = 14 - len(r["samples"])
        took = []
        while pool and room > 0:
            f = max(pool, key=lambda f: f["q"] + .5 * min([1] + [abs(f["front"] - t["front"]) + abs(f["bg"][0] - t["bg"][0]) / 60 + (.2 if f["pl"] != t["pl"] else 0) for t in took]))
            pool.remove(f)
            took.append(f)
            room -= 1
        r["samples"] += [dict({k: f[k] for k in KEEP}, key=f["key"], why=why, feat=FEAT, fp=base64.b64encode(array.array("f", f["fp"]).tobytes()).decode()) for f in took]

    def forget(self, r, keys):
        r["samples"] = [s for s in r["samples"] if s["key"] not in keys]

    def pin(self, sig, f, rid):
        x, y = f["box"][0] + f["box"][2] / 2, f["box"][1] + f["box"][3] / 2
        o = [p for p in self.d["edits"].get(sig, []) if not (abs(p["t"] - f["t"]) < .05 and math.hypot(p["x"] - x, p["y"] - y) < .04)]
        self.d["edits"][sig] = o + [{"t": f["t"], "x": round(x, 4), "y": round(y, 4), "who": rid}]

    def pinned(self, sig, f):
        ""
        x, y = f["box"][0] + f["box"][2] / 2, f["box"][1] + f["box"][3] / 2
        for p in self.d["edits"].get(sig, []):
            if abs(p["t"] - f["t"]) < .05 and math.hypot(p["x"] - x, p["y"] - y) < .04:
                return True, p["who"]
        return False, None


def sample(s, i, rid):
    return dict(s, fp=array.array("f", base64.b64decode(s["fp"])), pl="sample%s-%d" % (rid, i), trk=0)




SIGNED = {}


def sign(p):
    ""
    st = p.stat()
    k = (str(p), st.st_size, st.st_mtime_ns)
    if k not in SIGNED:
        SIGNED[k] = _sign(p, st.st_size)
    return SIGNED[k]


def _sign(p, n):
    h = hashlib.sha1()
    with open(p, "rb") as f:
        for at in (0, n // 2, max(0, n - 65536)):
            f.seek(at)
            h.update(f.read(65536))
    return "%x-%s" % (n, h.hexdigest()[:16])


def one_shot(name, dur):
    ""
    return dur <= 30 and bool(re.match("^\\s*(s|sc|shot|镜|镜头|第)?[\\s_\\-]*0*\\d+", name, re.I))


def look(jobs, tell, plain=False):
    ""
    exe, left = eye(), {j["i"]: j for j in jobs}
    if not exe:
        for j in jobs:
            by_ffmpeg(j, tell)
        return
    alone_ = False
    while left:
        p = subprocess.Popen([exe, "-j", "1" if alone_ else "3"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        text = "".join(json.dumps(dict(j, plain=plain), ensure_ascii=False) + "\n" for j in left.values()).encode()

        def feed(pipe=p.stdin, text=text):
            with contextlib.suppress(OSError), pipe:
                pipe.write(text)
        said, busy = queue.Queue(), []

        def hear(pipe=p.stdout, said=said):
            try:
                with pipe:
                    for line in pipe:
                        said.put(line)
            finally:
                said.put(None)
        threading.Thread(target=feed, daemon=True).start()
        threading.Thread(target=hear, daemon=True).start()
        stuck = False
        while True:
            try:
                line = said.get(timeout=60)
            except queue.Empty:
                stuck = True
                p.kill()
                break
            if line is None:
                break
            d = json.loads(line)
            if d.get("begin"):
                busy.append(d["i"])
                continue
            if d.get("end"):
                busy.remove(d["i"])
                left.pop(d["i"], None)
            tell(d)
        p.wait()
        if not left:
            return
        if len(busy) == 1 or (alone_ and busy) or not busy:
            i = busy[0] if busy else next(iter(left))
            left.pop(i, None)
            tell({"i": i, "end": True, "ok": False, "why": "Analysis stalled" if stuck else "Analysis failed"})
            alone_ = False
        else:
            alone_ = True


def by_ffmpeg(j, tell):
    ""
    out, bad = Path(j["out"]), lambda w: tell({"i": j["i"], "end": True, "ok": False, "why": w})
    out.mkdir(parents=True, exist_ok=True)
    try:
        r = subprocess.run([tool("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate:format=duration", "-of", "json", j["src"]], capture_output=True, text=True, timeout=30)
        d = json.loads(r.stdout)
        s = d["streams"][0]
        a, b = (s["avg_frame_rate"].split("/") + ["1"])[:2]
        still, dur, fps = j["kind"] == "still", float(d.get("format", {}).get("duration") or 0), float(a) / float(b or 1) if float(b or 0) else 0
        cuts = []
        if not still and j.get("split"):
            t = subprocess.run([tool("ffmpeg"), "-v", "info", "-threads", "4", "-i", j["src"], "-an", "-vf", "scale=160:-2,select='gt(scene,0.4)',showinfo", "-f", "null", "-"], capture_output=True, text=True, timeout=600).stderr
            cuts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", t)]
        edge = [0.] + [c for c in cuts if .3 < c < dur - .3] + [dur]
        step = 1 / fps if fps else .04

        def grab(t, name):
            subprocess.run([tool("ffmpeg"), "-v", "error", "-y"] + ([] if still else ["-ss", "%.3f" % max(0, t)]) + ["-i", j["src"], "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "3", str(out / name)], capture_output=True, timeout=60)
            return (out / name).exists()
        for n in range(len(edge) - 1 if not still else 1):
            a, b = (0, 0) if still else (edge[n], max(edge[n], edge[n + 1] - step))
            if not grab((a + b) / 2, "p_%d_m.jpg" % n):
                return bad("Could not decode the frame")
            part = {"i": j["i"], "seg": n, "a": round(a, 3), "b": round(b, 3), "faces": [], "apart": [], "mid": "p_%d_m.jpg" % n, "midt": round((a + b) / 2, 3)}
            if not still:
                for k, t in (("first", a), ("last", b - step)):
                    if grab(t, "%s_%d.jpg" % (k[0], n)):
                        part[k] = {"t": round(t, 3), "img": "%s_%d.jpg" % (k[0], n), "bg": ffmpeg_scene(out / ("%s_%d.jpg" % (k[0], n)))}
            tell(part)
        tell({"i": j["i"], "end": True, "ok": True, "dur": round(dur, 3), "fps": round(fps, 3), "w": s["width"], "h": s["height"], "segs": len(edge) - 1, "still": still})
    except (OSError, ValueError, KeyError, IndexError, subprocess.TimeoutExpired):
        bad("Could not open the file")


def ffmpeg_scene(p):
    r = subprocess.run([tool("ffmpeg"), "-v", "error", "-i", str(p), "-vf", "scale=6:4:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    return [x for i in range(0, 72, 3) for x in [round(v, 1) for v in lab(*r[i:i + 3])] + [1]] if len(r) == 72 else []




class Job:
    ""

    def __init__(self, dir_, base):
        self.dir, self.base = Path(dir_), Path(base)
        self.pool = self.dir.parent / "clips"
        self.store = self.dir.parent.parent
        self.order = load(self.dir / "job.json")
        self.book = Book(self.store)
        self.parts, self.info, self.faces = {}, {}, {}
        self.alike, self.row_of, self.seen = Alike(), {}, set()
        self.state = load(self.dir / "state.json") or {"cast": [], "who": {}, "sure": {}, "next": 1}
        self.refs = {}
        self.plain = self.order["level"] != "face"


    def take(self, d):
        i = d["i"]
        c = self.items()[i]
        if d.get("end"):
            self.info[i] = d
            if d.get("ok"):
                dump(self.pool / c["cache"] / "meta.json", {"parts": self.parts.get(i, []), "end": d})
            return
        self.parts.setdefault(i, []).append(d)
        self.absorb(i, d)

    def items(self):
        return self.order["clips"] + self.order["cast"]

    def absorb(self, i, d):
        ""
        c, n = self.items()[i], len(self.order["clips"])
        faces = [dict(f) for f in d.get("faces") or []]
        if self.plain and d.get("mid") and (c["split"] or not any(k.startswith("%s/" % c["sig"]) for k in self.faces)):
            faces = [{"n": 0, "t": d.get("midt", 0), "trk": 0, "kind": "frame", "img": d["mid"], "full": d["mid"], "box": [0, 0, 1, 1], "q": 1, "px": 640, "near": 0, "front": 1, "bg": [0, 0, 0, 0]}]
        for f in faces:
            f["key"] = "%s/%d_%d" % (c["sig"], d["seg"], f["n"]) + ("@%d" % i if any(o["sig"] == c["sig"] for o in self.items()[:i]) else "")
            f["ci"], f["seg"], f["person"] = i, d["seg"], f["kind"] == "person"
            f["pl"] = (i, d["seg"] if c["split"] else 0)
            if "fp" in f:
                f["fp"] = array.array("f", base64.b64decode(f["fp"]))
                if len(f["fp"]) < 64:
                    continue
                f.update(coat(f))
            for k in ("th", "eye"):
                f.pop(k, None)
            if i >= n:
                self.refs.setdefault(i - n, []).append(f)
            else:
                self.faces[f["key"]] = f

        w, h = d.get("wh", (16, 9))
        collage = c["kind"] == "still" and (w > 2.1 * h or h > 2 * w or len(faces) >= 5)
        if not collage:
            for a, b in d.get("apart", []):
                self.seen |= {(i, a, b), (i, b, a)}


    def seeds(self):
        ""
        out = collections.OrderedDict()
        for z, fs in self.refs.items():
            name = self.order["cast"][z]["name"]
            person = sum(f["person"] for f in fs) * 2 > len(fs)
            fs = [f for f in fs if f["person"] == person]
            r = self.book.named(name, person)
            s = out.setdefault(r["id"] if r else "reference:" + name, {"name": name, "person": person, "faces": [], "base": []})
            s["faces"] += fs
            s["base"] += fs
        for r in self.book.d["characters"]:
            ss = [sample(s, i, r["id"]) for i, s in enumerate(r["samples"]) if s.get("feat") == FEAT]
            if ss:
                s = out.setdefault(r["id"], {"name": r["name"], "person": r["person"], "faces": [], "base": []})
                s["faces"] += ss
                if r.get("ref"):
                    s["base"] += [f for f in ss if f["key"] == r["ref"]["key"]]
        return out

    def decide(self):
        F = [f for f in self.faces.values()]
        if self.plain:
            if F and not self.state["cast"]:
                self.state["cast"] = [{"id": "c1", "rid": None, "name": "frame", "person": False}]
            self.state["who"], self.state["sure"] = {f["key"]: "c1" for f in F}, {f["key"]: 1 for f in F}
            return
        F, pins = [f for f in F if "fp" in f], {}
        for f in F:
            hit, rid = self.book.pinned(self.items()[f["ci"]]["sig"], f)
            if hit:
                pins[f["key"]] = rid
        seeds, use = self.seeds(), []
        free = [f for f in F if f["key"] not in pins or pins[f["key"]]]
        new = [f for f in free if f["key"] not in self.row_of]
        for s in seeds.values():
            for f in s["faces"]:
                f.setdefault("key", "?")
        extra = [f for s in seeds.values() for f in s["faces"] if ("kind", f["key"], f["pl"]) not in self.row_of]
        at = len(self.alike.F)
        self.alike.add(new + extra)
        for z, f in enumerate(new):
            self.row_of[f["key"]] = at + z
        for z, f in enumerate(extra):
            self.row_of["kind", f["key"], f["pl"]] = at + len(new) + z
        S, ids = self.alike.S, [self.row_of[f["key"]] for f in free]
        groups, pool = {}, list(free)
        given = {c["name"] for c in self.order["cast"]}
        roster = {r["id"] for r in self.book.d["characters"] if r["name"] not in given}
        for rid, s in seeds.items():
            rows = [self.row_of["kind", f["key"], f["pl"]] for f in s["faces"]]
            mine = [z for z, f in enumerate(free) if pins.get(f["key"]) == rid]
            if rid in roster and not mine:
                close = best_of([best_of([S[a][b] for b in rows], 2) for a in ids[:len(free)] if self.alike.F[a]["person"] == s["person"]], 3)
                if close < SAME:
                    continue
            groups[rid] = mine + list(range(len(pool), len(pool) + len(rows)))
            pool += s["faces"]
            ids += rows
            use.append(rid)
        sub = [[S[a][b] for b in ids] for a in ids]
        got = group(pool, sub, self.seen, groups) if pool else []

        prev, who, sure, cast, taken = self.state, {}, {}, [], set()
        old = collections.defaultdict(set)
        for k, c in prev["who"].items():
            old[c].add(k)
        lines = []
        for rid, su, rival in got:
            keys = {pool[z]["key"]: v for z, v in su.items() if z < len(free)}
            for z in groups.get(rid, []) if rid else []:
                if z < len(free):
                    keys[pool[z]["key"]] = 1
            fs = [self.faces[k] for k in keys]
            if not fs:
                continue
            if not rid and len({f["pl"] for f in fs}) == 1 and max(f["q"] for f in fs) < .2 and rival < .12:
                continue
            lines.append((rid, keys, fs))
        byrid = {c["rid"]: c for c in prev["cast"] if c.get("rid")}
        for rid, keys, fs in sorted(lines, key=lambda x: (not (x[0] and x[0] in byrid), -len(x[1]))):
            if rid and rid in byrid:
                cid = byrid[rid]["id"]
            else:
                share = sorted(((len(old[c["id"]] & set(keys)), c["id"]) for c in prev["cast"] if c["id"] not in taken and (not c.get("rid") or not rid)), reverse=True)
                cid = share[0][1] if share and share[0][0] else None
            if not cid or cid in taken:
                cid = "c%d" % prev["next"]
                prev["next"] += 1
            taken.add(cid)
            was = next((c for c in prev["cast"] if c["id"] == cid), {})
            person = sum(f["person"] for f in fs) * 2 > len(fs)
            cast.append({"id": cid, "rid": rid or was.get("rid"), "name": seeds[rid]["name"] if rid else was.get("name", ""), "person": person})
            for k, v in keys.items():
                who[k], sure[k] = cid, v
        for k, rid in pins.items():
            sure[k] = 1
            if not rid:
                who[k] = None
        self.state = {"cast": cast, "who": who, "sure": sure, "next": prev["next"], "pins": sorted(pins)}


    def out(self, state="working", error=""):
        ""
        clips, st, stems = self.order["clips"], self.state, self.stems()
        pins, rows = set(st.get("pins", [])), collections.defaultdict(list)
        for k, c in st["who"].items():
            if k in self.faces:
                rows[c].append(self.faces[k])
        seeds, faces, cast = self.seeds() if not self.plain else {}, [], []
        for c in sorted(st["cast"], key=lambda c: -len({f["pl"] for f in rows.get(c["id"], [])})):
            if not c["name"] and not c.get("label") and rows.get(c["id"]):
                kind = "Person" if c["person"] else "frame" if self.plain else {"cat": "Cat", "dog": "Dog"}[collections.Counter(f["kind"] for f in rows[c["id"]]).most_common(1)[0][0]]
                used = {x.get("label") for x in st["cast"]}
                c["label"] = next(x for x in ("%s %d" % (kind, n) for n in range(1, 999)) if x not in used)
        for c in st["cast"]:
            fs = rows.get(c["id"], [])
            if not fs:
                continue
            base = seeds[c["rid"]]["base"] if c.get("rid") in seeds else []
            odd = oddness(fs, base) if not self.plain else {i: 0 for i in range(len(fs))}
            odd = {f["key"]: odd[i] for i, f in enumerate(fs)}
            by = collections.defaultdict(list)
            for f in fs:
                by[f["pl"]].append(f)
            worth = lambda f: f["q"] * (.75 + .25 * st["sure"].get(f["key"], .5)) + (.5 if f["key"] in pins else 0)
            tops = []
            for pl, g in sorted(by.items()):
                g.sort(key=lambda f: -worth(f))
                keep = g[:1]
                still = self.items()[pl[0]]["kind"] == "still"
                for f in g[1:]:
                    if still or len(keep) < 3 and (all(abs(f["t"] - o["t"]) > .8 for o in keep) or f["key"] in pins) or f["key"] in pins:
                        keep.append(f)
                worst = max(g, key=lambda f: odd[f["key"]])
                if worst not in keep and odd[worst["key"]] > .3 and odd[worst["key"]] > odd[g[0]["key"]] + .1:
                    keep = keep[:2] + [worst] + [f for f in keep[2:] if f["key"] in pins]
                tops.append(g[0])
                for z, f in enumerate(keep):
                    o = self.show(f, c["id"], st["sure"].get(f["key"], .5), odd[f["key"]], z == 0, stems)
                    if f["key"] in pins:
                        o["pinned"] = True
                    if z == 0 and worst is not f and odd[worst["key"]] > o["odd"]:
                        o["odd"], o["oddAt"] = odd[worst["key"]], self.fid(worst, stems)
                    faces.append(o)
            face = min(tops, key=lambda f: odd[f["key"]] * .8 - f["q"])
            card = {"id": c["id"], "name": c["name"] or c["label"], "named": bool(c["name"]), "kind": "person" if c["person"] else collections.Counter(f["kind"] for f in fs).most_common(1)[0][0],
                    "count": len(tops), "ref": self.link(face, "img", stems), "fixed": False}
            if face.get("cut"):
                card["refCut"] = self.link(face, "cut", stems)
            r = self.book.get(c.get("rid")) or {}
            if r.get("ref"):
                card["ref"], card["fixed"] = self.rel(self.book.dir / r["ref"]["img"]), True
                card.pop("refCut", None)
                if r["ref"].get("cut"):
                    card["refCut"] = self.rel(self.book.dir / r["ref"]["cut"])
            elif base:
                b, name = max(base, key=lambda f: f["q"]), "ref_" + safe(c["name"])
                card["ref"], card["fixed"] = self.link(b, "img", stems, name), True
                if b.get("cut"):
                    card["refCut"] = self.link(b, "cut", stems, name)
            cast.append(card)
        for f in rows.get(None, []):
            faces.append(dict(self.show(f, None, 1, 0, False, stems), pinned=True))
        cast.sort(key=lambda c: (c["kind"] == "person" and not c["named"], -c["count"]))
        faces.sort(key=lambda f: (f["k"], f.get("shot", 0), str(f["who"]), not f["best"]))
        done = [i for i in range(len(clips)) if i in self.info]
        bad = [{"clip": clips[i]["name"], "why": self.info[i].get("why", "")} for i in done if self.info[i].get("why")]
        ok = [i for i in done if self.info[i].get("ok")]
        if state == "done" and not ok:
            state, error = "failed", error or "None of these clips could be opened"
        d = {"state": state, "done": len(done), "total": len(clips), "error": error, "cast": cast, "faces": faces, "seams": self.seams(stems), "level": self.order["level"]}
        shots = self.shots(stems)
        if shots:
            d["shots"] = shots
        if bad:
            d["bad"] = bad
        if state == "done":
            miss = [c["name"] for z, c in enumerate(self.order["cast"]) if z in self.refs and not any(x["name"] == c["name"] for x in cast)]
            if miss:
                d["missing"] = sorted(set(miss))
        dump(self.dir / "result.json", d)
        dump(self.dir / "state.json", dict(self.state, book=self.book.d.get("version", 0)))
        return d

    def stems(self):
        ""
        names = [c["name"] for c in self.order["clips"]]
        short = [safe(n.split("_")[0].strip() or n) for n in names]
        cnt, out, used = collections.Counter(short), [], set()
        for i, n in enumerate(names):
            s = short[i] if cnt[short[i]] == 1 else safe(n)
            while s in used:
                s += "~"
            used.add(s)
            out.append(s)
        return out

    def fid(self, f, stems):
        s = stems[f["ci"]]
        return "%s@%d#%d" % (s, f["seg"] + 1, f["n"]) if self.multi(f["ci"]) else "%s#%d" % (s, f["seg"] * 10 + f["n"] if not self.items()[f["ci"]]["split"] else f["n"])

    def multi(self, i):
        return self.items()[i]["split"] and len(self.parts.get(i, [])) > 1

    def rel(self, p):
        try:
            return Path(p).relative_to(self.base).as_posix()
        except ValueError:
            return str(p)

    def link(self, f, what, stems, name=None):
        src = self.pool / self.items()[f["ci"]]["cache"] / f[what]
        name = name or self.fid(f, stems).replace("#", "_").replace("@", "_")
        return self.lay(src, "p" if what == "full" else "f", name + src.suffix)

    def lay(self, src, sub, name):
        to = self.dir / sub / name
        if not to.exists():
            to.parent.mkdir(parents=True, exist_ok=True)
            with contextlib.suppress(FileExistsError):
                try:
                    os.link(src, to)
                except FileExistsError:
                    pass
                except OSError:
                    with contextlib.suppress(OSError):
                        shutil.copyfile(src, to)
        return self.rel(to)

    def show(self, f, who, sure, odd, best, stems):
        c = self.order["clips"][f["ci"]]
        d = {"id": self.fid(f, stems), "clip": c["name"], "k": f["ci"], "t": f["t"], "who": who, "sure": sure, "kind": f["kind"], "box": self.inside(f["box"]), "img": self.link(f, "img", stems), "full": self.link(f, "full", stems),
             "score": round(min(1, f["q"] / .8), 2), "odd": odd, "best": best, "px": f["px"]}
        if f.get("cut"):
            d["cut"] = self.link(f, "cut", stems)
        if self.multi(f["ci"]):
            d["shot"] = f["seg"] + 1
        return d

    @staticmethod
    def inside(b):
        x, y = max(0, b[0]), max(0, b[1])
        return [round(x, 4), round(y, 4), round(min(1, b[0] + b[2]) - x, 4), round(min(1, b[1] + b[3]) - y, 4)]

    def shots(self, stems):
        out = []
        for i, c in enumerate(self.order["clips"]):
            if self.multi(i):
                for d in sorted(self.parts[i], key=lambda d: d["seg"]):
                    s = {"clip": c["name"], "n": d["seg"] + 1, "a": d["a"], "b": d["b"], "k": i}
                    pic = d.get("mid") or (max(d["faces"], key=lambda f: f["q"])["full"] if d.get("faces") else "")
                    if pic:
                        s["img"] = self.lay(self.pool / c["cache"] / pic, "p", "%s_%d_mid.jpg" % (stems[i], d["seg"] + 1))
                    out.append(s)
        return out

    def seams(self, stems):
        ""
        ends, out = [], []
        for i, c in enumerate(self.order["clips"]):
            ps = {d["seg"]: d for d in self.parts.get(i, [])}
            if c["kind"] == "still" or not ps or (self.info.get(i, {"ok": 1}).get("ok") is False):
                continue
            many = self.multi(i)
            if c["split"]:
                ends += [(i, z, ps[z].get("first"), ps[z].get("last"), many) for z in sorted(ps)]
            elif i in self.info:
                ends.append((i, 0, ps[min(ps)].get("first"), ps[max(ps)].get("last"), False))
        for (i, x, _, a, ma), (j, y, b, _, mb) in zip(ends, ends[1:]):
            if not a or not b or not (j == i and y == x + 1 or j == self.next_clip(i) and y == 0 and i in self.info):
                continue
            A, B = self.order["clips"][i], self.order["clips"][j]
            d = {"a": A["name"], "b": B["name"], "ka": i, "kb": j, "ta": a["t"], "tb": b["t"], "jump": jump(a["bg"], b["bg"]) if a.get("bg") and b.get("bg") else 0,
                 "imgA": self.lay(self.pool / A["cache"] / a["img"], "p", "%s%s_tail.jpg" % (stems[i], "_%d" % (x + 1) if ma else "")),
                 "imgB": self.lay(self.pool / B["cache"] / b["img"], "p", "%s%s_head.jpg" % (stems[j], "_%d" % (y + 1) if mb else ""))}
            if ma:
                d["sa"] = x + 1
            if mb:
                d["sb"] = y + 1
            out.append(d)
        return out

    def next_clip(self, i):
        for j in range(i + 1, len(self.order["clips"])):
            if self.order["clips"][j]["kind"] != "still" and self.info.get(j, {"ok": 1}).get("ok") is not False:
                return j


    def warm(self):
        ""
        todo = []
        for i, c in enumerate(self.items()):
            m = load(self.pool / c["cache"] / "meta.json")
            if c.get("gone"):
                self.info[i] = {"i": i, "end": True, "ok": False, "why": "Missing file"}
            elif m and all((self.pool / c["cache"] / f["img"]).exists() for d in m["parts"] for f in d.get("faces", [])[:1]):
                self.parts[i] = m["parts"]
                self.info[i] = m["end"]
                for d in m["parts"]:
                    self.absorb(i, d)
                with contextlib.suppress(OSError):
                    os.utime(self.pool / c["cache"])
            else:
                todo.append(i)
        return todo

    def run(self):
        todo, items, n = self.warm(), self.items(), len(self.order["clips"])
        todo = todo[:2] + sorted(todo[2:], key=lambda i: i < n)
        same, jobs = {}, []
        for i in todo:
            same.setdefault(items[i]["cache"], []).append(i)
        for ids in same.values():
            c = items[ids[0]]
            shutil.rmtree(self.pool / c["cache"], ignore_errors=True)
            jobs.append({"i": ids[0], "src": str(self.base / c["src"]), "out": str(self.pool / c["cache"]), "kind": c["kind"], "split": c["split"]})
        last, cost, book = 0, 0, self.book.path.stat().st_mtime_ns if self.book.path.exists() else 0

        def tell(d):
            nonlocal last, cost, book
            twins = same.get(items[d["i"]]["cache"], [d["i"]])
            for i in twins:
                self.take(json.loads(json.dumps(dict(d, i=i))))
            t = time.time()
            if not d.get("faces") and not (d.get("end") and t - last > 1.5):
                return
            if last and t - last < max(.7, cost * 3):
                return
            m = self.book.path.stat().st_mtime_ns if self.book.path.exists() else 0
            if m != book:
                book = m
                self.book.read()
            self.decide()
            self.out()
            last = time.time()
            cost = last - t
        if jobs:
            if len(jobs) < len(items):
                self.decide()
                self.out()
            look(jobs, tell, self.plain)
        self.book.read()
        self.decide()
        self.out("done")
        prune(self.dir.parent, self.dir.name)


    def fix(self, b):
        self.warm()
        st = self.state
        stems = self.stems()
        ids = {self.fid(f, stems): f for f in self.faces.values()}
        cast = {c["id"]: c for c in st["cast"]}
        cur = load(self.dir / "result.json") or {}
        self.doubt = {ids[f["id"]]["pl"] for f in cur.get("faces", []) if f["odd"] >= .5 and f["id"] in ids}
        if "face" in b:
            f = ids.get(b["face"])
            if not f:
                raise ValueError("no_such_face")
            to = b.get("who")
            if to == "new":
                to = "c%d" % st["next"]
                st["next"] += 1
                cast[to] = {"id": to, "rid": None, "name": "", "person": f["person"]}
                st["cast"].append(cast[to])
            if to is not None and to not in cast:
                raise ValueError("no_such_cast")
            pins = set(st.get("pins", []))
            move = [f] + [g for g in self.faces.values() if g is not f and g["pl"] == f["pl"] and g["trk"] == f["trk"] and st["who"].get(g["key"], 0) == st["who"].get(f["key"], 0)]
            r = self.enrol(cast[to]) if to else None
            for g in move:
                src = cast.get(st["who"].get(g["key"]))
                if src and src.get("rid") and self.book.get(src["rid"]) and src["id"] != to:
                    self.book.forget(self.book.get(src["rid"]), {g["key"]})
                self.book.pin(self.items()[g["ci"]]["sig"], g, r["id"] if r else None)
                st["who"][g["key"]], st["sure"][g["key"]] = to, 1
                pins.add(g["key"])
            if r:
                self.book.learn(r, move[:1], "edits")
            st["pins"] = sorted(pins)
        elif "cast" in b:
            c = cast.get(b["cast"])
            if not c:
                raise ValueError("no_such_cast")
            name = b.get("name")
            into = b.get("into")
            if isinstance(name, str) and name.strip():
                name = name.strip()[:24]
                twin = next((x for x in st["cast"] if x is not c and x["name"] == name and x["person"] == c["person"]), None)
                if twin:
                    into = into or twin["id"]
                else:
                    r = self.book.named(name, c["person"])
                    if r and r["id"] != c.get("rid"):
                        c["rid"] = r["id"]
                    c["name"] = name
                    r = self.enrol(c)
                    r["name"] = name
            if into is not None:
                if into not in cast or into == c["id"] or cast[into]["person"] != c["person"]:
                    raise ValueError("no_such_cast")
                to = cast[into]
                r = self.enrol(to)
                moved = [self.faces[k] for k, w in st["who"].items() if w == c["id"] and k in self.faces]
                for g in moved:
                    st["who"][g["key"]] = to["id"]
                self.book.learn(r, moved, "edits")
                gone = self.book.get(c.get("rid"))
                if gone and gone is not r:
                    self.book.d["characters"].remove(gone)
                    for v in self.book.d["edits"].values():
                        for p in v:
                            p["who"] = r["id"] if p["who"] == gone["id"] else p["who"]
                st["cast"].remove(c)
                c = to
            if b.get("ref"):
                f = ids.get(b["ref"])
                if not f:
                    raise ValueError("no_such_face")
                r = self.enrol(c)
                self.book.forget(r, {f["key"]})
                self.book.learn(r, [f], "ref")
                self.book.dir.mkdir(parents=True, exist_ok=True)
                keep = {"key": f["key"]}
                tag = hashlib.sha1(f["key"].encode()).hexdigest()[:6]
                for w in ("img", "cut"):
                    if f.get(w):
                        keep[w] = "%s_%s%s" % (r["id"], tag, Path(f[w]).suffix)
                        shutil.copyfile(self.pool / self.items()[f["ci"]]["cache"] / f[w], self.book.dir / keep[w])
                r["ref"] = keep
        else:
            raise ValueError("face_or_cast")
        self.book.save()
        return self.out(cur.get("state", "done"), cur.get("error", ""))

    def enrol(self, c):
        ""
        r = self.book.get(c.get("rid"))
        if not r:
            ref = self.seeds().get(c.get("rid"), {}).get("base", [])
            r = self.book.named(c["name"], c["person"]) or self.book.new(c["name"], c["person"])
            c["rid"] = r["id"]
            if ref:
                self.book.learn(r, ref, "Reference")
        mine = [self.faces[k] for k, w in self.state["who"].items() if w == c["id"] and k in self.faces and self.state["sure"].get(k, 0) > .6 and self.faces[k]["pl"] not in self.doubt]
        self.book.learn(r, [f for f in mine if "fp" in f], "group")
        return r


def safe(n):
    return re.sub(r'[\\/:*?"<>|#%@\s\x00-\x1f]+', "_", n).strip("._")[:60] or "clips"


def prune(root, me):
    ""
    with contextlib.suppress(OSError):
        jobs = sorted((p for p in root.iterdir() if re.fullmatch(r"[0-9a-f]{12}", p.name)), key=lambda p: -(p / "job.json").stat().st_mtime)
        for p in jobs[40:]:
            if p.name != me:
                shutil.rmtree(p, ignore_errors=True)
        for p in (root / "clips").iterdir():
            if time.time() - p.stat().st_mtime > 45 * 86400:
                shutil.rmtree(p, ignore_errors=True)


def plan(clips, cast, lv, base, find):
    ""
    ver, out, refs = "%s-%s" % (eye_id(), lv), [], []

    def item(name, src, kind=None):
        c = {"name": name, "src": src, "kind": "clip", "split": False, "sig": "bad", "cache": "bad-" + hashlib.sha1(src.encode()).hexdigest()[:12]}
        try:
            p = find(src)
            c["src"] = p.relative_to(base).as_posix()
            ext = p.suffix.lower()
            c["kind"] = "still" if ext in PICTURE else "clip"
            c["sig"] = sign(p)
            c["split"] = c["kind"] == "clip" and not one_shot(name, length(p))
            c["cache"] = "%s-%s-%d" % (c["sig"], ver, c["split"])
        except (ValueError, OSError):
            c["gone"] = True
        return c
    for c in clips:
        out.append(item(c["name"], c["src"]))
    for c in cast:
        r = item(c["name"], c["ref"])
        if r["kind"] == "still" and not r.get("gone"):
            refs.append(r)
    d = {"clips": out, "cast": refs, "level": lv}
    return hashlib.sha1(json.dumps([BRAIN, ver, [[c["name"], c["src"], c["sig"], c["split"]] for c in out + refs]], ensure_ascii=False).encode()).hexdigest()[:12], d


def length(p):
    ""
    try:
        with open(p, "rb") as f:
            end, at = p.stat().st_size, 0
            while at < end:
                f.seek(at)
                h = f.read(16)
                n, k = int.from_bytes(h[:4], "big"), h[4:8]
                n = int.from_bytes(h[8:16], "big") if n == 1 else n or end - at
                if k == b"moov":
                    m = f.read(4_000_000)
                    z = m.find(b"mvhd") if m.find(b"mvhd") >= 0 else (h + m).find(b"mvhd") - 16
                    m = m[z + 4:]
                    return int.from_bytes(m[24:32], "big") / int.from_bytes(m[20:24], "big") if m[0] else int.from_bytes(m[16:20], "big") / int.from_bytes(m[12:16], "big")
                if n < 8:
                    break
                at += n
    except (OSError, ValueError, ZeroDivisionError, IndexError):
        pass
    return 0




class Shop:
    ""

    def __init__(self, root, base):
        self.root, self.base, self.wait, self.now, self.proc = root, base, [], None, None
        self.cv = threading.Condition()
        self.locks = collections.defaultdict(threading.Lock)
        threading.Thread(target=self.mind, daemon=True).start()

    def order(self, job):
        with self.cv:
            if job == self.now:
                return
            if job in self.wait:
                self.wait.remove(job)
            if self.now and self.proc and len((load(self.root / self.now / "job.json") or {"clips": []})["clips"]) > 1:
                self.wait.append(self.now)
                self.stop()
            self.wait.append(job)
            self.cv.notify()

    def stop(self):
        with contextlib.suppress(OSError):
            if hasattr(os, "killpg"):
                os.killpg(self.proc.pid, signal.SIGTERM)
            else:
                self.proc.terminate()

    def busy(self, job):
        return job == self.now or job in self.wait

    def mind(self):
        while True:
            with self.cv:
                while not self.wait:
                    self.cv.wait()
                job = self.now = self.wait.pop()
            why = ""
            try:
                p = self.proc = subprocess.Popen([sys.executable, "-B", str(HERE / "lineup.py"), "--work", str(self.root / job), str(self.base)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, start_new_session=True)
                said = p.communicate(timeout=1800)[1]
                if p.returncode and job not in self.wait:
                    why = "Analysis stopped"
                    print("lineup", job, said.decode("utf-8", "replace")[-1500:], file=sys.stderr, flush=True)
            except (OSError, subprocess.TimeoutExpired) as e:
                self.stop()
                why = "Analysis stopped (%s)" % type(e).__name__
            if why:
                d = load(self.root / job / "result.json") or {"done": 0, "total": 0, "cast": [], "faces": [], "seams": []}
                with contextlib.suppress(OSError):
                    dump(self.root / job / "result.json", dict(d, state="failed", error=why))
            with self.cv:
                self.now = self.proc = None


def register(app):
    from .ext import Raw
    lv = level()
    if not lv:
        return
    root = app.store / "lineup"
    shop = Shop(root, app.base)
    text = lambda v, n=200: isinstance(v, str) and 0 < len(v.strip()) and len(v) <= n

    @app.post("api/lineup")
    def start(req):
        b = req.json
        clips = [c for c in b.get("clips") or [] if isinstance(c, dict) and text(c.get("name")) and text(c.get("src"), 1000)]
        cast = [c for c in b.get("cast") or [] if isinstance(c, dict) and text(c.get("name"), 24) and text(c.get("ref"), 1000)][:24]
        if not clips or len(clips) > 400:
            raise ValueError("clips_required")
        job, order = plan(clips, cast, lv, app.base, app.file)
        if all(c.get("gone") for c in order["clips"]):
            raise ValueError("bad_src")
        d = root / job
        with shop.locks[job]:
            cur = load(d / "result.json")
            whole = cur and cur["state"] == "done" and (not cur["faces"] or (app.base / cur["faces"][0]["img"]).exists())
            if whole and (load(d / "state.json") or {}).get("book", 0) == (load(app.store / "cast.json") or {}).get("version", 0):
                with contextlib.suppress(OSError):
                    os.utime(d / "job.json")
                return {"job": job, "cached": True}
            if not shop.busy(job):
                dump(d / "job.json", order)

                dump(d / "result.json", dict(cur, state="working") if whole else {"state": "working", "done": 0, "total": len(clips), "error": "", "cast": [], "faces": [], "seams": [], "level": lv})
                shop.order(job)
        return {"job": job}

    def where(tail):
        if not re.fullmatch(r"[0-9a-f]{12}", tail) or not (root / tail / "job.json").exists():
            raise FileNotFoundError(tail)
        return root / tail

    @app.get("api/lineup/")
    def get(req):
        d = where(req.tail)
        raw = (d / "result.json").read_bytes()
        if raw.startswith(b'{"state":"working"') and not shop.busy(req.tail):
            raw = (d / "result.json").read_bytes()
            if raw.startswith(b'{"state":"working"'):
                shop.order(req.tail)
        return Raw(raw, "application/json; charset=utf-8")

    @app.post("api/lineup/")
    def fix(req):
        job, _, verb = req.tail.partition("/")
        d = where(job)
        if verb != "fix":
            return 404, {"ok": False, "error": "not_found"}
        body = json.dumps(req.json, ensure_ascii=False).encode()
        with shop.locks["edits"]:
            r = subprocess.run([sys.executable, "-B", str(HERE / "lineup.py"), "--fix", str(d), str(app.base)], input=body, capture_output=True, timeout=30)
        if r.returncode == 3:
            raise ValueError(r.stdout.decode().strip() or "bad_fix")
        if r.returncode:
            print("lineup fix", r.stderr.decode("utf-8", "replace")[-1500:], file=sys.stderr, flush=True)
            return 500, {"ok": False, "error": "fix_failed"}
        return Raw((d / "result.json").read_bytes(), "application/json; charset=utf-8")

    app.can["lineup"] = lv




def contact(d, base, to):
    ""
    T, GAP, PER = 148, 8, 14
    pics, boxes, texts, y = [], [], [], 26
    soft, red, dim = [.93, .91, .87], [.93, .42, .30], [.55, .53, .50]
    for c in d["cast"]:
        fs = [f for f in d["faces"] if f["who"] == c["id"] and f["best"]]
        texts.append({"t": "%s  %d shots" % (c["name"], c["count"]), "x": 24, "y": y, "s": 24, "c": soft})
        y += 42
        for i, f in enumerate(fs):
            x, yy = 24 + i % PER * (T + GAP), y + i // PER * (T + 26)
            hot = f["odd"] >= .5
            boxes.append({"x": x - 2 * hot, "y": yy - 2 * hot, "w": T + 4 * hot, "h": T + 4 * hot, "c": red if hot else [.2, .19, .18]})
            if hot:
                boxes.append({"x": x, "y": yy, "w": T, "h": T, "c": [.2, .19, .18]})
            pics.append({"f": str(base / f.get("cut", f["img"])), "x": x, "y": yy, "w": T, "h": T})
            at = "%s %d:%05.2f" % (f["id"].split("#")[0].split("@")[0][:10], int(f["t"]) // 60, f["t"] % 60)
            texts.append({"t": at + ("Difference %.2f" % f["odd"] if f["odd"] >= .3 else ""), "x": x, "y": yy + T + 5, "s": 12, "c": red if hot else dim})
        y += (len(fs) + PER - 1) // PER * (T + 26) + 22
    spec = to.with_suffix(".plan.json")
    dump(spec, {"w": 48 + PER * (T + GAP) - GAP, "h": max(y, 80), "pics": pics, "boxes": boxes, "texts": texts})
    exe = eye()
    ok = exe and subprocess.run([exe, "--sheet", str(spec), str(to)]).returncode == 0
    spec.unlink()
    return ok


def main(a):
    if a[:1] == ["--work"]:
        with alone(Path(a[1]).parent / ".job-lock"):
            return Job(a[1], a[2]).run()
    if a[:1] == ["--fix"]:
        root = Path(a[1])
        with alone(root.parent / ".cast-lock"):
            try:
                Job(root, a[2]).fix(json.loads(sys.stdin.read()))
            except ValueError as e:
                print(e)
                return 3
        return 0
    if not a or a[0] in ("-h", "--help") or not Path(a[0]).is_dir():
        print("Usage: python3 lineup.py FOLDER [-o OUTPUT] [--cast NAME=PHOTO.jpg ...]")
        return 2
    src, to, cast, rest = Path(a[0]).resolve(), None, [], a[1:]
    while rest:
        k = rest.pop(0)
        if k == "-o" and rest:
            to = Path(rest.pop(0)).resolve()
        elif k == "--cast" and rest:
            n, _, f = rest.pop(0).partition("=")
            cast.append({"name": n, "ref": str(Path(f).resolve())})
    to = to or Path.cwd() / ("lineup_" + src.name)
    lv = level()
    if not lv:
        print("Install FFmpeg and FFprobe or build the macOS helper")
        return 1
    files = sorted(p for p in src.iterdir() if p.suffix.lower() in MOVIE | PICTURE and not p.name.startswith("."))
    if not files:
        print("No clips or images found")
        return 1
    base = Path("/")
    job, order = plan([{"name": p.stem, "src": str(p)} for p in files], cast, lv, base, lambda s: Path(s).resolve(strict=True))
    d = to / "lineup" / job
    dump(d / "job.json", order)
    t = time.time()
    Job(d, base).run()
    r = load(d / "result.json")
    dump(to / "lineup.json", r)
    ok = contact(r, base, to / "lineup.jpg")
    print("%d clips in %.1f s: %s" % (r["total"], time.time() - t, ", ".join("%s, %d shots" % (c["name"], c["count"]) for c in r["cast"]) or "No faces found"))
    for f in sorted((f for f in r["faces"] if f["best"] and f["odd"] >= .5), key=lambda f: -f["odd"]):
        print("Check %s at %.2f s (%.2f)" % (f["clip"], f["t"], f["odd"]))
    for b in r.get("bad", []):
        print("Skipped %s (%s)" % (b["clip"], b["why"]))
    print(to / "lineup.json")
    if ok:
        print(to / "lineup.jpg")
    return 0 if r["state"] == "done" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
