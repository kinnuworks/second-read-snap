#!/usr/bin/env bash
# The checks that prove this project works: tests, typecheck, and the end-to-end script
# that walks the demo path in a real browser against the real API, recording a screen
# video of it. Exits non-zero when anything fails.
#
# Keep it fast enough to run often (a few minutes at most), stop any server it starts
# before it exits, and never make a check pass by skipping, weakening or special-casing it.
set -euo pipefail
cd "$(dirname "$0")"

PY=.venv/bin/python   # uv venv -p 3.12 .venv && uv pip install -p .venv/bin/python policyengine-us==2.222.14
echo "== typecheck and lint"
npx tsc --noEmit -p .
npx eslint src e2e tests
echo "== engine vs published worked examples (Missouri), and refusal to guess"
"$PY" -I tests/test_engine.py
"$PY" -I tests/test_serve.py
echo "== comparison on seeded planted-error cases (building slice)"
node --test tests/diff.test.ts tests/json.test.ts tests/guard.test.ts > .kit/logs/check-diff.log 2>&1 || { tail -40 .kit/logs/check-diff.log; exit 1; }
grep -E "^ℹ (pass|fail)" .kit/logs/check-diff.log
echo "== demo path in a real browser, real model and real sandbox (video in .kit/e2e-results)"
npx playwright test

# Evidence labels: once evidence/EVAL_PLAN.md exists, the public text (README, submission text,
# video script) must label every evidence claim for its kind.
if [ -f evidence/EVAL_PLAN.md ] && [ -f evidence_lint.py ]; then
  python3 -I evidence_lint.py
fi

echo "check.sh: all checks passed"
