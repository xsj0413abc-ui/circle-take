"""Command line. `circle-take ./renders` is the whole story; the rest is for agents."""
import argparse
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import webbrowser
from pathlib import Path

from . import __version__, library, notes, server

PKG = Path(__file__).resolve().parent
COMMANDS = ("open", "demo", "wait", "notes", "done", "add", "stop", "mcp", "skill", "budget")
USAGE = """circle-take [FOLDER]           watch a folder of video and images (default: .)
circle-take demo               try it on a bundled short film
circle-take wait [FOLDER]      block until the next notes are sent, then print them
circle-take notes [FOLDER]     print every note so far
circle-take done ID...         mark notes as handled (--reply "what changed")
circle-take add FOLDER FILE... put new clips up (--scene NAME)
circle-take stop [FOLDER]      stop the server for a folder
circle-take mcp [--folder F]   MCP server over stdio
circle-take budget ...         scene credit caps (see: circle-take budget --help)
circle-take skill              print the SKILL.md for coding agents
"""


def utf8():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def fail(msg):
    print("circle-take: " + msg, file=sys.stderr)
    return 1


def as_folder(path):
    p = Path(path).expanduser()
    if not p.is_dir():
        raise SystemExit("circle-take: not a folder: %s" % p)
    return p.resolve()


def serve(folder, port=None, browser=True):
    url = server.running(folder)
    if url:
        print("Already open at " + url)
        if browser:
            webbrowser.open(url)
        return 0
    try:
        httpd = server.make_server(folder, port)
    except PermissionError:
        return fail("can't write %s/%s (is the folder read-only?)" % (folder, library.STORE))
    except OSError as exc:
        return fail(str(exc))
    url = "http://%s:%d/" % (server.HOST, httpd.server_address[1])
    state = server.state_file(folder)
    notes.write_atomic(state, json.dumps({"port": httpd.server_address[1], "pid": os.getpid()}))
    cards = httpd.RequestHandlerClass.room.cards()
    files = sum(len(c.videos) + len(c.images) for c in cards)
    print("Circle Take  %s" % url)
    print("%s  (%d clip(s) and image(s) on %d card(s))" % (folder, files, len(cards)))
    print("Notes land in %s/notes.md. Ctrl+C to stop." % library.STORE, flush=True)
    if browser:
        webbrowser.open(url)
    def stop(*_):
        raise KeyboardInterrupt
    try:
        signal.signal(signal.SIGTERM, stop)
    except (ValueError, OSError):
        pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        if notes.read_json(state, {}).get("pid") == os.getpid():
            try:
                state.unlink()
            except OSError:
                pass
    return 0


def start_detached(folder, port=None):
    """Starts a server that outlives the caller (used by `add` and MCP). Returns (url, started_now)."""
    url = server.running(folder)
    if url:
        return url, False
    log = notes.store(folder) / "server.log"
    env = dict(os.environ)
    env["PYTHONPATH"] = str(PKG.parent) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    args = [sys.executable, "-m", "circle_take", "open", str(folder), "--no-browser"] + (["--port", str(port)] if port else [])
    extra = {"creationflags": 0x00000008 | 0x00000200} if os.name == "nt" else {"start_new_session": True}
    with log.open("ab") as out:
        subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=out, stderr=out, env=env, cwd=str(PKG.parent), **extra)
    for _ in range(100):
        time.sleep(0.1)
        url = server.running(folder)
        if url:
            return url, True
    raise OSError("the server didn't start; see %s" % log)


def add_files(folder, files, scene=None, move=False):
    """Copies clips into the folder. Never overwrites: a clash becomes the next take."""
    target = folder
    if scene:
        target = (folder / scene).resolve()
        if folder not in target.parents:
            raise ValueError("scene must be a folder name inside " + str(folder))
    target.mkdir(parents=True, exist_ok=True)
    out = []
    for f in files:
        source = Path(f).expanduser()
        if not source.is_file():
            raise ValueError("not a file: %s" % source)
        dest = target / source.name
        if dest.exists() and dest.resolve() == source.resolve():
            out.append(dest)
            continue
        n = 2
        stem = (library.parse_take(source.stem) or (source.stem, 0))[0]
        while dest.exists():
            dest = target / ("%s_v%d%s" % (stem, n, source.suffix))
            n += 1
        (shutil.move if move else shutil.copyfile)(str(source), str(dest))
        out.append(dest)
    return out


def demo_folder(where=None):
    source = PKG / "demo"
    if not source.is_dir():
        raise SystemExit("circle-take: this install has no demo")
    target = Path(where).expanduser() if where else Path(tempfile.gettempdir()) / ("circle-take-demo-" + __version__) / "The Keeper"
    target.mkdir(parents=True, exist_ok=True)
    for f in source.rglob("*"):
        if f.is_file() and "__pycache__" not in f.parts:
            dest = target / f.relative_to(source)
            if not dest.exists():
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(str(f), str(dest))
    return target.resolve()


def print_notes(folder, subs, as_json):
    if as_json:
        root = str(folder)
        print(json.dumps({"folder": root, "submissions": subs}, ensure_ascii=False, indent=2))
    else:
        print(notes.markdown(folder, list(reversed(subs)), absolute=True))


def main(argv=None):
    utf8()
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0] in ("-h", "--help", "help"):
        print(USAGE)
        return 0
    if argv and argv[0] in ("-V", "--version"):
        print("circle-take " + __version__)
        return 0
    command = argv.pop(0) if argv and argv[0] in COMMANDS else "open"
    if command == "budget":
        from . import budget
        return budget.main(argv)
    p = argparse.ArgumentParser(prog="circle-take " + command, usage=USAGE)
    if command in ("open", "demo"):
        p.add_argument("folder", nargs="?", default=None if command == "demo" else ".")
        p.add_argument("--port", type=int)
        p.add_argument("--no-browser", action="store_true")
        a = p.parse_args(argv)
        folder = demo_folder(a.folder) if command == "demo" else as_folder(a.folder)
        return serve(folder, a.port, not a.no_browser)
    if command == "wait":
        p.add_argument("folder", nargs="?", default=".")
        p.add_argument("--timeout", type=float, default=0, help="seconds; 0 waits forever")
        p.add_argument("--json", action="store_true")
        a = p.parse_args(argv)
        folder = as_folder(a.folder)
        if not notes.unread(folder) and not server.running(folder):
            print("Nothing is showing this folder yet. Run: circle-take %s" % folder, file=sys.stderr)
        try:
            subs = notes.wait_for(folder, a.timeout or None)
        except KeyboardInterrupt:
            return 130
        if not subs:
            if a.json:
                print_notes(folder, [], True)
            print("No notes yet. Run the same command again to keep waiting.", file=sys.stderr)
            return 3
        print_notes(folder, subs, a.json)
        return 0
    if command == "notes":
        p.add_argument("folder", nargs="?", default=".")
        p.add_argument("--json", action="store_true")
        a = p.parse_args(argv)
        folder = as_folder(a.folder)
        print_notes(folder, notes.load(folder)["submissions"], a.json)
        return 0
    if command == "done":
        p.add_argument("ids", nargs="+")
        p.add_argument("--reply")
        p.add_argument("--folder", default=".")
        a = p.parse_args(argv)
        folder = as_folder(a.folder)
        found = notes.mark_done(folder, a.ids, a.reply)
        print("done: " + (", ".join(found) or "nothing matched"))
        return 0 if len(found) == len(set(a.ids)) else 1
    if command == "add":
        p.add_argument("folder")
        p.add_argument("files", nargs="+")
        p.add_argument("--scene")
        p.add_argument("--move", action="store_true")
        a = p.parse_args(argv)
        folder = Path(a.folder).expanduser()
        folder.mkdir(parents=True, exist_ok=True)
        try:
            added = add_files(folder.resolve(), a.files, a.scene, a.move)
            url, _ = start_detached(folder.resolve())
        except (ValueError, OSError) as exc:
            return fail(str(exc))
        for f in added:
            print("added " + str(f))
        print(url)
        return 0
    if command == "stop":
        p.add_argument("folder", nargs="?", default=".")
        folder = as_folder(p.parse_args(argv).folder)
        if not server.running(folder):
            print("Not running.")
            return 0
        os.kill(notes.read_json(server.state_file(folder), {})["pid"], signal.SIGTERM)
        try:
            if os.name == "nt":
                server.state_file(folder).unlink()
        except OSError:
            pass
        print("Stopped.")
        return 0
    if command == "mcp":
        p.add_argument("--folder")
        a = p.parse_args(argv)
        from . import mcp
        return mcp.run(as_folder(a.folder) if a.folder else None)
    print((PKG / "skill" / "SKILL.md").read_text("utf-8"))
    return 0
