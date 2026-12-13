"""Keeps the rules engine loaded inside the sandbox and answers cases dropped in a folder.

A case is written to <dir>/<id>.json; the answer appears as <id>.out (written to .tmp
first, then renamed, so a reader never sees half a file). The case file is deleted
once it is read. Importing PolicyEngine takes about a minute, so this runs once per sandbox.
"""
import json
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from budget import compute  # noqa: E402

QUEUE = sys.argv[1] if len(sys.argv) > 1 else "/tmp/sr/q"
os.makedirs(QUEUE, exist_ok=True)
compute({"state": "OH", "month": "2026-12", "members": [{"id": "a", "age": 30}], "rent_monthly": 500, "heating_cooling": True})
open(os.path.join(QUEUE, "READY"), "w").write(str(os.getpid()))

while True:
    names = sorted(n for n in os.listdir(QUEUE) if n.endswith(".json"))
    if not names:
        time.sleep(0.05)
        continue
    for n in names:
        src = os.path.join(QUEUE, n)
        p = src[:-5] + ".work"
        try:
            os.rename(src, p)  # claim the case; if another worker got it first, skip it
        except FileNotFoundError:
            continue
        try:
            case = json.load(open(p))
            os.remove(p)
            out = {"ok": True, "result": compute(case)}
        except Exception as e:  # the error goes back to the caller, never swallowed
            out = {"ok": False, "error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc()[-1500:]}
            if os.path.exists(p):
                os.remove(p)
        tmp = p[:-5] + ".tmp"
        json.dump(out, open(tmp, "w"))
        os.rename(tmp, p[:-5] + ".out")
