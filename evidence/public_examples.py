"""Runs the engine on the Missouri FSD manual's worked SNAP budgets (Examples 1-4) and writes every
line it was checked on, the manual's figure and ours, to evidence/results-public/missouri.json.

Rerun: .venv/bin/python -I evidence/public_examples.py
"""
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "engine"))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from budget import compute  # noqa: E402
from test_engine import MO, lines  # noqa: E402

rows = []
for name, (h, want) in MO.items():
    got = lines(compute(h))
    for k, v in want.items():
        rows.append({"example": name, "line": k, "manual": v, "engine": got[k], "within_1": abs(got[k] - v) <= 1})
allot = [r for r in rows if r["line"] == "allotment"]
out = {
    "source": "Missouri Family Support Division, Manually calculating a SNAP budget, Examples 1-4 (FY2027 figures)",
    "allotments_exact": sum(r["manual"] == r["engine"] for r in allot),
    "allotments": len(allot),
    "lines_within_1": sum(r["within_1"] for r in rows),
    "lines": len(rows),
    "rows": rows,
}
path = os.path.join(ROOT, "evidence", "results-public", "missouri.json")
with open(path, "w") as f:
    json.dump(out, f, indent=2)
print(f"allotments exact: {out['allotments_exact']} of {out['allotments']}; lines within $1: {out['lines_within_1']} of {out['lines']}")
