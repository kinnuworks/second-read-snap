"""Pick the demo sample cases from the building slice (never the test slice)."""
import json
import sys

src, out = sys.argv[1], sys.argv[2]
want = sys.argv[3].split(",")  # seeds in display order
cases = {str(c["seed"]): c for c in json.load(open(src))["cases"]}
TITLES = {
    "biweekly_x2": "Biweekly pay converted ×2",
    "weekly_x4": "Weekly pay converted ×4",
    "eid_omitted": "Earned income deduction left out",
    "std_wrong_size": "Wrong standard deduction",
    "sua_basic": "Utility allowance left out",
    "dependent_care_omitted": "Child care deduction left out",
    "shelter_capped_ed": "Shelter cap on a disabled household",
    "income_source_left_out": "Second job left out",
}
samples = []
for s in want:
    c = cases[s]
    h = c["household"]
    who = f"{len(h['members'])}-person household, {h['state']}"
    title = f"{who}: {TITLES[c['error']['type']]}" if c["error"] else f"{who}: correct budget"
    samples.append({"id": f"case-{s}", "title": title, "note": c["note"], "worker": c["worker"]})
samples.append({
    "id": "missing-rent",
    "title": "Note with no rent amount (won't guess)",
    "note": "Recert interview for Dana, 41, in OH, benefit month 2026-12. Household also includes Kai (9). Dana is paid biweekly, gross $780.00 per paycheck. They rent an apartment and pay their own heating bill.",
    "worker": {"earned_income": 1677.0, "gross_income": 1677.0, "earned_income_deduction": 335.4, "standard_deduction": 217.0, "utility_allowance": 766.0, "net_income": 312.0, "allotment": 694.0},
})
json.dump(samples, open(out, "w"), indent=1)
print(len(samples), "samples ->", out)
