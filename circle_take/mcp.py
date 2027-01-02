"""MCP server over stdio (newline-delimited JSON-RPC 2.0), standard library only."""
import base64
import json
import sys
import threading
import time
import webbrowser
from pathlib import Path

from . import __version__, cli, library, notes, server

PROTOCOL = "2025-06-18"
MAX_IMAGES = 8


def schema(props=None, required=()):
    props = dict(props or {})
    props["folder"] = {"type": "string", "description": "Folder of clips. Defaults to the folder the server was started with, else the working directory."}
    return {"type": "object", "properties": props, "required": list(required)}


TOOLS = [
    {"name": "list_clips", "description": "List the clips, images and scripts that are on screen for the director, grouped into cards.",
     "inputSchema": schema()},
    {"name": "put_up_clips", "description": "Put new clips in front of the director: copies the files into the folder (never overwrites; a name clash becomes the next take), starts the review room if needed and opens the browser. With no files it just opens the room.",
     "inputSchema": schema({"files": {"type": "array", "items": {"type": "string"}, "description": "Paths of video, image or script files to add"},
                            "scene": {"type": "string", "description": "Optional subfolder, shown as a scene"},
                            "open_browser": {"type": "boolean", "description": "Default true when the room wasn't already running"}})},
    {"name": "wait_for_notes", "description": "Return the director's next notes, waiting a little if there are none. If it comes back empty, ask the director to tell you when they've sent some and call it then; nothing is lost in between.",
     "inputSchema": schema({"timeout_seconds": {"type": "number", "description": "Default 50"},
                            "images": {"type": "boolean", "description": "Include annotated frames and crops. Default true."}})},
    {"name": "read_notes", "description": "Read the director's notes, with the frames they point at.",
     "inputSchema": schema({"all": {"type": "boolean", "description": "Include notes already marked done"},
                            "images": {"type": "boolean", "description": "Include annotated frames and crops. Default true."}})},
    {"name": "mark_done", "description": "Mark notes as handled. The director sees your reply next to their note when they check the fix, so do this before you put the fix up.",
     "inputSchema": schema({"note_ids": {"type": "array", "items": {"type": "string"}},
                            "reply": {"type": "string", "description": "One short line on what changed"}}, ["note_ids"])},
]


def text(s):
    return {"type": "text", "text": s}


def note_content(folder, subs, include_done=True, images=True):
    subs = [dict(s, cards=[dict(c, notes=[n for n in c["notes"] if include_done or not n["done"]]) for c in s["cards"]]) for s in subs]
    subs = [s for s in subs if any(c["notes"] for c in s["cards"])]
    if not subs:
        return [text("No open notes.")]
    out = [text(notes.markdown(folder, list(reversed(subs)), absolute=True))]
    shown = 0
    for s in reversed(subs):
        for c in s["cards"]:
            for n in c["notes"]:
                if not images:
                    continue
                for key, label in (("screenshot", "Frame"), ("crop", "Detail")):
                    if shown >= MAX_IMAGES:
                        break
                    path = notes.attachment(folder, n.get(key))
                    if not path:
                        continue
                    try:
                        if path.stat().st_size > 1_500_000:
                            continue
                        data = base64.b64encode(path.read_bytes()).decode("ascii")
                    except OSError:
                        continue
                    shown += 1
                    out.append(text("%s for %s" % (label, n["id"])))
                    out.append({"type": "image", "data": data, "mimeType": server.TYPES[path.suffix.lower()]})
    return out


def call(name, args, default_folder, cancelled, progress):
    folder = Path(args.get("folder") or default_folder or ".").expanduser()
    if name == "put_up_clips":
        folder.mkdir(parents=True, exist_ok=True)
    if not folder.is_dir():
        raise ValueError("not a folder: %s" % folder)
    folder = folder.resolve()
    if name == "list_clips":
        cards = library.cards_in(folder, notes.load(folder)["submissions"])
        lines = ["Folder: %s" % folder, "Room: %s" % (server.running(folder) or "not running (use put_up_clips to open it)")]
        for c in cards:
            lines.append("\n%s  [%s]" % (c.id, c.kind))
            lines += ["  " + f.rel for f in c.files]
        return [text("\n".join(lines) if cards else "\n".join(lines + ["", "No clips yet."]))]
    if name == "put_up_clips":
        added = cli.add_files(folder, args.get("files") or [], args.get("scene"))
        url, started = cli.start_detached(folder)
        if args.get("open_browser", started):
            webbrowser.open(url)
        return [text("\n".join(["On screen at " + url] + ["added " + str(f) for f in added]))]
    if name == "wait_for_notes":
        limit = float(args.get("timeout_seconds") or 50)
        stop_beat = threading.Event()

        def beat():
            n = 0
            while not stop_beat.wait(10):
                n += 1
                progress(n, "waiting for the director")
        threading.Thread(target=beat, daemon=True).start()
        try:
            subs = notes.wait_for(folder, max(1.0, limit), cancelled=cancelled)
        finally:
            stop_beat.set()
        if not subs:
            return [text("No notes yet. Ask the director to tell you when they've sent some, then call this again.")]
        return note_content(folder, subs, images=args.get("images", True))
    if name == "read_notes":
        subs = notes.load(folder)["submissions"]
        notes.mark_read(folder, [s["id"] for s in subs])
        return note_content(folder, subs, bool(args.get("all")), args.get("images", True))
    if name == "mark_done":
        found = notes.mark_done(folder, args.get("note_ids") or [], args.get("reply"))
        return [text("Marked done: " + (", ".join(found) or "nothing matched"))]
    raise KeyError(name)


def run(default_folder=None, stdin=None, stdout=None):
    stdin = stdin or sys.stdin.buffer
    stdout = stdout or sys.stdout.buffer
    sys.stdout = sys.stderr  # nothing but protocol may reach the client
    lock, cancelled, threads = threading.Lock(), set(), []

    def send(msg):
        data = (json.dumps(dict(msg, jsonrpc="2.0"), ensure_ascii=False) + "\n").encode("utf-8", "replace")
        with lock:
            stdout.write(data)
            stdout.flush()

    def tool(rid, params):
        token = (params.get("_meta") or {}).get("progressToken")

        def progress(n, message):
            if token is not None:
                send({"method": "notifications/progress", "params": {"progressToken": token, "progress": n, "message": message}})
        try:
            content = call(params.get("name"), params.get("arguments") or {}, default_folder, lambda: rid in cancelled, progress)
            result = {"content": content, "isError": False}
        except KeyError:
            return send({"id": rid, "error": {"code": -32602, "message": "unknown tool"}})
        except Exception as exc:
            result = {"content": [text("%s: %s" % (type(exc).__name__, exc))], "isError": True}
        if rid not in cancelled:
            send({"id": rid, "result": result})

    for raw in iter(stdin.readline, b""):
        try:
            msg = json.loads(raw.decode("utf-8"))
            method, rid, params = msg.get("method"), msg.get("id"), msg.get("params") or {}
        except (ValueError, AttributeError):
            send({"id": None, "error": {"code": -32700, "message": "parse error"}})
            continue
        if method == "notifications/cancelled":
            cancelled.add(params.get("requestId"))
        elif rid is None:
            continue
        elif method == "initialize":
            send({"id": rid, "result": {"protocolVersion": params.get("protocolVersion") or PROTOCOL, "capabilities": {"tools": {}},
                                        "serverInfo": {"name": "circle-take", "version": __version__},
                                        "instructions": "A review room for video. put_up_clips shows clips to the director, wait_for_notes returns what they said, mark_done closes a note."}})
        elif method == "ping":
            send({"id": rid, "result": {}})
        elif method == "tools/list":
            send({"id": rid, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            t = threading.Thread(target=tool, args=(rid, params), daemon=True)
            threads.append(t)
            t.start()
        else:
            send({"id": rid, "error": {"code": -32601, "message": "method not found"}})
    deadline = time.time() + 2  # input closed: let quick calls finish, abandon waits
    for t in threads:
        t.join(max(0.0, deadline - time.time()))
    return 0
