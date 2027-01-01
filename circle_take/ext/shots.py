""
import json
import re
import subprocess
import threading

from .lineup import EYE, MAKE, eye, level, look, sign, tool

VER = 1


def by_ffmpeg(p, tell):
    t = subprocess.run([tool("ffmpeg"), "-v", "info", "-threads", "4", "-i", str(p), "-an", "-vf", "scale=160:-2,select='gt(scene,0.4)',showinfo", "-f", "null", "-"], capture_output=True, text=True, timeout=600).stderr
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", t)
    if not d:
        return tell({"end": True, "ok": False})
    for x in re.findall(r"pts_time:([\d.]+)", t):
        tell({"a": float(x)})
    tell({"end": True, "ok": True, "dur": int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3])})


def register(app):
    if not (tool("ffmpeg") or level() and (EYE.exists() or MAKE.exists())):
        return
    root, now, turn = app.store / "cuts", {}, threading.Lock()

    def work(p, k, d):
        fin = {}

        def tell(m):
            if m.get("a", 0) > .3:
                d["cuts"].append(round(m["a"], 3))
            if m.get("end"):
                fin.update(m)
        try:
            with turn:
                if eye():
                    look([{"i": 0, "src": str(p), "kind": "cuts"}], tell)
                else:
                    by_ffmpeg(p, tell)
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        if not fin.get("ok"):
            d["cuts"], d["state"] = [], "failed"
            return
        d["dur"] = fin["dur"]
        d["cuts"] = sorted(c for c in set(d["cuts"]) if c < d["dur"] - .3)
        d["state"] = "done"
        root.mkdir(parents=True, exist_ok=True)
        f = root / (k + ".json")
        f.with_suffix(".tmp").write_text(json.dumps(d), encoding="utf-8")
        f.with_suffix(".tmp").replace(f)

    @app.get("api/shots")
    def shots(req):
        p = app.file(req.query.get("src", ""))
        k = "%d-%s" % (VER, sign(p))
        with app.lock:
            d = now.get(k)
            if not d:
                try:
                    d = json.loads((root / (k + ".json")).read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    d = {"state": "working", "cuts": [], "dur": 0}
                    threading.Thread(target=work, args=(p, k, d), daemon=True).start()
                now[k] = d
            return dict(d, cuts=list(d["cuts"]))

    app.can["shots"] = True

