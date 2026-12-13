# Evaluation plan

This plan is written and committed before any evaluation run. The commit hash and time of this file show that the question, the data, the baseline and the success rule were fixed before any result existed. If something has to change after a run, the change goes under "Changes after the first run" with its reason, and the original lines stay as they were.

There are no real users in this evaluation. Nobody was recruited, messaged or contacted for it, and our own traffic counts as testing, never as usage.

## Question
When a SNAP caseworker's budget contains one of the common error types, does Second Read (facts pulled from the case note by an AI model, budget computed by the open-source PolicyEngine-US rules engine in a sandbox, line-by-line diff) flag the wrong line more often than the same AI model reviewing the same case note and budget on its own, without raising more false alarms on correct budgets?

## Metric and threshold
- Metric 1, detection: share of error cases where the tool flags the budget line that holds the planted error (a flag on another line only counts as a miss).
- Metric 2, false alarms: share of correct budgets where the tool flags any line.
- Metric 3, worked examples: number of published worked budget examples where the engine's net income and allotment equal the published answer exactly.
- Threshold: detection at least 90% with the low end of its 95% interval above the model-alone detection rate; false alarms at most 5%; every worked example exact.
- Interval: 95%, from `python3 evidence/interval.py` (Wilson for k of n, bootstrap for a difference)

## Data
- Set A, worked examples (ground truth independent of any software): the Missouri Family Support Division's "manually calculating FS budget" examples (4 households, https://dssmanuals.mo.gov/wp-content/uploads/2019/08/manually-calculating-fs-budget.pdf, page dated 10/2026) and the FNS eligibility page example (4-person household, https://fns-prod.azureedge.us/snap/recipient/eligibility, updated 3 Nov 2026). Public government documents.
- Set B, planted errors: 200 synthetic households from a seeded generator committed in evidence/ (household size 1-6, 10 states, earned income weekly/biweekly/semi-monthly/monthly, rent, utility type, dependent care, child support, an elderly or disabled member in some). The correct budget is computed by the engine; the caseworker budget is that budget with exactly one planted error in 150 cases and no error in 50. Error types follow the FNS QC categories with the most dollars in error (FY2023 QC annual report, Table 12; payment accuracy tips): pay-frequency conversion (x2 instead of x2.15, x4 instead of x4.3), earned income deduction omitted, wrong standard deduction size, wrong utility allowance (basic instead of heating/cooling), dependent care omitted, shelter cap applied to an elderly/disabled household, child support not deducted, an income source left out. Each case gets a plain-language case note written by a template from the household facts.
- Version or hash: the generator file's commit hash; the rerun regenerates the same 200 cases from the seeds.
- Split: seeds 0-49 for building and tuning; seeds 1000-1199 are the test slice, not run until the final evaluation.

## Baseline
- Whose: the same AI model, given the same case note and caseworker budget and asked to name the wrong line, with no rules engine (run by us; prompt committed in evidence/). Published context only, not a like-for-like baseline: unaided caseworkers answered 49% of policy questions correctly in the Los Angeles RCT (arXiv 2603.11213), and the best model scored 76.93% on Public Benefits Bench SNAP questions (vals.ai, 9 Dec 2026).

## Success rule
Second Read's detection on the test slice is at least 90% and the low end of its 95% interval is above the model-alone detection rate; its false-alarm rate is at most 5%; and Set A matches exactly. Otherwise we report the numbers as they are and say the claim failed.

## Models and seeds
- Models: an AI model for fact extraction and for the baseline reviewer; the same model and settings for both. The exact model name appears only where the submission form asks which AI tools were used.
- Seeds: building 0-49, test 1000-1199; temperature at the model's default, one run per case.

## How results are reported
Every result names its kind at first mention, gives n, the source, the period and a 95% interval, and links its rerun command and commit. Measured numbers and estimates are kept apart, and failures are shown next to successes.

| Kind | Label at first mention | Travels with the number | Never used for this kind |
|---|---|---|---|
| Replay on public data | Back-test on public data (<dataset>, <years>) | n records, source and licence, period, whose baseline, 95% interval, rerun command and commit | `users`, `patients helped`, `customers`, `pilot`, `deployed with`, `proven`, `clinically validated` |
| Estimate from a replay | Estimate, not an observed result | the assumptions, and the data fields used to price it | `impact achieved`, `saved X hours for users`, `lives saved` |
| Real public system | Test transactions from wallets we control (addresses listed), or replayed in our own forks | counts, links, addresses | `users`, `volume`, `traction` |
| Break test | Our own break test (we tried to make it fail) | what we tried, how many attempts, what broke and what we fixed | `users`, `testers`, `validated` |

The README and the submission text open their evidence section with one line before any number:

> Evidence, stated plainly: no real users yet; it was built for this hackathon. Instead: <a back-test on <dataset> against <published baseline>>, <test transactions from wallets we control>, <our own break test of <the main claim>>. Each one reruns from the repo with one command.

Then one card per claim:

> Claim: <product> <does k of n <cases>> at <budget>.
> Evidence type: <label from the table above>, not real users.
> Data: <dataset, link, licence>, <period>, <n rows>. Baseline: <source> scores <x> on the same split.
> Result: <y> (95% interval <a> to <b>).
> Rerun: `<command>` at commit <hash>. Limits: <historical data, no live behaviour; any specific skew>.

Then a short limits paragraph, in numbers: zero real users, the interval, the data's years, and the next real test, with the metric and threshold that would change the conclusion.

## Changes after the first run
- 13 Dec 2026, before any test-slice run. Generator (commit 843c678): added the "child support not deducted" error type this plan lists, and made every fourth seed a correct budget so the test slice has exactly 150 error cases and 50 correct ones, as written above. Why: the first generator missed both. Only the building slice (seeds 0-49) had been run.
- 13 Dec 2026, before any test-slice run. Generator: household members get distinct first names. Why: on the building slice, seed 38's note named two different people "Tom", so whose pay was whose could not be read from the note. Real case notes tell household members apart. The test slice was regenerated from the same seeds with this change and had not been evaluated before it.
- 13 Dec 2026, after the test-slice run (seeds 1000-1199, results in evidence/results-test). That run is the reported result: detection 146 of 150, false alarms 3 of 50 (over the 5% threshold, so the claim failed on false alarms). It exposed two bugs: (1) the extraction prompt averaged separately listed paychecks, which undercounts a second job (the 3 false alarms and 1 wrong line); (2) the model call had no retry on rate limits (3 run errors). Both were fixed with tests (e2e/extract.spec.ts). Seeds 1000-1199 are no longer held out. A second held-out slice, seeds 2000-2199 from the same generator, is generated and committed before it is run, and reported next to the first run, never instead of it.
- 13 Dec 2026, Set A. Missouri Example 4 (homeless) needed the homeless shelter standard: the engine now takes "homeless" and "homeless_shelter_costs" and matches the manual (net $390, allotment $691). The FNS page example uses a $217 standard deduction for 4 people, but the FY2027 figure is $229 (FNS FY2027 COLA memo; the Missouri manual's FY2027 table). The engine matches every other step of the FNS example, and its net ($1,039) and allotment ($711) differ from the page's ($1,056.50, $706) only by that $12. We report it as matching every step except the page's stale standard deduction, not as exact.
