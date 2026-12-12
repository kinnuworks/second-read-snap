"""The engine against published worked examples (evidence Set A) and its refusal to guess.

Source: Missouri Family Support Division, "Manually calculating a SNAP budget" examples
(FY2027 figures; the SUA override in engine/standards.json comes from Example 1).
Run: .venv/bin/python -m unittest tests/test_engine.py
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine"))
from budget import compute  # noqa: E402

MO = {
    "MO1": ({"state": "MO", "month": "2026-12", "rent_monthly": 550, "heating_cooling": True,
             "members": [{"id": "a", "age": 35, "earned_income": [{"amount": 720.02, "frequency": "monthly"}], "other_unearned_monthly": 250},
                         {"id": "b", "age": 33}, {"id": "c", "age": 8}, {"id": "d", "age": 5}]},
            {"allotment": 1023}),
    "MO2": ({"state": "MO", "month": "2026-12", "rent_monthly": 100, "heating_cooling": True, "dependent_care_monthly": 216.65,
             "members": [{"id": "a", "age": 40, "earned_income": [{"amount": 731, "frequency": "monthly"}]},
                         {"id": "b", "age": 45, "disabled": True, "social_security_monthly": 864},
                         {"id": "c", "age": 10}, {"id": "d", "age": 7}, {"id": "e", "age": 3}]},
            {"allotment": 971}),
    "MO3": ({"state": "MO", "month": "2026-12", "rent_monthly": 500, "heating_cooling": True,
             "members": [{"id": "a", "age": 50, "disabled": True, "social_security_monthly": 794, "medical_monthly": 106.92},
                         {"id": "b", "age": 48, "disabled": True, "medical_monthly": 60}]},
            {"allotment": 562, "medical_deduction": 135, "excess_shelter_deduction": 806}),
}


def lines(r):
    return {l["key"]: l["value"] for l in r["lines"]}


class MissouriExamples(unittest.TestCase):
    def test_worked_examples(self):
        for name, (h, want) in MO.items():
            with self.subTest(name):
                L = lines(compute(h))
                for k, v in want.items():
                    self.assertAlmostEqual(L[k], v, delta=1, msg=f"{name} {k}")

    def test_standard_override_is_reported(self):
        r = compute(MO["MO1"][0])
        self.assertTrue(any(s["value"] == 527 for s in r["standards_applied"]))


class WontGuess(unittest.TestCase):
    def test_missing_rent(self):
        h = dict(MO["MO1"][0])
        h.pop("rent_monthly")
        r = compute(h)
        self.assertEqual(r["status"], "missing_facts")
        self.assertTrue(any("rent" in m for m in r["missing"]))

    def test_missing_pay_frequency(self):
        h = {"state": "OH", "month": "2026-12", "rent_monthly": 700, "heating_cooling": True,
             "members": [{"id": "a", "age": 30, "earned_income": [{"amount": 500, "frequency": None}]}]}
        self.assertEqual(compute(h)["status"], "missing_facts")


if __name__ == "__main__":
    unittest.main()
