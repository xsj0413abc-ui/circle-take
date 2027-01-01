"""Turns a folder into a list of cards.

A card is one thing to decide on:
  reel    the single-version shots of one folder (plus its images and audio)
  takes   several takes of one shot
  script  one .md / .txt file
Subfolders are treated as scenes.
"""
import hashlib
import os
import re
from pathlib import Path

STORE = ".circle-take"
VIDEO = {".mp4", ".m4v", ".mov", ".webm", ".ogv"}
IMAGE = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp"}
AUDIO = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
SCRIPT = {".md", ".txt"}
NOT_SCRIPTS = {"readme", "license", "licence", "changelog", "contributing", "requirements", "notice", "budget"}
SKIP_DIRS = {"node_modules", "__pycache__", "venv", "_ct"}
MAX_FILES = 2000
MAX_SCRIPT = 400_000

# Common ways a file name says "this is take N of that shot"
TAKE_PATTERNS = [re.compile(p, re.I) for p in (
    r"^(?P<shot>.*?)[\s._-]*(?<![a-z])(?:take|tk)[\s._-]*(?P<n>\d{1,3})$",
    r"^(?P<shot>.+?)[\s._-]+(?:v|ver|version)[\s._-]*(?P<n>\d{1,3})$",
    r"^(?P<shot>.*\d)v(?P<n>\d{1,3})$",
    r"^(?P<shot>.+?)[\s._-]*\((?P<n>\d{1,3})\)$",
    r"^(?P<shot>.*?)[\s._-]*(?P<n>\d{1,2})号$",
    r"^(?P<shot>(?:.*?[\s._-])?(?:s|sc|sh|shot|scene|c|cut)[\s._-]?\d+[a-z]?)[_-](?P<n>\d{1,2})$",
    r"^(?P<shot>\d+[a-z]?)_(?P<n>\d{1,2})$",
)]


def natural(s):
    return [(0, int(x), "") if x.isdigit() else (1, 0, x.lower()) for x in re.split(r"(\d+)", s) if x]


def folder_id(root):
    return hashlib.sha256(os.path.normcase(str(Path(root).resolve())).encode("utf-8", "surrogatepass")).hexdigest()[:12]


def parse_take(stem):
    for pat in TAKE_PATTERNS:
        m = pat.match(stem)
        if m:
            return m.group("shot").rstrip(" ._-"), int(m.group("n"))
    return None


def label_of(stem):
    """The name used inside notes. Brackets would break the note format."""
    return re.sub(r"\s+", " ", re.sub(r"[\[【]", "(", re.sub(r"[\]】]", ")", stem))).strip()


class Item:
    def __init__(self, root, path):
        st = path.stat()
        self.path = path
        self.rel = path.relative_to(root).as_posix()
        self.stem, self.ext = path.stem, path.suffix.lower()
        self.stamp = "%x-%x" % (st.st_mtime_ns // 1_000_000, st.st_size)
        self.size = st.st_size
        self.label = label_of(self.stem)
        self.take = 0

    @property
    def kind(self):
        for kind, exts in (("video", VIDEO), ("image", IMAGE), ("audio", AUDIO), ("script", SCRIPT)):
            if self.ext in exts:
                return kind
        return ""


class Card:
    def __init__(self, kind, key, scene, title, short):
        self.kind, self.key, self.scene, self.title, self.short = kind, key, scene, title, short
        self.videos, self.images, self.audios, self.script = [], [], [], None

    @property
    def id(self):
        return self.scene + "/" + self.key if self.scene else self.key

    @property
    def files(self):
        return self.videos + self.images + self.audios + ([self.script] if self.script else [])

    @property
    def version(self):
        text = "|".join(f.rel + ":" + f.stamp for f in self.files)
        return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()[:16]


def walk(root):
    """Yields (scene, [items]) for the folder and up to two levels below it."""
    root = Path(root)
    count = 0
    queue = [(root, 0)]
    while queue:
        here, depth = queue.pop(0)
        try:
            entries = sorted(os.scandir(here), key=lambda e: natural(e.name))
        except OSError:
            continue
        items, subs = [], []
        for e in entries:
            if e.name.startswith("."):
                continue
            try:
                if e.is_dir(follow_symlinks=False):
                    if depth < 2 and e.name not in SKIP_DIRS:
                        subs.append((Path(e.path), depth + 1))
                elif e.is_file(follow_symlinks=False):
                    item = Item(root, Path(e.path))
                    if not item.kind or (item.kind == "script" and (item.stem.lower().split(".")[0] in NOT_SCRIPTS or item.size > MAX_SCRIPT)):
                        continue
                    if item.size and count < MAX_FILES:
                        items.append(item)
                        count += 1
            except OSError:
                continue
        queue[:0] = subs
        if items:
            yield "" if here == root else here.relative_to(root).as_posix(), items


def group_takes(videos):
    """Splits videos into ({shot: [takes]}, [single shots])."""
    groups = {}
    for v in videos:
        got = parse_take(v.stem)
        if got:
            v.take = got[1]
            groups.setdefault(got[0].lower(), (got[0], []))[1].append(v)
    # "S07.mp4" next to "S07_v2.mp4" is the first take of the same shot
    for v in videos:
        if not parse_take(v.stem) and v.stem.lower() in groups:
            groups[v.stem.lower()][1].append(v)
    takes, used = {}, set()
    for name, members in groups.values():
        if len(members) < 2:
            continue
        members.sort(key=lambda m: (m.take, natural(m.stem)))
        numbers = [m.take for m in members]
        if len(set(numbers)) != len(numbers) or numbers[0] == 0 or numbers[-1] > 99:
            for i, m in enumerate(members, 1):
                m.take = i
        takes[name] = members
        used.update(id(m) for m in members)
    singles = [v for v in videos if id(v) not in used]
    for v in singles:
        v.take = 0
    return takes, singles


def cards_in(root):
    root = Path(root).resolve()
    out = []
    for scene, items in walk(root):
        where = scene.replace("/", " · ") if scene else root.name
        by = {k: [i for i in items if i.kind == k] for k in ("video", "image", "audio", "script")}
        takes, singles = group_takes(by["video"])
        cards = []
        for name, members in takes.items():
            shot = name or (scene.rsplit("/", 1)[-1] if scene else root.name)
            nice = shot.replace("_", " ")
            c = Card("takes", "takes:" + (name or shot), scene, (where + " · " + nice) if scene and name else nice, label_of(nice))
            c.videos = members
            cards.append(c)
        if singles or (by["audio"] and not takes) or (by["image"] and not takes):
            title = singles[0].label if len(singles) == 1 and not by["image"] else where
            c = Card("reel", "reel", scene, title, title)
            c.videos, c.images, c.audios = singles, by["image"], by["audio"]
            cards.append(c)
        elif by["image"] or by["audio"]:
            c = Card("reel", "images", scene, where, where)
            c.images, c.audios = by["image"], by["audio"]
            cards.append(c)
        cards.sort(key=lambda c: (not c.videos, natural(c.videos[0].stem if c.videos else c.key)))
        for s in by["script"]:
            c = Card("script", "script:" + s.stem, scene, s.label, s.label)
            c.script = s
            cards.append(c)
        out += cards
    # Video first: it's what the room is for
    out.sort(key=lambda c: (c.scene != "", natural(c.scene)))
    return out


def signature(cards):
    return hashlib.sha256("".join(c.id + c.version for c in cards).encode("utf-8", "surrogatepass")).hexdigest()[:16]
