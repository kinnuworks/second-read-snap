"""Builds src/lib/replay.json for the replay screen from the recorded evaluation files.

Every number on that screen comes from evidence/results-*/summary.json; the live replay
uses cases from the second held-out slice (seeds 2000-2199).
Run: python3 -I evidence/make_replay.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")


def summary(name):
    return json.load(open(os.path.join(HERE, name, "summary.json")))


runs = [
    {"id": "test", "title": "First held-out run (seeds 1000-1199)", "commit": "ed4f405",
     "note": "Found two bugs: separately listed paychecks were averaged, and rate limits weren't retried. Fixed afterwards; these seeds are no longer held out.",
     "summary": summary("results-test")},
    {"id": "test2", "title": "Second held-out run, after the fixes (seeds 2000-2199)", "commit": "acd8c98",
     "note": "Slice generated and committed (0dd4ace) before it was run.",
     "summary": summary("results-test2")},
]
cases = json.load(open(os.path.join(HERE, "cases-test2.json")))["cases"]
live = [{"seed": c["seed"], "state": c["household"]["state"], "size": len(c["household"]["members"]),
         "note": c["note"], "worker": c["worker"], "error": c["error"]} for c in cases[:40]]
json.dump({"runs": runs, "cases": live}, open(os.path.join(ROOT, "src", "lib", "replay.json"), "w"), indent=1)
print(len(live), "live cases")
