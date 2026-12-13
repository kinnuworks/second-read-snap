# Second Read

![Second Read: a SNAP budget with its first wrong line boxed in red](design/out/readme-hero.png)

Second Read rechecks a caseworker's SNAP budget against the federal and state rules before a supervisor approves it, and points to the first line that's wrong, with the rule and the dollars.

On 200 held-out synthetic cases it found all 150 planted errors with 0 false alarms in 50 correct budgets; the same AI model reviewing alone found 107 and raised 30 false alarms (back-test on seeded synthetic cases, not real users; details under Evidence).

An AI model only reads the case note. The budget is computed by PolicyEngine-US, an open-source rules engine, inside a sandbox (a Sandcovery cloud sandbox, or a BoxLite microVM on the agency's own machine with outbound network off), so every number comes from code that runs the rules.

![Second Read catching a second job left out of a budget](docs/core-loop.gif)

Live demo: https://resorts-zoloft-interstate-cosmetics.trycloudflare.com (served from the team's machine, with the rules engine in a BoxLite microVM whose outbound network is off).

## Try it in 30 seconds

1. Open the app. The first sample case is loaded: a Michigan household whose caseworker left a second job out of income.
2. Press Run second read. In a few seconds it shows "Overpaid by $200.00 a month", the first wrong line (earned income), and the rule (7 CFR 273.9(b)).
3. Pick the sample "Note with no rent amount". Second Read refuses to compute and asks for the rent instead of guessing.
4. Open Test results to see how often it catches the planted error, and replay held-out cases live.

## Why states need it before FY2028

From fiscal year 2028, a state pays part of its SNAP benefit costs based on its payment error rate: 5% at 6% to under 8%, 10% at 8% to under 10%, and 15% at 10% or more (7 U.S.C. 2013(a)(2), as amended by P.L. 119-21). The national error rate for FY2025 was 10.62% (USDA). Income is 55.50% of the errors quality control finds, and the agency, not the household, caused 56.98% of the error variances (FNS QC report, FY2023). States already run second-party reviews before certification (FNS payment accuracy tips). Second Read runs that review through the rules engine.

## Who pays for it, and how it gets adopted

The buyers are the 53 state and territory SNAP agencies, specifically their quality control and payment accuracy units, and the companies that build and run state eligibility systems. On FY2025 error rates, CBPP estimates the cost share would move roughly $9 billion a year from the federal government to state budgets in FY2028 (CBPP, 23 Jul 2026). Each budget error a supervisor catches before certification is one that quality control can't count against the state later.

- How it's sold: a yearly licence per state agency, with the local mode (BoxLite, network off) for agencies whose security rules keep case data in-house, and the hosted mode (Sandcovery) for counties and pilots.
- How it gets adopted: first, a state QC unit runs it over its own sample of already-reviewed cases. The test passes if it finds at least 90% of the variances QC found, with at most 5% false alarms. Next it goes to supervisors' second-party reviews of new workers' cases, which states already do before certification (FNS payment accuracy tips). After that comes an API for eligibility-system vendors, so the check runs when a worker saves a budget.
- The money already moving: Nevada spent about $1 million on SAS's payment integrity tool, and Florida's lawmakers approved $4 million for machine learning (Newsweek, Nov 2026). Virginia's payment accuracy work includes a $1.7 million KPMG contract (Virginia Mercury, Jan 2026).
- Next: the Wellknown listing for the MCP tool (`/api/mcp`, built), more states' published standards checked against their manuals, and a held-out test on real redacted case files with a state partner.

## How it compares

| Who | What it does, in its own words | How Second Read differs |
|---|---|---|
| Supervisor second-party review (FNS payment accuracy tips) | "second-party reviews of cases processed by new staff before those cases are certified"; "error proofing tools that allow supervisors to review cases before certification" | Second Read is the second read: it hands the reviewer the recomputed budget and the first wrong line |
| State risk-assessment tools (FNS study, Dec 2025) | 15 of 43 responding agencies use one; Kansas's and Missouri's "were not effective at identifying cases with errors" | It doesn't score risk. It reruns the rules on every case, so it isn't guessing which ones to look at |
| Michigan MiCARA (Google Vertex AI) | AI "alongside rules-based indicators to identify potential errors or inconsistencies before a SNAP case is approved"; how often it wrongly flags a case hasn't been disclosed (Newsweek) | The numbers come from a rules engine, not the model, and the false-alarm rate is published: 0 in 50 on the latest held-out test |
| SAS Payment Integrity (Nevada) | "monthly risk scoring for which determinations are most likely to be in error" | Before approval, not after; names the line, the rule and the dollars |
| Deloitte, Maximus | "AI-driven quality control screens build error profiles and prompt staff to review flagged cases"; "detect data inconsistencies and flag accuracy issues" | Their public pages describe flags and profiles; none we found says it recomputes the budget line by line |
| PolicyEngine household API, Code for America's SNAP Policy Navigator | A calculator for "case-management software, eligibility screeners, financial planning calculators"; policy answers for caseworkers | Second Read runs PolicyEngine-US under the supervisor's review step and compares it with the caseworker's own budget |

Sources: FNS payment accuracy tips (updated 28 Apr 2026); FNS/Westat, SNAP risk assessment tools (updated 30 Dec 2025); Newsweek on state AI tools (Nov 2026); Route Fifty on Michigan (26 Mar 2026); SAS press release (24 Jun 2026); Deloitte SNAP payment accuracy page; Maximus press release (27 Jan 2026); PolicyEngine household API docs; Code for America (8 May 2026); Virginia Mercury via Yahoo (5 Jan 2026).

## How it works

1. Read the note. An AI model turns the caseworker's note (English or Spanish) and any pay stub photos into household facts: members, ages, each paycheck and how often it's paid, rent, utilities, child care, child support, medical costs. It copies amounts; it never computes. Any fact the budget needs that the note doesn't give is listed as missing, and the check stops there.
2. Compute the budget in a sandbox. The facts go to `engine/budget.py`, which runs PolicyEngine-US 2.222.14 inside the sandbox. A worker process keeps the engine loaded, so a warm check takes about a second. Where a state's published figure is newer than the engine's, `engine/standards.json` overrides it with the source (Missouri's FY2027 utility allowance).
3. Compare line by line. `src/lib/diff.ts` lines up the caseworker's budget against the engine's, names the first line that differs, explains it from the numbers ("biweekly pay was converted ×2 instead of ×2.15") and marks every later line as following from it.
4. Decide. The supervisor approves or sends the case back. The result shows what the state's error rate will cost it from FY2028 (CBPP estimates) and what this one budget was off by in a year.

```
case note + pay stubs ──► AI model (extract facts only) ──► household facts
                                                              │
                                     sandbox: PolicyEngine-US engine (worker kept warm)
                                                              │
caseworker's budget ───────────────► line-by-line comparison ◄┘ ──► first wrong line, rule, $ a month
```

## How it uses the partner tech

- Sandcovery (`src/lib/sandbox.ts`, `runSandcovery`): the hosted path: one routed cloud sandbox gets the rules engine installed once and kept warm across checks. Sandbox creation and commands run on it; a full engine run hasn't fit in the trial yet (see below).
- BoxLite (`src/lib/sandbox.ts`, `runBoxlite`; `engine/Dockerfile`): local mode. The engine image boots in a microVM with outbound network off, and the app checks that from inside the box on every start, so case data never leaves the machine.
- Wellknown: not connected yet (see below).

## Evidence

Evidence, stated plainly: no real users yet; it was built for this hackathon. Instead: a back-test on published worked budgets from the Missouri SNAP manual and the FNS eligibility page, and a back-test on seeded synthetic cases against the same AI model working alone. Each one reruns from the repo with one command.

Claim: the engine reproduces published hand-worked budgets.
Evidence type: Back-test on public data (Missouri SNAP manual worked examples and the FNS SNAP eligibility page example, FY2027), not real users.
Data: Missouri Family Support Division, "Manually calculating a SNAP budget", Examples 1 to 4; FNS "SNAP Eligibility" page, Tables 2, 3 and 5. 5 examples.
Result: all 4 Missouri allotments match exactly ($1,023, $971, $562, $691). The FNS example matches every step except the page's $217 standard deduction for 4 people; the FY2027 figure is $229 (FNS FY2027 COLA table, and the Missouri manual's own table), which moves net income from $1,056.50 to $1,039.
Rerun: `.venv/bin/python -I evidence/public_examples.py` (writes [evidence/results-public/missouri.json](evidence/results-public/missouri.json), every checked line with the manual's figure and ours) and `.venv/bin/python -I tests/test_engine.py` (the FNS example). Limits: 5 examples; one state manual.

Claim: Second Read finds the planted budget error more often than the same model reviewing alone, with fewer false alarms.
Evidence type: Back-test on seeded synthetic cases (generator in `evidence/`, error types from the FNS QC report), not real users.
Data: 200 synthetic households per slice from `evidence/generate.py` (sizes 1 to 6, 10 states, weekly to monthly pay), 150 with one planted error of 9 common types and 50 correct. Baseline: the same AI model given the same note and budget (`evidence/baseline_prompt.md`).
Result, first held-out run (seeds 1000 to 1199): Second Read found 146 of 150 planted errors (95% interval 93.3% to 99.0%) with 3 false alarms in 50 correct budgets; the model alone found 106 of 150 (62.9% to 77.4%) with 21 false alarms. That run missed our own 5% false-alarm bar and exposed two bugs (separately listed paychecks were averaged; rate limits weren't retried).
Result, second held-out run after the fixes (seeds 2000 to 2199, committed before it ran): 150 of 150 (97.5% to 100%) with 0 false alarms in 50 (0% to 7.1%); the model alone found 107 of 150 (63.6% to 78.0%) with 30 false alarms in 50.
Rerun: `node --env-file=.env.local evidence/run_eval.mjs evidence/cases-test2.json evidence/results-test2` with the app running. Limits: the case notes come from a template, so they are cleaner than real notes; the evaluation plan and every change to it are in `evidence/EVAL_PLAN.md`.

Limits, in numbers: zero real users and zero real case files; 400 synthetic held-out cases and 5 published examples; intervals above. The next real test is a state QC unit's own sample of reviewed cases, where the claim holds if Second Read finds at least 90% of the variances QC found, with at most 5% false alarms.

## Check it yourself

- Run the checks: `./check.sh` (typecheck, the published-example tests, the comparison on 50 seeded cases, and the browser walk-through with a video).
- The evaluation plan, committed before any run: `evidence/EVAL_PLAN.md`.
- Raw results per case: `evidence/results-test/rows.json`, `evidence/results-test2/rows.json`.
- Call it from an agent: Second Read is an MCP tool at `/api/mcp` (Streamable HTTP, JSON responses; tool `second_read`, takes `note` and `worker`). For example: `curl -s -X POST <live link>/api/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`.

## What doesn't work yet

- The live demo runs on BoxLite on the team's own machine, behind a Cloudflare tunnel. The Sandcovery path creates and drives a real cloud sandbox, but its no-account trial ran out of time before the engine finished installing, so no budget has been computed on Sandcovery yet.
- Wellknown listing and signed receipts aren't built (no key yet).
- Second Read takes pasted notes and budgets. It isn't connected to any state eligibility system.
- Homeless households need a yes or no on whether they pay any shelter cost; the amount isn't needed for the flat homeless standard.
- It doesn't decide eligibility. The supervisor does.

## Run it locally

```bash
npm install
uv venv -p 3.12 .venv && uv pip install -p .venv/bin/python policyengine-us==2.222.14
echo "ANTHROPIC_API_KEY=..." > .env.local
npm run dev
```

Local mode with no network: build the engine image with `docker buildx build --platform linux/arm64 --output type=oci,dest=engine-oci.tar engine`, unpack it into a folder, and set `BOXLITE_ROOTFS` to that folder in `.env.local`.

MIT licence.
