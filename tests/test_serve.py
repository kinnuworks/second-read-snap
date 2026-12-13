"""Two engine workers on one queue answer every case exactly once (the cold-start race).
Run: .venv/bin/python -I tests/test_serve.py
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SERVE = os.path.join(HERE, "..", "engine", "serve.py")
CASE = {"state": "OH", "month": "2026-12", "rent_monthly": 700, "heating_cooling": True,
        "members": [{"id": "a", "age": 30, "earned_income": [{"amount": 600, "frequency": "biweekly"}]}]}


class TwoWorkers(unittest.TestCase):
    def test_every_case_answered_once(self):
        q = tempfile.mkdtemp()
        procs = [subprocess.Popen([sys.executable, "-I", SERVE, q]) for _ in range(2)]
        try:
            # Wait until both workers have loaded the engine, then drop every case at once,
            # so both see the same files in the same poll (what happened at cold start).
            t = time.time()
            while not os.path.exists(os.path.join(q, "READY")) and time.time() - t < 300:
                time.sleep(0.2)
            time.sleep(20)
            for i in range(20):
                json.dump(CASE, open(os.path.join(q, f"c{i}.in"), "w"))
            for i in range(20):
                p = os.path.join(q, f"c{i}")
                os.rename(p + ".in", p + ".json")
            deadline = time.time() + 300
            while time.time() < deadline and sum(n.endswith(".out") for n in os.listdir(q)) < 20:
                time.sleep(0.2)
            outs = [json.load(open(os.path.join(q, f"c{i}.out"))) for i in range(20)]
            self.assertTrue(all(o["ok"] for o in outs), [o.get("error") for o in outs if not o["ok"]])
            self.assertEqual([n for n in os.listdir(q) if n.endswith((".json", ".work"))], [])
        finally:
            for pr in procs:
                pr.kill()


if __name__ == "__main__":
    unittest.main()
