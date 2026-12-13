"""Seeded SNAP cases for Second Read's evaluation and demo samples.

Each case has a household, a plain case note written from it, and a caseworker budget.
The caseworker budget is worked out the way a person does it by hand (the Missouri
"manually calculating a SNAP budget" steps), using the state's figures from the engine.
In error cases one common mistake is made at one step and carried through every later
line, as it would be on paper. Error types follow the FNS QC categories with the most
dollars in error: wages and salaries, and shelter and utilities.

Run: python evidence/generate.py --seeds 1000-1199 --out evidence/cases-test.json
"""
import argparse
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine"))
from budget import compute  # noqa: E402

STATES = ["OH", "MO", "TX", "GA", "IL", "NY", "CA", "PA", "MI", "FL"]
FREQ = {"weekly": 4.3, "biweekly": 2.15, "semimonthly": 2.0, "monthly": 1.0}
NAMES = ["Maria", "James", "Aisha", "Luis", "Keisha", "Tom", "Mei", "Darnell", "Rosa", "Sam", "Fatima", "Joe"]
KIDS = ["Ava", "Leo", "Mia", "Eli", "Zoe", "Max", "Ana", "Ben"]

ERRORS = [
    "biweekly_x2",            # biweekly pay converted x2 instead of x2.15
    "weekly_x4",              # weekly pay converted x4 instead of x4.3
    "eid_omitted",            # 20% earned income deduction left out
    "std_wrong_size",         # standard deduction for the wrong household size
    "sua_basic",              # heating/cooling household given no utility allowance
    "dependent_care_omitted", # dependent care deduction left out
    "shelter_capped_ed",      # shelter cap applied to an elderly/disabled household
    "income_source_left_out", # a second job or benefit left out of gross income
    "child_support_not_deducted",  # court-ordered child support paid, not deducted
]

# Which line the planted error first changes.
ERROR_LINE = {
    "biweekly_x2": "earned_income",
    "weekly_x4": "earned_income",
    "eid_omitted": "earned_income_deduction",
    "std_wrong_size": "standard_deduction",
    "sua_basic": "utility_allowance",
    "dependent_care_omitted": "dependent_care_deduction",
    "shelter_capped_ed": "excess_shelter_deduction",
    "income_source_left_out": "earned_income",
    "child_support_not_deducted": "child_support_deduction",
}


def household(rng, month):
    size = rng.choice([1, 2, 2, 3, 3, 3, 4, 4, 5, 6])
    ed = rng.random() < 0.25
    adults = 1 if size == 1 or rng.random() < 0.6 else 2
    members = []
    # Distinct first names, so the case note always says whose income is whose.
    adult_names = rng.sample(NAMES, 2)
    kid_names = rng.sample(KIDS, 5)
    for i in range(size):
        if i < adults:
            age = rng.randint(62, 80) if (ed and i == 0 and rng.random() < 0.5) else rng.randint(21, 58)
            m = {"id": adult_names[i] + ("" if i == 0 else f"_{i}"), "age": age}
            if ed and i == 0 and age < 60:
                m["disabled"] = True
                m["social_security_monthly"] = rng.choice([780, 943, 1120, 1290])
            elif age >= 62 and rng.random() < 0.8:
                m["social_security_monthly"] = rng.choice([910, 1040, 1210])
            if age < 62 and not m.get("disabled") or rng.random() < 0.2:
                freq = rng.choice(["weekly", "biweekly", "biweekly", "semimonthly", "monthly"])
                per = {"weekly": (180, 520), "biweekly": (380, 1100), "semimonthly": (400, 1150), "monthly": (800, 2300)}[freq]
                m["earned_income"] = [{"amount": round(rng.uniform(*per), 2), "frequency": freq}]
                if rng.random() < 0.12:
                    m["child_support_paid_monthly"] = rng.choice([150, 225, 300, 410])
                if rng.random() < 0.15:
                    m["earned_income"].append({"amount": round(rng.uniform(120, 300), 2), "frequency": "weekly"})
            if m.get("disabled") or age >= 60:
                if rng.random() < 0.6:
                    m["medical_monthly"] = rng.choice([60, 95, 140, 220])
        else:
            m = {"id": kid_names[i - adults] + f"_{i}", "age": rng.randint(0, 16)}
        members.append(m)
    kids_young = any(m["age"] < 13 for m in members[adults:])
    return {
        "state": rng.choice(STATES),
        "month": month,
        "members": members,
        "rent_monthly": rng.choice([450, 600, 725, 850, 950, 1100, 1300]),
        "heating_cooling": rng.random() < 0.7,
        "utility_bills": rng.choice([1, 2]),
        "dependent_care_monthly": rng.choice([0, 0, 250, 400, 600]) if kids_young and adults == 1 else 0,
    }


def note(h):
    """A plain case note written from the household facts (template, no model)."""
    head = h["members"][0]
    parts = [f"Recert interview for {head['id'].split('_')[0]}, {head['age']}, in {h['state']}, benefit month {h['month']}."]
    others = h["members"][1:]
    if others:
        parts.append("Household also includes " + ", ".join(f"{m['id'].split('_')[0]} ({m['age']})" for m in others) + ".")
    for m in h["members"]:
        name = m["id"].split("_")[0]
        for src in m.get("earned_income") or []:
            parts.append(f"{name} is paid {src['frequency']}, gross ${src['amount']:.2f} per paycheck.")
        if m.get("social_security_monthly"):
            kind = "SSDI" if m.get("disabled") else "Social Security"
            parts.append(f"{name} gets {kind} of ${m['social_security_monthly']:.2f} a month.")
        if m.get("disabled"):
            parts.append(f"{name} is disabled.")
        if m.get("child_support_paid_monthly"):
            parts.append(f"{name} pays court-ordered child support of ${m['child_support_paid_monthly']:.2f} a month for a child outside the home.")
        if m.get("medical_monthly"):
            parts.append(f"{name} pays ${m['medical_monthly']:.2f} a month out of pocket for prescriptions and copays.")
    parts.append(f"Rent is ${h['rent_monthly']:.2f} a month.")
    parts.append("They pay their own heating bill." if h["heating_cooling"] else f"Heat is included in rent; they pay {h['utility_bills']} other utility bill(s) (water, phone).")
    if h.get("dependent_care_monthly"):
        parts.append(f"Child care costs ${h['dependent_care_monthly']:.2f} a month so the parent can work.")
    return " ".join(parts)


def by_hand(h, figures, error=None):
    """The caseworker's budget, step by step as on paper, with one optional mistake."""
    earned = 0.0
    for i, m in enumerate(h["members"]):
        for j, src in enumerate(m.get("earned_income") or []):
            factor = FREQ[src["frequency"]]
            if error == "biweekly_x2" and src["frequency"] == "biweekly":
                factor = 2.0
            if error == "weekly_x4" and src["frequency"] == "weekly":
                factor = 4.0
            if error == "income_source_left_out" and j == 1:
                continue
            earned += src["amount"] * factor
    earned = round(earned, 2)
    unearned = sum(float(m.get("social_security_monthly") or 0) + float(m.get("other_unearned_monthly") or 0) for m in h["members"])
    gross = round(earned + unearned, 2)
    eid = 0.0 if error == "eid_omitted" else round(earned * 0.2, 2)
    std = figures["std_wrong"] if error == "std_wrong_size" else figures["standard_deduction"]
    dc = 0.0 if error == "dependent_care_omitted" else float(h.get("dependent_care_monthly") or 0)
    cs = 0.0 if error == "child_support_not_deducted" else figures["child_support_deduction"]
    med = figures["medical_deduction"]
    adj = max(gross - eid - std - dc - cs - med, 0)
    sua = 0.0 if error == "sua_basic" else figures["utility_allowance"]
    possible = max(float(h["rent_monthly"]) + sua - adj / 2, 0)
    capped = (not figures["elderly_disabled"]) or error == "shelter_capped_ed"
    excess = min(possible, figures["shelter_cap"]) if capped else possible
    net = max(round(adj - excess), 0)
    allot = max(figures["max_allotment"] - math.ceil(0.3 * net), 0)
    if allot < figures["min_allotment"] and allot > 0 and len(h["members"]) <= 2:
        allot = figures["min_allotment"]
    return {
        "earned_income": earned,
        "unearned_income": round(unearned, 2),
        "gross_income": gross,
        "earned_income_deduction": eid,
        "standard_deduction": std,
        "dependent_care_deduction": dc,
        "child_support_deduction": cs,
        "medical_deduction": med,
        "utility_allowance": sua,
        "excess_shelter_deduction": round(excess, 2),
        "net_income": float(net),
        "allotment": float(allot),
    }


_SYSTEM = None


def figures_for(h, engine):
    """The state's figures for this household, read from the engine's own lines."""
    global _SYSTEM
    if _SYSTEM is None:
        from policyengine_us import CountryTaxBenefitSystem
        _SYSTEM = CountryTaxBenefitSystem()
    p = _SYSTEM.parameters(h["month"] + "-01").gov.usda.snap
    L = {l["key"]: l["value"] for l in engine["lines"]}
    size = len(h["members"])
    ed = any(m.get("disabled") or (m.get("age") or 0) >= 60 for m in h["members"])
    other = h.copy()
    other["members"] = h["members"] + [{"id": "x", "age": 30}] if size < 6 else h["members"][:-1]
    alt = {l["key"]: l["value"] for l in compute(other)["lines"]}
    cap = float(p.income.deductions.excess_shelter_expense.cap["CONTIGUOUS_US"]) if hasattr(p.income.deductions.excess_shelter_expense.cap, "__getitem__") else float(p.income.deductions.excess_shelter_expense.cap)
    return {
        "standard_deduction": L["standard_deduction"],
        "std_wrong": alt["standard_deduction"],
        "medical_deduction": L["medical_deduction"],
        "child_support_deduction": L["child_support_deduction"],
        "utility_allowance": L["utility_allowance"],
        "max_allotment": L["max_allotment"],
        "shelter_cap": cap,
        "min_allotment": 24.0,
        "elderly_disabled": ed,
    }


def applicable(error, h, figures):
    m_src = [s for m in h["members"] for s in (m.get("earned_income") or [])]
    if error == "biweekly_x2":
        return any(s["frequency"] == "biweekly" for s in m_src)
    if error == "weekly_x4":
        return any(s["frequency"] == "weekly" for s in m_src)
    if error in ("eid_omitted",):
        return bool(m_src)
    if error == "income_source_left_out":
        return any(len(m.get("earned_income") or []) > 1 for m in h["members"])
    if error == "std_wrong_size":
        return figures["std_wrong"] != figures["standard_deduction"]
    if error == "sua_basic":
        return h["heating_cooling"] and figures["utility_allowance"] > 0
    if error == "dependent_care_omitted":
        return bool(h.get("dependent_care_monthly"))
    if error == "shelter_capped_ed":
        return figures["elderly_disabled"]
    if error == "child_support_not_deducted":
        return figures["child_support_deduction"] > 0
    return False


def make(seed, month="2026-12"):
    """One case per seed. Every fourth seed is a correct budget (50 of the 200 test seeds)."""
    rng = random.Random(seed)
    want_error = seed % 4 != 0
    for _ in range(50):
        h = household(rng, month)
        eng = compute(h)
        fig = figures_for(h, eng)
        clean = by_hand(h, fig)
        L = {l["key"]: l["value"] for l in eng["lines"]}
        # Keep a case only when the by-hand steps reproduce the engine with no error,
        # so every difference in an error case comes from the planted mistake.
        if any(abs(clean[k] - L[k]) > 1 for k in clean):
            continue
        if not want_error:
            return {"seed": seed, "household": h, "note": note(h), "worker": clean, "error": None, "engine_allotment": L["allotment"], "engine": eng}
        options = [e for e in ERRORS if applicable(e, h, fig)]
        rng.shuffle(options)
        for e in options:
            w = by_hand(h, fig, e)
            if abs(w["allotment"] - clean["allotment"]) > 1 or abs(w[ERROR_LINE[e]] - clean[ERROR_LINE[e]]) > 1:
                return {"seed": seed, "household": h, "note": note(h), "worker": w, "error": {"type": e, "line": ERROR_LINE[e]}, "engine_allotment": L["allotment"], "engine": eng}
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", required=True, help="first-last, e.g. 1000-1199")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    lo, hi = (int(x) for x in a.seeds.split("-"))
    cases, skipped = [], []
    for s in range(lo, hi + 1):
        c = make(s)
        (cases.append(c) if c else skipped.append(s))
    with open(a.out, "w") as f:
        json.dump({"seeds": a.seeds, "cases": cases, "skipped_seeds": skipped}, f, indent=1)
    errs = sum(1 for c in cases if c["error"])
    print(f"{len(cases)} cases ({errs} with a planted error, {len(cases) - errs} clean), {len(skipped)} seeds skipped -> {a.out}")


if __name__ == "__main__":
    main()
