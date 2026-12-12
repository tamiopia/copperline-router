# Re-bench on policy 0.24.0 (2026-12-12)

**These are the A tasks, used for diagnosis, not clean held-out.**

Same 5 tasks, same commands and settings as the earlier A / B / Best runs;
only the policy version changed (0.19.0 → 0.24.0, 50 turns). One task per
wave, all 3 configs in parallel. Output: `runs/rebench-0.24.0/<config>/<task>/`.

Configs: A = Groq `gpt-oss-120b` (strong), routing OFF, pinned.
B = Groq `gpt-oss-20b` (cheap), routing OFF, pinned.
Best = Groq `gpt-oss-120b`, routing ON.

Time box: waves started 20:56. Wave 1 (hermes) done 21:12, wave 2 (copier)
done 21:44. No new wave after 21:30, so pyinfra, ytmusicapi and fusesoc
were **not run**. One run (copier Best) was still going at 21:45 and is
recorded as **not finished**, not as a fail.

## Results

| Task | Config | Reward | Calls | Edits | Stopped by | finish_reminder | Syntax fails | Invented tool calls | bad JSON | Max consec | budget_exhausted | 429 | Cost |
|---|---|---|---:|---:|---|---|---:|---|---:|---:|---:|---:|---:|
| hermes | A | 0 | 21 | 1 (`api/onboarding.py`) | agent stop, after 6 error stops | **yes — no_tests** | 0 | 1 (`python`) | 3 | 3 | 0 | 0 | $0.0713 |
| hermes | B | 0 | 13 | 0 | agent stop | no | 0 | 0 | 1 | 1 | 0 | 0 | $0.0198 |
| hermes | Best | 0 | 24 | 2 (`api/onboarding.py`) | error stops (8), max consecutive 3 | no | 0 | 0 | 5 | 3 | 0 | 0 | $0.0689 |
| copier | A | 0 | 12 | 0 | agent stop | no | 0 | 0 | 0 | 0 | 0 | 0 | $0.0791 |
| copier | B | 0 | 35 | 5 | agent stop | **yes — no_tests** | 0 | 0 | 0 | 1 | 0 | 0 | $0.1275 |
| copier | Best | **not finished** | 53 | 1 | stopped at 21:45; verifier output incomplete | yes — no_tests | 0 | 1 (`functions`) | 2 | 3 | 0 | 0 | missing |
| pyinfra | A / B / Best | not run | — | — | wave not started (after 21:30) | — | — | — | — | — | — | — | — |
| ytmusic | A / B / Best | not run | — | — | wave not started (after 21:30) | — | — | — | — | — | — | — | — |
| fusesoc | A / B / Best | not run | — | — | wave not started (after 21:30) | — | — | — | — | — | — | — | — |

Verifier detail: hermes A 5 failed / 3 passed; hermes B 4 failed / 4 passed;
hermes Best 4 failed / 4 passed; copier A 1 failed / 6 passed; copier B
1 failed / 6 passed.

## Totals

| Config | Passed / finished | Total cost | 429s |
|---|---|---|---|
| A | 0 / 2 | $0.1504 | 0 |
| B | 0 / 2 | $0.1473 | 0 |
| Best | 0 / 1 | $0.0689 | 0 |

No 429 in any log of the re-bench.

## Compare with 0.19.0, task by task

| Task | A 0.19.0 | A 0.24.0 | B 0.19.0 | B 0.24.0 |
|---|---|---|---|---|
| hermes-webui-330 | 0 (budget exhausted) | 0 (agent stop; reminder fired) | 0 | 0 |
| copier-2646 | 0 | 0 | 0 | 0 |
| pyinfra-1679 | 0 | not run | 0 | not run |
| fusesoc-776 | 0 | not run | not finished | not run |
| ytmusicapi-909 | 0 | not run | not run | not run |

## What changed, plainly

**Changed (harness):**
- The finish reminder fires and is visible: 3 of 6 finished runs got one
  (`no_tests`). In hermes A and copier B the model was told to run tests.
- The invented `python` tool no longer kills a run silently: hermes A hit it
  once and the run continued to 21 calls instead of dying at the call.
- No `budget_exhausted` in any finished run (0.19.0 had 2 in hermes A and 2
  in ytmusicapi). The budget reset works.
- grep/find worked in every run (no "ripgrep is not available" failures).
- Syntax check ran but never failed here: 0 failures in all finished runs.

**Did not change (the result):**
- **Still 0 passes.** A: 0/2 finished, B: 0/2 finished, Best: 0/1.
- The failures are now mostly the model, not the harness: hermes A and Best
  end on repeated bad-JSON / error stops with the edit already made and the
  tests failing; copier A never edited at all (12 calls, then stopped);
  copier B made 5 edits and still failed 1 test.
- Bad JSON is still the top harness cost: 12 bad-JSON recoveries across the
  finished runs, and it is what ends hermes Best (8 error stops).

**Honest limit:** 5 of 15 planned runs happened. The comparison is 2 tasks
per config, not 5, so it cannot support a claim about the whole set.
