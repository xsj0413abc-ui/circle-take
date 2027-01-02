import hashlib
import json
import os
import re
import shutil
import sys
import threading
import time
import traceback
from pathlib import Path

ROUNDS = int(os.environ.get("CIRCLE_TAKE_KEEP_ROUNDS") or 30)
BYTES = int(float(os.environ.get("CIRCLE_TAKE_KEEP_GB") or 20) * 2 ** 30)
SPARE = 5 * 2 ** 30
HEX = re.compile(r"^[0-9a-f]{32}$")
CN = {c: i for i, c in enumerate("零一二三四五六七八九")}


def number(s):
    if s.isdigit():
        return int(s)
    a, ten, b = s.partition("十")
    return (CN.get(a, 1) * 10 + CN.get(b, 0)) if ten else CN.get(s, -1)


RANGE = re.compile("S\\d+\\s*(?:至|到|[-–—~～])\\s*S?\\d+", re.I)
SHOT = re.compile(r"(?<![A-Za-z0-9])S0*(\d{1,3})(?:-0*(\d{1,2}))?([A-Z])?(?![A-Za-z0-9])", re.I)
CUT = re.compile(r"(?<![\d.\-])(\d{1,2})-(\d{1,2})([A-Z])?(?![\d\-])")
PLAIN = re.compile("^(?:本?场|预演|整片|整段|全片|连看|关键帧|样片|小样|片子|视频|片段\\s*\\d*)*(?:原速|慢速|倍速|连看|试看)?$")
TAKE = re.compile("^(?:接起来看\\s*)?(\\d{1,2})\\s*号")
EPISODE = re.compile("第\\s*(?:\\d+|[一二三四五六七八九十]+)\\s*集")
UNIT = re.compile("第\\s*(\\d+|[一二三四五六七八九十]+)(?:\\s*[-–—~～至到]\\s*(\\d+|[一二三四五六七八九十]+))?\\s*(集|段|场|镜|条)")
NOISE = re.compile("\\d{3,4}\\s*[pP]\\d*|\\b[24][kK]\\b|[vVrR]\\d+(?:\\.\\d+)*|\\d+\\.\\d+|第\\s*[一二三四五六七八九十\\d]+\\s*[版剪轮稿]|[（(][^（）()]*[）)]|"
                   "直出|原片|终版|定稿|返修版?|重拍版?|修复版?|修过|改过|新版|旧版|[\\s_·｜|:：、，,.\\-–—「」《》]+")


EP = re.compile("(?<![A-Za-z0-9])(?:EP[\\s._\\-]*|E(?=\\d{1,3}[\\s._\\-]*S\\d))0*(\\d{1,3})(?!\\d)(?:\\s*[-–—~～至到]\\s*EP\\s*0*(\\d{1,3})(?!\\d))?", re.I)


def tidy(s):
    return EP.sub(lambda m: "第%s集" % "-".join(filter(None, m.groups())), s).replace("_", " ")


def shot(name):
    s = tidy(name)
    if RANGE.search(s):
        return ""
    m = SHOT.search(s)
    if m:
        return "S%s%s%s" % (m[1], "-" + m[2] if m[2] else "", (m[3] or "").upper())
    m = CUT.match(s.strip())
    return "%s-%s%s" % (m[1], m[2], m[3] or "") if m else ""


def bare(s):
    return NOISE.sub("", s).lower()


def words(name):
    s = EPISODE.sub(" ", tidy(name))
    return bare(TAKE.sub("", CUT.sub("", SHOT.sub("", s, 1), 1)))


def keys(name):
    k = shot(name)
    if k:
        return True, k
    m = TAKE.match(name)
    if m:
        return False, "#" + m[1]
    name = EPISODE.sub(" ", tidy(name))
    m = UNIT.search(name)
    if m and not m[2]:
        return False, "第%d%s" % (number(m[1]), m[3])
    b = bare(name)
    return False, "=" + b if len(b) > 1 and not PLAIN.match(b) else ""


def works(title):
    return {re.sub(r"\s", "", x) for x in re.findall("《([^》]+)》", title)}


def units(title):
    out = {}
    for a, b, kind in UNIT.findall(tidy(title)):
        a = number(a)
        out.setdefault(kind, set()).update(range(a, (number(b) if b else a) + 1))
    return out


def core(title):
    return bare(UNIT.sub(lambda m: "第%s%s" % (number(m[1]), m[3]), tidy(title)))


def episode(name, title=""):
    e = units(name).get("集") or units(title).get("集") or ()
    return min(e) if len(e) == 1 else None


def clash(a, b):
    return a is not None and b is not None and a != b


LABEL = re.compile("[【\\[]([^【】\\[\\]\\n]+?)(?: \\d+:\\d\\d\\.\\d\\d)?[】\\]]")


def labels(text):
    out = []
    for n in LABEL.findall(text):
        if not re.match("(?:图|Frame) \\d+", n) and n not in out:
            out.append(n)
    loose = LABEL.sub(" ", text)
    for m in SHOT.finditer(loose):
        if m[0] not in out:
            out.append(m[0])
    return out


def fits(cur, row):
    sure = bool(cur["work"] and row["work"])
    if sure and cur["work"] != row["work"]:
        return False
    a, b = works(row["title"]), works(cur["title"])
    if not sure and (bool(a) != bool(b) or not (a <= b or b <= a)):
        return False
    names, mine = [c["name"] for c in row["clips"]], cur["names"]
    ua, ub = units(row["title"]), units(cur["title"])
    for u, ns in ((ua, names), (ub, mine)):
        e = {episode(n) for n in ns}
        if "集" not in u and e and None not in e:
            u["集"] = e
    if any(k in ub and not (ua[k] & ub[k]) for k in ua):
        return False
    alike = core(row["title"]) == core(cur["title"]) and len(core(cur["title"])) > 3
    if not sure and not a and not alike:
        return False
    marks = lambda ns, title: {(*keys(n), episode(n, title)) for n in ns if keys(n)[1]}
    both = lambda hard: {k for ok, k, e in old if ok == hard and any(p == ok and j == k and not clash(e, f) for p, j, f in new)}
    new = marks(mine, cur["title"])
    if not names:
        said = labels(row["decision"])
        old = {x for x in marks(said, row["title"]) if x[0]}
        hard = {k for _, k, _ in old}
        return bool(hard) and len(both(True)) >= max(1, .6 * len(hard)) and (len(both(True)) > 1 or any(n in mine for n in said))
    old = marks(names, row["title"])
    hit, soft = both(True), both(False)
    if hit and len(hit) >= .6 * min(len({k for ok, k, _ in side if ok}) for side in (old, new)):
        return len(hit) > 1 or alike or ((sure or a == b) and set(ua) == set(ub))
    if any(k[0] == "#" for k in soft):
        soft = soft if alike else set()
    return bool(soft) and (alike or (sure or a == b) and ua == ub and (len(ub) > ("集" in ub) or any(k[0] == "=" for k in soft)))


def register(app):
    store = app.store / "revisions"
    index = store / "index.jsonl"
    history = app.base / ".circle-take/history.jsonl"
    lock, desk, prints, seen, lines, todo = threading.Lock(), threading.Lock(), {}, {}, {}, []

    def mine_of(r):
        who = r.get("crew") or ""
        return "" if who == "main" else who

    def rows_of(path):
        try:
            st = path.stat()
        except OSError:
            return []
        sig = (st.st_mtime_ns, st.st_size)
        if seen.get(path, (0,))[0] != sig:
            out = []
            with path.open(encoding="utf-8", errors="replace") as f:
                for line in f:
                    try:
                        v = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(v, dict):
                        out.append(v)
            seen[path] = (sig, out)
        return seen[path][1]


    def stamp(p):
        st = p.stat()
        return "%d.%d.%d" % (st.st_size, st.st_mtime_ns, st.st_ino)

    def finger(p):
        k = (str(p), stamp(p))
        if k not in prints:
            h = hashlib.blake2b(digest_size=16)
            with p.open("rb") as f:
                for block in iter(lambda: f.read(1 << 20), b""):
                    h.update(block)
            prints[k] = h.hexdigest()
        return prints[k]

    def kept(path):
        p = app.base / path if path else None
        return p if p and store in p.parents and p.is_file() and not p.is_symlink() else None


    @app.on_submit
    def keep(record):
        with lock:
            if any(r.get("receipt") == record["receipt"] for r in rows_of(index)):
                return
            n, out = 0, []
            have = {}
            for r in rows_of(index):
                for c in r.get("clips") or []:
                    if c.get("kept") and kept(c["kept"]):
                        have[c.get("stamp")] = have[c.get("hash")] = c
            for it in record["items"]:
                clips = []
                for c in (it.get("clips") if isinstance(it.get("clips"), list) else [])[:400]:
                    if not isinstance(c, dict) or not isinstance(c.get("name"), str):
                        continue
                    row = {"name": c["name"][:200], "src": str(c.get("src") or "")[:600], "kept": ""}
                    if isinstance(c.get("dur"), (int, float)):
                        row["dur"] = round(c["dur"], 3)
                    if c.get("join"):
                        row["join"] = True
                    try:
                        n += 1
                        src = app.file(row["src"])
                        row["size"], sig = src.stat().st_size, stamp(src)
                        same = have.get(row["src"] + "|" + sig)
                        if not same:
                            if shutil.disk_usage(str(app.base)).free < row["size"] + SPARE:
                                raise OSError("disk_low")
                            safe = re.sub(r"[^\w\-]+", "_", row["name"])[:48].strip("_") or "clip"
                            to = store / record["receipt"] / ("%02d_%s%s" % (n, safe, src.suffix.lower()[:6]))
                            app.keep(src, to)
                            row["hash"], row["kept"] = finger(to), to.relative_to(app.base).as_posix()
                            same = have.get(row["hash"])
                            if same:
                                to.unlink()
                        if same:
                            row["hash"], row["kept"] = same["hash"], same["kept"]
                        row["stamp"] = row["src"] + "|" + sig
                        have[row["stamp"]] = have[row["hash"]] = row
                    except (ValueError, OSError) as e:
                        print("Skipping revision: ", row["name"], type(e).__name__, e, file=sys.stderr, flush=True)
                    clips.append(row)
                if clips:
                    out.append(dict({"receipt": record["receipt"], "at": record["submitted_at"], "id": it["id"], "title": it.get("title", ""),
                                     "version": it.get("review_version", ""), "clips": clips,
                                     "marks": it["marks"] if isinstance(it.get("marks"), list) else [], "decision": it["decision"]},
                                    **({"crew": it["crew_id"], "work": it["work_id"]} if it.get("crew_id") else {})))
            if not out:
                return
            index.parent.mkdir(parents=True, exist_ok=True)
            with index.open("a", encoding="utf-8") as f:
                for r in out:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
                f.flush()
                os.fsync(f.fileno())
            sweep()

    def sweep():
        order, use = {}, {}
        for r in rows_of(index):
            rid, mine = (mine_of(r), r.get("receipt")), order.setdefault(mine_of(r), [])
            if rid not in mine:
                mine.append(rid)
            for c in r.get("clips") or []:
                if c.get("kept"):
                    use[c["kept"]] = rid
        size = {}
        for k, rid in use.items():
            p = kept(k)
            size[rid] = size.get(rid, 0) + (p.stat().st_size if p else 0)
        order = {who: mine[-ROUNDS:] for who, mine in order.items()}
        held = {who: sum(size.get(rid, 0) for rid in mine) for who, mine in order.items()}
        while sum(held.values()) > BYTES and any(len(mine) > 1 for mine in order.values()):
            who = max((w for w in order if len(order[w]) > 1), key=held.get)
            held[who] -= size.get(order[who].pop(0), 0)
        keepers = {rid for mine in order.values() for rid in mine}
        for path, rid in use.items():
            p = kept(path)
            if rid not in keepers and p and HEX.match(p.parent.name) and p.parent.parent == store:
                p.unlink()
        for d in store.iterdir():
            if d.is_dir() and not d.is_symlink() and HEX.match(d.name) and not any(d.iterdir()):
                d.rmdir()
        for p in (store / "sync").glob("*"):
            if p.is_file() and p.suffix in (".g", ".json") and time.time() - p.stat().st_mtime > 30 * 86400:
                p.unlink()


    def rounds():
        out, got = [], set()
        for r in rows_of(index):
            got.add((r.get("receipt"), r.get("id")))
            out.append(dict(r, crew=mine_of(r), work=r.get("work") or ""))
        for rec in rows_of(history):
            for it in rec.get("items") or []:
                if isinstance(it, dict) and (rec.get("receipt"), it.get("id")) not in got and str(it.get("decision") or "").strip():
                    out.append({"receipt": rec.get("receipt") or "", "at": str(rec.get("submitted_at") or ""), "id": str(it.get("id") or ""),
                                "title": str(it.get("title") or ""), "version": str(it.get("review_version") or ""), "clips": [], "marks": [],
                                "decision": str(it["decision"]), "crew": mine_of({"crew": it.get("crew_id")}), "work": str(it.get("work_id") or "")})
        return sorted(out, key=lambda r: r["at"], reverse=True)

    def seek(cur):
        mine = [r for r in rounds() if r["crew"] == cur["crew"] and not (cur["version"] and r["version"] == cur["version"] and r["id"] == cur["id"])]
        want = cur["prev"]
        for how, test in (("id", lambda r: r["id"] == cur["id"]), ("card", lambda r: want and want in (r["id"], r["receipt"]))):
            for r in mine:
                if test(r):
                    return how, r
        if want or not cur["names"]:
            return "", None
        for r in mine:
            if fits(cur, r):
                return "shots", r
        return "", None

    def pair(old, new):
        spot = lambda test: [j for j, n in enumerate(new) if test(n)]
        for c in old:
            k, w = keys(c["name"]), words(c["name"])
            near = lambda n: not clash(c.get("ep"), n.get("ep"))
            hot = spot(lambda n: n["same"] and n["hash"] == c.get("hash"))
            named = spot(lambda n: n["name"] == c["name"])
            keyed = named + spot(lambda n: k[1] and n["name"] != c["name"] and keys(n["name"]) == k and near(n) and bool(n.get("join")) == bool(c.get("join")))
            told = spot(lambda n: len(w) > 1 and words(n["name"]) == w and near(n))
            fresh = [j for j in keyed if not new[j]["same"]]
            if hot and not set(hot) & set(keyed):
                c["to"] = hot[0]
            elif hot:
                c["to"] = (fresh or [j for j in keyed if j in hot])[0]
            elif named:
                c["to"] = named[0]
            elif len(told) == 1 and sum(words(x["name"]) == w for x in old) == 1:
                c["to"] = told[0]
            else:
                c["to"] = (fresh or keyed or [-1])[0]

    def place(said, old, new):
        out = {}
        for label in said:
            k, e = shot(label), episode(label)
            hit = next((c for c in old if c["name"] == label), None) or next((c for c in old if k and shot(c["name"]) == k and not clash(e, c.get("ep"))), None)
            if hit:
                out[label] = hit["to"]
                continue
            probe = {"name": label, "ep": e}
            pair([probe], new)
            j = probe["to"]
            out[label] = j if j >= 0 and (new[j]["name"] == label or shot(new[j]["name"]) == k) else -1
        if len(new) == 1 and not any(shot(x) for x in said) and len(said) == 1:
            out[said[0]] = 0
        return out


    def timing(old, new):
        maps, busy = {}, False
        for c in old:
            if c["same"] or c["to"] < 0 or not c["file"]:
                continue
            try:
                q = app.file(new[c["to"]].get("src"))
            except (ValueError, OSError):
                continue
            k = c["hash"] + "|" + stamp(q)
            if k not in lines:
                lines[k] = "…"
                todo.append((k, c["file"], q, c["hash"]))
                threading.Thread(target=work, daemon=True).start()
            if lines[k] == "…":
                busy = True
            elif lines[k]:
                maps[c["name"]] = lines[k]
        return maps, busy

    def work():
        with desk:
            while todo:
                k, a, b, h = todo.pop(0)
                got = None
                try:
                    from . import align
                    box, g = store / "sync", finger(b)
                    note = box / ("%s_%s.json" % (h, g))
                    if note.is_file():
                        got = json.loads(note.read_text("utf-8"))
                    else:
                        box.mkdir(parents=True, exist_ok=True)
                        got = align.align(a, b, (box / (h + ".g"), box / (g + ".g")))
                        note.write_text(json.dumps(got), "utf-8")
                except Exception:
                    traceback.print_exc(file=sys.stderr)
                lines[k] = got

    def answer(cur):
        how, r = seek(cur)
        if not r:
            return {"found": False}
        old = [dict(c, ep=episode(c["name"], r["title"])) for c in r["clips"] if isinstance(c, dict)]
        size = {c.get("size") for c in old}
        hashes = {c.get("hash") for c in old} - {None}
        new = []
        for c in cur["clips"]:
            n = {"name": c["name"], "ep": episode(c["name"], cur["title"]), "join": bool(c.get("join")), "same": None, "hash": ""}
            try:
                p = app.file(c.get("src"))
                if hashes:
                    n["same"] = p.stat().st_size in size and finger(p) in hashes
                    n["hash"] = finger(p) if n["same"] else ""
            except (ValueError, OSError):
                pass
            new.append(n)
        pair(old, new)
        if len(old) == len(new) == 1 and old[0]["to"] < 0:
            old[0]["to"] = 0
        where = place(labels(r["decision"]), old, new)
        for c in old:
            p = kept(c.get("kept"))
            if not p:
                try:
                    q = app.file(c.get("src"))
                    p = q if c.get("hash") and q.stat().st_size == c.get("size") and finger(q) == c["hash"] else None
                except (ValueError, OSError):
                    p = None
            c["kept"] = p.relative_to(app.base).as_posix() if p else ""
            c["file"] = p
            c["same"] = c["to"] >= 0 and new[c["to"]]["same"] is True and new[c["to"]]["hash"] == c.get("hash")
        maps, busy = timing(old, cur["clips"])
        return {"found": True, "how": how, "map": maps, "aligning": busy, "receipt": r["receipt"], "at": r["at"], "id": r["id"], "title": r["title"], "decision": r["decision"],
                "clips": [{k: c[k] for k in ("name", "src", "kept", "dur", "join", "to", "same") if k in c} for c in old],
                "marks": r["marks"], "where": where, "now": [{"name": n["name"], "same": n["same"]} for n in new]}

    def ask(q, clips):
        s = lambda k: q.get(k).strip() if isinstance(q.get(k), str) else ""
        if not s("id"):
            raise ValueError("id_required")
        clips = [c for c in clips if isinstance(c, dict) and isinstance(c.get("name"), str)][:400]
        return answer({"id": s("id"), "title": s("title"), "version": s("version"), "prev": s("prev"), "clips": clips, "names": [c["name"] for c in clips],
                       "crew": app.crew(s("crew")), "work": s("work")})

    @app.get("api/prev")
    def prev(req):
        names = [n for n in req.query.get("names", "").split(",") if n.strip()]
        return ask(req.query, [{"name": n} for n in names])

    @app.post("api/prev")
    def prev_with_files(req):
        q = req.json
        return ask(q, q.get("clips") if isinstance(q.get("clips"), list) else [])

    app.can["rounds"] = True
