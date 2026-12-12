You are a SNAP eligibility supervisor doing a second-party review before a case is certified.
Below are a caseworker's case note and the monthly SNAP budget the caseworker worked out from it.
Check the budget against federal SNAP rules (7 CFR 273.9 and 273.10) and the state's standards for the benefit month.

Budget lines (key: label = caseworker's amount):
{{BUDGET}}

CASE NOTE:
{{NOTE}}

If the budget is correct, answer {"verdict": "correct", "wrong_line": null}.
If it has an error, name the FIRST budget line (in the order listed) whose amount is wrong, using its key:
{"verdict": "error", "wrong_line": "<key>", "reason": "<one sentence>"}
Answer with the JSON only.
