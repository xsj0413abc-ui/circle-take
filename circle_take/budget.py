"""Scene credit caps locked to the reference files the owner approved.

It stops an agent that forgets or guesses. It is not a sandbox: an agent with
full shell access can still call a provider directly or edit the state file.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from . import library, notes
from .library import STORE

GUARD = r"\b(generate[-_]video|generate[-_]image|render[-_]shot|submit[-_]clip|fal[-_]run|i2v|t2v)\b"
GATE = r"^\s*(?:(?:do|then|else|time)\s+|\w+=\S*\s+)*(?:\S*(?:python[\d.]*|py)(?:\.exe)?\"?\s+(?:-\S+\s+)*?-m\s+circle_take|\S*circle-take)\s+budget\s+"

APPROVE = r"circle[-_]take[\"']?\s+budget\s+approve-"
STORE_FILE = r"(?s)\.circle-take\b.*?\bbudget\.(?:json|lock|tmp)\b"
NESTED = r"\$\(([^()]*)\)|`([^`]*)`"
PART = r"""(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^;\n|&'"\\])+"""


class GateBlocked(Exception):
    pass


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fingerprint(paths, base):
    out = {}
    for raw in sorted(set(paths)):
        given = Path(raw).expanduser()
        p = (given if given.is_absolute() or given.is_file() else base / given).resolve()
        if not p.is_file():
            raise GateBlocked("Reference file missing: %s" % raw)
        out[p.relative_to(base).as_posix() if base in p.parents else str(p)] = sha(p)
    return out


def load(path):
    if not path.is_file():
        return {"scenes": {}, "ledger": []}
    try:
        state = json.loads(path.read_text("utf-8"))
        state["scenes"], state["ledger"]
        return state
    except (ValueError, KeyError, TypeError):
        raise GateBlocked("Budget store is unreadable, nothing charged: %s. The owner should move it aside and approve again." % path) from None


@contextlib.contextmanager
def state_of(film):
    """One writer at a time on every OS. Saves only if the block finishes."""
    store = film / STORE
    store.mkdir(exist_ok=True)
    lock, path = store / "budget.lock", store / "budget.json"
    for _ in range(400):
        try:
            os.close(os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except (FileExistsError, PermissionError):
            with contextlib.suppress(OSError):
                if time.time() - lock.stat().st_mtime > 15:
                    lock.unlink()
                    continue
            time.sleep(0.025)
    else:
        raise GateBlocked("Budget store is busy: %s" % lock)
    try:
        state = load(path)
        yield state
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False), "utf-8")
        os.replace(tmp, path)
    finally:
        with contextlib.suppress(OSError):
            lock.unlink()


def unseen(film, files):
    """What the owner should know before typing yes. Silent if they don't use the room."""
    marks, (shown, _) = fingerprint(files, film), library.history(notes.load(film)["submissions"])
    out = []
    for rel in marks if shown else ():
        if rel not in shown:
            out.append("You haven't sent notes on %s yet." % rel)
        elif shown[rel][1] not in (None, library.Item(film, film / rel).stamp):
            out.append("%s changed after you last sent notes on it." % rel)
    return out


def log(state, scene, event, credits, detail):
    state["ledger"].append({"at": now_iso(), "scene": scene, "event": event, "credits": credits, "detail": detail[:300]})


def positive(name, n):
    if not (math.isfinite(n) and n > 0):
        raise GateBlocked("%s must be a finite number above 0." % name)
    return float(n)


def approve_visual(film, scene, files):
    marks = fingerprint(files, film)
    with state_of(film) as s:
        s["scenes"].setdefault(scene, {"spent": 0}).update(visual=True, budget=False, files=marks)
        log(s, scene, "visual_only", 0, "%d file(s)" % len(marks))
    return "[%s] Look approved. 0 credits unlocked." % scene


def approve_budget(film, scene, cap, files, no_refs=False):
    cap = positive("Cap", cap)
    if not files and not no_refs:
        raise GateBlocked("Name the approved reference files with --files, or say --no-refs for text-only shots.")
    marks = fingerprint(files, film)
    with state_of(film) as s:
        cur = s["scenes"].setdefault(scene, {"spent": 0})
        if cap < cur["spent"]:
            raise GateBlocked("[%s] Cap %g is below the %g already spent." % (scene, cap, cur["spent"]))
        cur.update(visual=True, budget=True, cap=cap, files=marks)
        log(s, scene, "budget_cap", cap, "%d reference file(s) locked" % len(marks))
    return "[%s] Up to %g credits in total, locked to %d reference file(s)." % (scene, cap, len(marks))


def reserve(film, scene, cost, cmd):
    cost = positive("Cost", cost)
    with state_of(film) as s:
        cur = s["scenes"].get(scene)
        if not cur:
            raise GateBlocked("[%s] Nothing approved yet. Show the frames to the owner first." % scene)
        if not cur.get("budget"):
            raise GateBlocked("[%s] The look passed, but NO credits were approved." % scene)
        for rel, want in cur["files"].items():
            p = film / rel
            if not p.is_file():
                raise GateBlocked("[%s] Approved reference is missing: %s" % (scene, rel))
            if sha(p) != want:
                raise GateBlocked("[%s] '%s' changed after approval. Show it again." % (scene, rel))
        if cur["spent"] + cost > cur["cap"] + 1e-9:
            raise GateBlocked("[%s] Cap exceeded: cap=%g spent=%g requested=%g." % (scene, cur["cap"], cur["spent"], cost))
        cur["spent"] = round(cur["spent"] + cost, 4)
        log(s, scene, "spend", -cost, "arguments omitted")


def spend(film, scene, cost, cmd):
    if not cmd:
        raise GateBlocked("Put the generation command after `--`.")
    exe = shutil.which(cmd[0])  # also finds .cmd/.bat shims on Windows
    if not exe:
        raise GateBlocked("Command not found, nothing charged: %s" % cmd[0])
    reserve(film, scene, cost, cmd)
    code = subprocess.call([exe] + cmd[1:])
    if code:
        print("Command exited %d. The %g credits stay counted, because the provider may have charged." % (code, cost), file=sys.stderr)
    return code


AGENT_ENV_KEYS = ("CLAUDECODE", "CODEX_CI", "CODEX_SANDBOX", "ANTIGRAVITY_AGENT", "CURSOR_AGENT", "GEMINI_CLI")


def owner_confirms(*lines):
    """Approvals need a person at a terminal. Agent shells (even PTY-backed ones) cannot approve."""
    agent_pty = any(os.environ.get(k) for k in AGENT_ENV_KEYS) or os.environ.get("TERM") == "dumb"
    if not (sys.stdin.isatty() and sys.stderr.isatty()) or agent_pty:
        raise GateBlocked("Only the owner can approve. Ask them to run this in their own terminal window.")
    print("\n".join(lines) + "\nType yes to approve: ", end="", file=sys.stderr, flush=True)
    if sys.stdin.readline().strip().lower() != "yes":
        raise GateBlocked("Not approved.")


def commands_in(text):
    """Each simple command in a shell line. Separators inside quotes don't split; $(...) and backticks do."""
    text, inner = re.sub(r"\\\r?\n", " ", text), []
    while re.search(NESTED, text):
        text = re.sub(NESTED, lambda m: inner.append(m.group(1) or m.group(2) or "") or "_", text)
    return [part for piece in inner + [text] for part in re.findall(PART, piece)]


def hook_reason(payload, guard):
    """Why Claude Code should refuse this tool call, or None."""
    given = payload.get("tool_input") or {}
    if payload.get("tool_name") in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        return "Only the owner changes approvals." if re.search(r"\.circle-take[\\/]+budget\.", str(given.get("file_path") or "")) else None
    if payload.get("tool_name") != "Bash":
        return None
    text = str(given.get("command") or "")
    if re.search(APPROVE, re.sub(r"\\\r?\n", " ", text)) or re.search(STORE_FILE, text):
        return "Only the owner approves. Ask them to run the approve command in their own terminal window."
    for part in commands_in(text):
        if re.search(guard, part) and not re.search(GATE + r"spend\s", part):
            return "Paid generation must run through `circle-take budget spend FILM --scene ID --cost N -- COMMAND`."
    return None


def hook(guard):
    try:
        reason = hook_reason(json.load(sys.stdin), guard)
    except (ValueError, AttributeError, re.error) as exc:
        print("budget hook could not read the call: %s" % exc, file=sys.stderr)
        return 2  # fail closed
    if reason:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason}}))
    return 0


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        with contextlib.suppress(AttributeError, ValueError):
            stream.reconfigure(encoding="utf-8", errors="replace")
    argv, cmd = list(sys.argv[1:] if argv is None else argv), []
    if "--" in argv:
        cut = argv.index("--")
        argv, cmd = argv[:cut], argv[cut + 1:]
    p = argparse.ArgumentParser(prog="circle-take budget", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="action", required=True)
    for name in ("approve-visual", "approve-budget", "spend", "status"):
        q = sub.add_parser(name)
        q.add_argument("film_dir")
        if name != "status":
            q.add_argument("--scene", required=True)
        if name.startswith("approve"):
            q.add_argument("--files", nargs="*", default=[])
        if name == "approve-budget":
            q.add_argument("--cap", type=float, required=True)
            q.add_argument("--no-refs", action="store_true")
        if name == "spend":
            q.add_argument("--cost", type=float, required=True)
    q = sub.add_parser("hook", help="Claude Code PreToolUse hook (reads JSON on stdin)")
    q.add_argument("--match", default=GUARD, help="regex for your own paid commands")
    a = p.parse_args(argv)
    if a.action == "hook":
        return hook(a.match)
    film = Path(a.film_dir).expanduser().resolve()
    try:
        if not film.is_dir():
            raise GateBlocked("Not a folder: %s" % film)
        if a.action == "approve-visual":
            owner_confirms("[%s] Approve the look only, 0 credits." % a.scene, *unseen(film, a.files))
            print(approve_visual(film, a.scene, a.files))
        elif a.action == "approve-budget":
            owner_confirms("[%s] Approve up to %g credits in total for %s" % (a.scene, a.cap, ", ".join(a.files) or "no reference files"),
                           *unseen(film, a.files))
            print(approve_budget(film, a.scene, a.cap, a.files, a.no_refs))
        elif a.action == "spend":
            return spend(film, a.scene, a.cost, cmd)
        else:
            print(json.dumps(load(film / STORE / "budget.json"), indent=2, ensure_ascii=False))
    except GateBlocked as err:
        print("BLOCKED: %s" % err, file=sys.stderr)
        return 2
    return 0
