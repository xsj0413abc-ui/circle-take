"""The director's notes, on disk, in a shape both people and agents can read.

  .circle-take/notes.json   every submission, newest last
  .circle-take/notes.md     the same, readable
  .circle-take/shots/       the frames the notes point at
  .circle-take/read.json    which submissions an agent has picked up
"""
import json
import os
import re
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

from .library import STORE

BLOCK = re.compile(r"^\s*[\[【]([^\]】\n]+)[\]】][ \t]*(.*)$")
STAMP = re.compile(r"^(.*?) (\d+):(\d\d)\.(\d\d)$")
CIRCLE = re.compile(r"\{(?:circle|line)[^}]*\}|［(?:圈|划线)[^］]*］")
VERDICT = re.compile(r"^\s*(?:(Keep|通过)(?=$|[\s,，.。;；:：])|(Tweak|微调|Retake|重拍)(?=$|[\s,，.。;；:：]))[\s,，.。;；:：]*")
VERDICTS = {"Keep": "keep", "通过": "keep", "Tweak": "tweak", "微调": "tweak", "Retake": "retake", "重拍": "retake"}
USE_TAKE = re.compile(r"^(?:Use take (\d+)|用 ?(\d+) ?号)")


def store(folder):
    p = Path(folder) / STORE
    if p.is_symlink():
        raise OSError("Refusing a linked review store")
    p.mkdir(parents=True, exist_ok=True)
    return p


def read_json(path, default):
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return default


def write_atomic(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
        f.write(text)
    for attempt in range(20):  # Windows refuses to replace a file that is being read
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 19:
                raise
            time.sleep(0.05)


@contextmanager
def locked(folder):
    """One writer at a time across processes (server, wait, done, MCP)."""
    lock = store(folder) / "lock"
    for _ in range(400):
        try:
            os.close(os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except FileExistsError:
            try:
                if time.time() - lock.stat().st_mtime > 15:
                    lock.unlink()
                    continue
            except OSError:
                pass
            time.sleep(0.025)
    else:
        raise TimeoutError("Review store is busy")
    try:
        yield
    finally:
        try:
            lock.unlink()
        except OSError:
            pass


def load(folder):
    return read_json(store(folder) / "notes.json", {"version": 1, "submissions": []})


# ---------- Parsing ----------
def split_blocks(text):
    """[(label or None, body)] in the order written."""
    out = []
    for line in text.replace("\r", "").split("\n"):
        m = BLOCK.match(line)
        if m:
            out.append([m.group(1).strip(), m.group(2)])
        elif out:
            out[-1][1] += "\n" + line
        else:
            out.append([None, line])
    return [(label, body.strip()) for label, body in out if label or body.strip()]


def match_file(label, card):
    if not card:
        return None
    for f in card.videos + card.audios + card.images:
        if f.label == label:
            return f
    # Image notes are labelled "Frame 3 · name"
    tail = label.split(" · ", 1)[-1]
    for f in card.images:
        if f.label == tail or f.label[:44] == tail:
            return f
    m = re.match(r"^(?:Frame|图) ?(\d+)", label)
    if m and 0 < int(m.group(1)) <= len(card.images):
        return card.images[int(m.group(1)) - 1]
    return None


def parse(decision, card):
    notes = []
    for label, body in split_blocks(decision):
        note = {"kind": "general", "target": label, "file": None, "time": None, "timecode": None,
                "verdict": None, "circle": [c[1:-1] for c in CIRCLE.findall(body)], "text": "", "screenshot": None, "crop": None}
        text = CIRCLE.sub("", body).strip()
        stamp = STAMP.match(label) if label else None
        if stamp:
            note["kind"] = "frame"
            note["target"] = stamp.group(1)
            note["timecode"] = "%s:%s.%s" % stamp.groups()[1:]
            note["time"] = int(stamp.group(2)) * 60 + int(stamp.group(3)) + int(stamp.group(4)) / 100
        if label:
            f = match_file(note["target"], card)
            if f:
                note["file"] = f.rel
                if not stamp:
                    note["kind"] = "image" if f.kind == "image" else "shot"
            elif not stamp and " · " in label:
                note["kind"] = "line"
            v = VERDICT.match(text)
            if v:
                note["verdict"] = VERDICTS[v.group(1) or v.group(2)]
                text = text[v.end():].strip()
        else:
            choice = USE_TAKE.match(text)
            if choice and card and card.kind == "takes":
                n = int(choice.group(1) or choice.group(2))
                for f in card.videos:
                    if f.take == n:
                        note.update(kind="choice", file=f.rel, target=f.label)
        note["text"] = text
        notes.append(note)
    return notes


# ---------- Screenshots ----------
def attachment(folder, rel):
    """Only generated JPEGs under this folder's shots directory may become attachments."""
    if not isinstance(rel, str) or not rel.startswith(STORE + "/shots/") or "\x00" in rel:
        return None
    root = Path(folder).resolve()
    path = root / rel
    if path.suffix.lower() not in (".jpeg", ".jpg") or ".." in Path(rel).parts:
        return None
    try:
        if path.resolve() != path or not path.is_file():
            return None
        with path.open("rb") as f:
            if f.read(3) != b"\xff\xd8\xff":
                return None
    except (OSError, RuntimeError):
        return None
    return path


def head_of(note):
    """The way a note starts on the page: S07_v2 00:02.13"""
    return " ".join(filter(None, (note["target"], note["timecode"])))


def attach_frames(folder, notes, marks):
    # Match the full label, including centiseconds. Adjacent frames can be under 30 ms apart.
    marks = [m for m in marks if isinstance(m, dict)]
    for n in notes:
        if n["kind"] not in ("frame", "image"):
            continue
        head = head_of(n)
        for m in marks:
            if m.get("mark") is not None:
                if m["mark"] != head:
                    continue
            else:  # Older clients posted clip + seconds.
                if m.get("clip") != n["target"]:
                    continue
                if n["time"] is not None and (not isinstance(m.get("t"), (float, int)) or
                                              abs(m["t"] - n["time"]) > 0.005):
                    continue
            rel = m.get("file") or m.get("frame")
            if attachment(folder, rel):
                n["screenshot"] = rel
                if attachment(folder, m.get("crop")):
                    n["crop"] = m["crop"]
                break
        # A missing or late attachment must not silently become a different, uncircled frame.


# ---------- Writing ----------
def record(folder, rec, cards):
    """Turns one accepted submission into notes and writes both files."""
    by_id = {c.id: c for c in cards}
    sub = {"id": rec["receipt"], "at": rec["submitted_at"], "cards": []}
    n = 0
    if rec.get("op"):
        sub["op"] = rec["op"]
        sub["fingerprint"] = rec["fingerprint"]
    for item in rec["items"]:
        card = by_id.get(item["id"])
        notes = parse(item["decision"], card)
        attach_frames(folder, notes, [m for key in ("frames", "marks", "shots") if isinstance(item.get(key), list) for m in item[key]])
        for note in notes:
            n += 1
            note.update(id="%s-%d" % (rec["receipt"][:8], n), done=False, reply=None)
        sub["cards"].append({"id": item["id"], "title": item.get("title", item["id"]), "raw": item["decision"],
                             "files": [f.rel for f in card.files] if card else [],
                             "stamps": [f.stamp for f in card.files] if card else [], "notes": notes})
    with locked(folder):
        data, path = load(folder), store(folder) / "notes.json"
        if not data["submissions"] and path.exists():  # someone edited it by hand and broke it: keep it, don't write over it
            path.replace(path.with_suffix(".broken.json"))
        data["submissions"].append(sub)
        save(folder, data)
    return sub


def save(folder, data):
    data["folder"] = str(Path(folder).resolve())
    write_atomic(store(folder) / "notes.json", json.dumps(data, ensure_ascii=False, indent=2))
    write_atomic(store(folder) / "notes.md", markdown(folder, list(reversed(data["submissions"]))))


def describe(note):
    head = note["target"] or "Overall"
    if note["timecode"]:
        head += " at " + note["timecode"]
    bits = []
    if note["kind"] == "choice":
        bits.append("**CHOSEN**")
    if note["verdict"]:
        bits.append("**%s**" % note["verdict"].upper())
    if note["text"]:
        bits.append(note["text"].replace("\n", "\n  "))
    return head, " ".join(bits)


def markdown(folder, submissions, absolute=False):
    """Newest first. With absolute=True, paths work from any directory."""
    root = Path(folder).resolve()
    where = (lambda p: str(root / p)) if absolute else (lambda p: p)
    out = ["# Director's notes", ""]
    if not submissions:
        out.append("Nothing sent yet.")
    for sub in submissions:
        out += ["## Sent %s  (%s)" % (sub["at"], sub["id"][:8]), ""]
        for card in sub["cards"]:
            out += ["### " + card["title"], ""]
            for note in card["notes"]:
                head, body = describe(note)
                out.append("- [%s] `%s` %s: %s" % ("x" if note["done"] else " ", note["id"], head, body))
                if note["file"]:
                    out.append("  - file: `%s`" % where(note["file"]))
                if note["circle"]:
                    out.append("  - marked on picture: %s" % "; ".join(note["circle"]))
                if note["screenshot"]:
                    rel = note["screenshot"]
                    out.append("  - screenshot: `%s`" % where(rel))
                if note.get("crop"):
                    out.append("  - detail: `%s`" % where(note["crop"]))
                if note["done"]:
                    out.append("  - done: %s" % (note["reply"] or "yes"))
            out.append("")
    return "\n".join(out).rstrip() + "\n"


# ---------- Picking up and closing out ----------
def read_ids(folder):
    return read_json(Path(folder) / STORE / "read.json", {})


def unread(folder):
    seen = read_ids(folder)
    return [s for s in load(folder)["submissions"] if s["id"] not in seen]


def mark_read(folder, ids):
    with locked(folder):
        seen = read_ids(folder)
        for i in ids:
            seen[i] = time.strftime("%Y-%m-%d %H:%M:%S")
        write_atomic(store(folder) / "read.json", json.dumps(seen, indent=1))


def mark_done(folder, note_ids, reply=None):
    """Returns the ids that were found."""
    wanted, found = set(note_ids), []
    with locked(folder):
        data = load(folder)
        for sub in data["submissions"]:
            for card in sub["cards"]:
                for note in card["notes"]:
                    if note["id"] in wanted:
                        note["done"], note["reply"] = True, reply or note["reply"]
                        found.append(note["id"])
        if found:
            save(folder, data)
    return found


# ---------- Who is listening ----------
def heartbeat(folder):
    p = store(folder) / "waiting" / str(os.getpid())
    p.parent.mkdir(exist_ok=True)
    p.write_text("")
    return p


def someone_waiting(folder):
    try:
        return any(time.time() - p.stat().st_mtime < 4 for p in (Path(folder) / STORE / "waiting").iterdir())
    except OSError:
        return False


def wait_for(folder, timeout=None, tick=0.4, cancelled=lambda: False):
    """Blocks until there is a submission nobody has picked up. Returns a list, empty on timeout."""
    end = None if not timeout else time.time() + timeout
    beat = None
    try:
        while True:
            fresh = unread(folder)
            if fresh:
                mark_read(folder, [s["id"] for s in fresh])
                return fresh
            if cancelled() or (end and time.time() >= end):
                return []
            beat = heartbeat(folder)
            time.sleep(tick)
    finally:
        if beat:
            try:
                beat.unlink()
            except OSError:
                pass
