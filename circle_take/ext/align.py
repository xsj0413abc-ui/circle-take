""
import os
import shutil
import subprocess
from operator import mul

FPS, W, H = 24, 16, 9
N = W * H


def tool():
    return shutil.which("ffmpeg") or next((p for p in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg") if os.path.exists(p)), None)


def read(path, note=None):
    ""
    if note and note.is_file():
        raw = note.read_bytes()
        return [raw[i:i + N] for i in range(0, len(raw) - N + 1, N)]
    exe = tool()
    if not exe:
        return []
    cmd = [exe, "-v", "error", "-nostdin", "-threads", "2", "-i", str(path), "-an", "-sn", "-vf",
           "fps=%d,scale=%d:%d:flags=area,format=gray" % (FPS, W, H), "-f", "rawvideo", "-"]
    raw = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=900).stdout
    if note and raw:
        note.parent.mkdir(parents=True, exist_ok=True)
        note.write_bytes(raw)
    return [raw[i:i + N] for i in range(0, len(raw) - N + 1, N)]


def gap(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / N


def shots(f):
    ""
    d = [0.0] + [gap(f[i], f[i - 1]) for i in range(1, len(f))]
    cuts = [0]
    for i in range(2, len(f) - 2):
        near = sorted(d[max(1, i - 9):i] + d[i + 1:i + 10])
        if d[i] > 8 and d[i] > 4 * near[len(near) // 2] and d[i] == max(d[max(1, i - 3):i + 4]) and i - cuts[-1] > 4 and gap(f[i + 2], f[i - 2]) > 8:
            cuts.append(i)
    return [(a, b) for a, b in zip(cuts, cuts[1:] + [len(f)])]


def unit(g):
    ""
    m = sum(g) / N
    v = [x - m for x in g]
    s = sum(x * x for x in v) ** .5
    return [x / s for x in v] if s > 12 else None


def alike(f, g, A, B, memo):
    ""
    def one(src, k, tag):
        key = (tag, k)
        if key not in memo:
            memo[key] = unit(src[k])
        return memo[key]

    n = min(A[1] - A[0], B[1] - B[0])
    best = 0
    for a, b in ((A[0], B[0]), (A[1] - n, B[1] - n)):
        s = 0
        for k in (min(2, n - 1), n // 2, max(0, n - 3)):
            x, y = one(f, a + k, 0), one(g, b + k, 1)
            s += sum(map(mul, x, y)) if x and y else (.7 if x is y else 0)
        best = max(best, s / 3)
    return best


def trimmed(f, g, A, B):
    ""
    la, lb = A[1] - A[0], B[1] - B[0]
    n, best = min(la, lb), (99, 0)
    ks = range(0, n, max(1, n // 14))
    for o in range(abs(la - lb) + 1):
        a, b = (A[0] + o, B[0]) if la > lb else (A[0], B[0] + o)
        best = min(best, (sum(gap(f[a + k], g[b + k]) for k in ks) / len(ks), o))
    return best[1] if best[0] < 7 else None


def match(f, g):
    if len(f) < 3 or len(g) < 3:
        return None
    P, Q, memo = shots(f), shots(g), {}
    n, m = len(P), len(Q)
    sim = [[alike(f, g, p, q, memo) for q in Q] for p in P]
    best = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            best[i][j] = max(best[i + 1][j], best[i][j + 1], best[i + 1][j + 1] + sim[i][j] - .6)
    pairs, i, j = [], 0, 0
    while i < n and j < m:
        if sim[i][j] > .6 and abs(best[i][j] - (best[i + 1][j + 1] + sim[i][j] - .6)) < 1e-9:
            pairs.append((i, j))
            i, j = i + 1, j + 1
        elif best[i + 1][j] >= best[i][j + 1]:
            i += 1
        else:
            j += 1
    sure = [(i, j) for i, j in pairs if sim[i][j] > .93]
    if len(sure) < max(1, .4 * min(n, m)):
        return None
    full, last = [], (-1, -1)
    for i, j in pairs + [(n, m)]:
        a, b = i - last[0] - 1, j - last[1] - 1
        full += [(last[0] + 1 + k, last[1] + 1 + k) for k in range(a)] if a == b else []
        if i < n:
            full.append((i, j))
        last = (i, j)
    pts = [(0, 0)]
    for i, j in full:
        (a, b), (c, d) = P[i], Q[j]
        la, lb = b - a, d - c
        pts.append((a, c))
        o = trimmed(f, g, P[i], Q[j]) if abs(la - lb) > 1 and sim[i][j] > .93 else None
        if o is not None:
            pts += [(a + o, c), (a + o + lb, d)] if la > lb else [(a, c + o), (b, c + o + la)]
        pts.append((b, d))
    pts.append((len(f), len(g)))
    out = []
    for p in pts:
        if out and (p == out[-1] or p[0] < out[-1][0] or p[1] < out[-1][1]):
            continue
        if len(out) > 1:
            (x0, y0), (x1, y1) = out[-2:]
            if (x1 - x0) * (p[1] - y1) == (y1 - y0) * (p[0] - x1):
                out.pop()
        out.append(p)
    return [[round(x / FPS, 3), round(y / FPS, 3)] for x, y in out]


def align(old, new, notes=(None, None)):
    return match(read(old, notes[0]), read(new, notes[1]))
