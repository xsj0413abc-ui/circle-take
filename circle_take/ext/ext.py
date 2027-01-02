"""Extension point: new endpoints register here. The main server only plays clips and takes notes, so a broken extension never affects those.

One feature per file, each with register(app):

    def register(app):
        @app.get("api/clip")
        def clip(req):                      # req.query req.tail req.body req.json
            return {"fps": 24}              # or (404, {...}), or Raw(bytes, "image/jpeg")
        app.can["clip"] = True"""
import json
import re
import shutil
import subprocess
import sys
import threading
import traceback
from pathlib import Path
from urllib.parse import parse_qsl, unquote

PARTS = ("clipinfo", "frames", "rounds", "lineup", "shots")


class Raw:
    def __init__(self, data, ctype="application/octet-stream", code=200):
        self.data, self.ctype, self.code = data, ctype, code


class Req:
    def __init__(self, path, tail, query, body=b"", ctype=""):
        self.path, self.tail, self.body, self.ctype = path, tail, body, ctype
        self.query = dict(parse_qsl(query, keep_blank_values=True))

    @property
    def json(self):
        v = json.loads(self.body.decode("utf-8"))
        if not isinstance(v, dict):
            raise ValueError("object_required")
        return v


class App:
    def __init__(self, base, parts=PARTS):
        self.base = Path(base).resolve()
        self.store = self.base / ".circle-take"          # Everything the machine writes goes here; the page can read it
        self.gets, self.posts, self.after, self.can = {}, {}, [], {}
        self.lock = threading.Lock()
        for name in parts:
            try:
                __import__("circle_take.ext." + name, fromlist=["register"]).register(self)
            except ImportError:
                pass
            except Exception:
                traceback.print_exc(file=sys.stderr)

        @self.get("api/can")
        def can(_):
            return self.can

    # ---- Registering endpoints ----
    def get(self, path):
        return lambda fn: self.gets.__setitem__(path, fn) or fn

    def post(self, path, limit=2_000_000, kinds=("application/json",)):
        return lambda fn: self.posts.__setitem__(path, (fn, limit, kinds)) or fn

    def on_submit(self, fn):
        """Call fn(record) in the background after a submission is on disk."""
        self.after.append(fn)
        return fn

    # ---- Helpers ----
    def file(self, src):
        """A relative path from the page -> a real file. Refused if it leaves the folder, links out, or is missing."""
        if not isinstance(src, str) or not src or "\0" in src or re.match(r"^[a-z][a-z0-9+.-]*:", src, re.I):
            raise ValueError("bad_src")
        p = (self.base / unquote(src.split("?")[0].split("#")[0]).lstrip("/")).resolve()
        if self.base not in p.parents or not p.is_file():
            raise ValueError("bad_src")
        return p

    def rel(self, p):
        return Path(p).resolve().relative_to(self.base).as_posix()

    @staticmethod
    def crew(v):
        if v in (None, "", "main"):
            return ""
        if not isinstance(v, str) or not re.fullmatch(r"[a-z][a-z0-9_-]{0,31}", v):
            raise ValueError("bad_crew")
        return v

    def keep(self, src, dst):
        """Keep a backup. Copy-on-write on Apple filesystems, a plain copy elsewhere."""
        dst.parent.mkdir(parents=True, exist_ok=True)
        if sys.platform == "darwin" and subprocess.run(["/bin/cp", "-c", str(src), str(dst)], capture_output=True).returncode == 0:
            return dst
        shutil.copyfile(src, dst)
        return dst

    # ---- Called by the main server ----
    def find(self, table, rel):
        if rel in table:
            return table[rel], ""
        for k in sorted((k for k in table if k.endswith("/")), key=len, reverse=True):
            if rel.startswith(k):
                return table[k], rel[len(k):]
        return None, ""

    def run(self, fn, req):
        try:
            out = fn(req)
        except (ValueError, KeyError, TypeError) as e:
            out = (400, {"ok": False, "error": str(e)[:200] or type(e).__name__})
        except FileNotFoundError:
            out = (404, {"ok": False, "error": "not_found"})
        except Exception as e:
            traceback.print_exc(file=sys.stderr)
            out = (500, {"ok": False, "error": type(e).__name__})
        if isinstance(out, Raw):
            return out
        code, payload = out if isinstance(out, tuple) else (200, out)
        return Raw(json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8", code)

    def do_get(self, rel, query):
        fn, tail = self.find(self.gets, rel)
        return fn and self.run(fn, Req(rel, tail, query))

    def submitted(self, record):
        def go():
            for fn in self.after:
                try:
                    fn(record)
                except Exception:
                    traceback.print_exc(file=sys.stderr)
        if self.after:
            threading.Thread(target=go, daemon=True).start()
