"""Compute a SNAP budget line by line with the open-source PolicyEngine-US rules.

Input: a household in Second Read's own schema (see HOUSEHOLD_EXAMPLE). Output: the
monthly budget lines, each with its value and the federal rule it comes from. This file
runs inside the sandbox; it never calls a model and never guesses a missing fact.
"""
import json
import sys

# Pay-frequency conversion to a monthly amount, 7 CFR 273.10(c)(2)(i).
FREQ = {"weekly": 4.3, "biweekly": 2.15, "semimonthly": 2.0, "monthly": 1.0}

# Each output line: (key, label, PolicyEngine variable, rule).
LINES = [
    ("earned_income", "Earned income (monthly)", "snap_earned_income", "7 CFR 273.9(b)(1); 273.10(c)(2)(i)"),
    ("unearned_income", "Unearned income (monthly)", "snap_unearned_income", "7 CFR 273.9(b)(2)"),
    ("gross_income", "Gross income", "snap_gross_income", "7 CFR 273.9(b)"),
    ("earned_income_deduction", "20% earned income deduction", "snap_earned_income_deduction", "7 CFR 273.9(d)(2)"),
    ("standard_deduction", "Standard deduction", "snap_standard_deduction", "7 CFR 273.9(d)(1)"),
    ("dependent_care_deduction", "Dependent care deduction", "snap_dependent_care_deduction", "7 CFR 273.9(d)(4)"),
    ("child_support_deduction", "Child support deduction", "snap_child_support_deduction", "7 CFR 273.9(d)(5)"),
    ("medical_deduction", "Excess medical deduction", "snap_excess_medical_expense_deduction", "7 CFR 273.9(d)(3)"),
    ("income_before_shelter", "Income after deductions, before shelter", "snap_net_income_pre_shelter", "7 CFR 273.10(e)(1)(i)"),
    ("utility_allowance", "Utility allowance", "snap_utility_allowance", "7 CFR 273.9(d)(6)(iii)"),
    ("excess_shelter_deduction", "Excess shelter deduction", "snap_excess_shelter_expense_deduction", "7 CFR 273.9(d)(6)(ii)"),
    ("net_income", "Net income", "snap_net_income", "7 CFR 273.10(e)(1)"),
    ("max_allotment", "Maximum allotment", "snap_max_allotment", "7 CFR 273.10(e)(4)"),
    ("expected_contribution", "30% of net income", "snap_expected_contribution", "7 CFR 273.10(e)(2)(ii)(A)"),
    ("allotment", "Monthly allotment", "snap", "7 CFR 273.10(e)(2)"),
]
TESTS = [
    ("gross_income_test", "Gross income test (130% of poverty)", "meets_snap_gross_income_test", "7 CFR 273.9(a)(1)"),
    ("net_income_test", "Net income test (100% of poverty)", "meets_snap_net_income_test", "7 CFR 273.9(a)(2)"),
]

REQUIRED_MEMBER = ("id", "age")
REQUIRED_HOUSEHOLD = ("state", "month", "members", "rent_monthly", "heating_cooling")


def missing_facts(h):
    """Facts the budget needs that the household doesn't give. A missing fact stops the run."""
    # A homeless household gets the flat homeless shelter standard, so rent and utilities aren't needed.
    needed = ("state", "month", "members", "homeless_shelter_costs") if h.get("homeless") else REQUIRED_HOUSEHOLD
    out = [k for k in needed if h.get(k) is None]
    for m in h.get("members") or []:
        out += [f"member {m.get('id', '?')}: {k}" for k in REQUIRED_MEMBER if m.get(k) is None]
        for src in m.get("earned_income") or []:
            if src.get("amount") is None or src.get("frequency") not in FREQ:
                out.append(f"member {m.get('id', '?')}: earned income amount and pay frequency")
    return out


def monthly_earned(member):
    return sum(float(s["amount"]) * FREQ[s["frequency"]] for s in member.get("earned_income") or [])


def situation(h):
    year = h["month"][:4]
    people = {}
    for m in h["members"]:
        p = {
            "age": {year: int(m["age"])},
            "employment_income": {year: round(monthly_earned(m), 2) * 12},
            "is_disabled": {year: bool(m.get("disabled"))},
        }
        ss = float(m.get("social_security_monthly") or 0) * 12
        # USDA counts a member as disabled when they receive a disability benefit (7 CFR 271.2).
        p["social_security"] = {year: ss}
        if m.get("disabled"):
            p["social_security_disability"] = {year: ss}
        if m.get("other_unearned_monthly"):
            p["child_support_received"] = {year: float(m["other_unearned_monthly"]) * 12}
        if m.get("medical_monthly"):
            p["other_medical_expenses"] = {year: float(m["medical_monthly"]) * 12}
        if m.get("child_support_paid_monthly"):
            p["child_support_expense"] = {year: float(m["child_support_paid_monthly"]) * 12}
        people[m["id"]] = p
    ids = list(people)
    head = ids[0]
    rent = float(h.get("rent_monthly") or 0)
    if h.get("homeless") and h.get("homeless_shelter_costs") and rent == 0:
        # 7 CFR 273.9(d)(6)(i): a homeless household that incurs shelter costs may take the flat
        # homeless standard. PolicyEngine grants it only when some housing cost exists, so a
        # nominal $1 stands for "has shelter costs, amount not stated". The standard is flat, so
        # this never changes the result; larger real costs belong in rent_monthly.
        rent = 1.0
    people[head]["rent"] = {year: rent * 12}
    spm = {
        "members": ids,
        "childcare_expenses": {year: float(h.get("dependent_care_monthly") or 0) * 12},
        "has_heating_cooling_expense": {year: bool(h.get("heating_cooling"))},
    }
    if h.get("utility_bills") is not None:
        spm["count_distinct_utility_expenses"] = {year: int(h["utility_bills"])}
    return {
        "people": people,
        "spm_units": {"spm": spm},
        "tax_units": {"tax": {"members": ids}},
        "households": {"hh": {"members": ids, "state_code": {year: h["state"]}, "is_homeless": {year: bool(h.get("homeless"))}}},
        "families": {"fam": {"members": ids}},
        "marital_units": {f"mu{i}": {"members": [p]} for i, p in enumerate(ids)},
    }


def load_standards():
    """State standards published for the budget month that the engine doesn't carry yet."""
    import os
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "standards.json")
    with open(path) as f:
        return json.load(f)


def reform_for(h, standards):
    """Parameter overrides for this state and month, each with its published source."""
    used = []
    changes = {}
    for o in standards.get("overrides", []):
        if o["state"] == h["state"] and o["from"] <= h["month"] + "-01" <= o["to"]:
            changes[o["parameter"]] = {f"{o['from']}.{o['to']}": o["value"]}
            used.append(o)
    return changes, used


def compute(h):
    gaps = missing_facts(h)
    if gaps:
        return {"status": "missing_facts", "missing": gaps}
    from policyengine_us import Simulation
    from policyengine_core.reforms import Reform
    import importlib.metadata as md

    changes, used = reform_for(h, load_standards())
    reform = Reform.from_dict(changes, country_id="us") if changes else None
    sim = Simulation(situation=situation(h), reform=reform)
    month = h["month"]
    lines = []
    for key, label, var, rule in LINES:
        v = float(sim.calculate(var, month)[0])
        lines.append({"key": key, "label": label, "value": round(v, 2), "rule": rule, "variable": var})
    tests = []
    for key, label, var, rule in TESTS:
        tests.append({"key": key, "label": label, "pass": bool(sim.calculate(var, month)[0]), "rule": rule})
    return {
        "status": "ok",
        "month": month,
        "state": h["state"],
        "engine": {"name": "policyengine-us", "version": md.version("policyengine-us")},
        "standards_applied": used,
        "conversion": "weekly x4.3, biweekly x2.15, semimonthly x2 (7 CFR 273.10(c)(2)(i))",
        "lines": lines,
        "tests": tests,
    }


if __name__ == "__main__":
    print(json.dumps(compute(json.load(sys.stdin))))
