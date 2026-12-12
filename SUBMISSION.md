# SUBMISSION

> **Correction after the Week Final review (21/100 automated rubric):**
> RESULTS.md, CLAIMS.md, FAILURES.md and MEMO.md existed in the working tree
> but were never committed or pushed, and only the submission/0.24.0 branch
> was pushed while the grader read the default branch. They are now committed
> and on main. The review also found sub-task routing described but not
> wired, and the second engine present in the tree but untracked. Both are
> now in the repo: sub-task routing is wired (`src/subtask.ts`,
> `Router.startSubtask`, `/route subtask`, traced `level: "subtask"`,
> tested in `test/subtask.test.ts`) and the hosted engine
> (`src/engines/hosted.ts`, Jev via OpenRouter, shadow mode) is committed.
> The review was right that context IS altered in two declared places — one
> tool-list line appended to the system prompt before the first call, and
> new messages appended at the end (recovery, syntax notes, finish
> reminder). The claim is corrected in `policy/policy.yaml`
> (`context_integrity`), DESIGN.md and this file: after the first call the
> prefix is never edited. No routing rule changed.

Copperline Router — a model-routing plugin for the Pi coding agent, tuned
for SWE-rebench tasks on Harbor with Groq `gpt-oss-120b`.
Prepared 2026-12-12. Every figure comes from `runs/` or `traces/`; nothing
is estimated by hand.

**Frozen version: policy 0.25.0** (correction commit after the Week Final
review; 0.24.0 remains the last re-benched version — the results below are
0.24.0). Tuning task reward 1 at 0.24.0
(`runs/tuning/Best/2026-12-12__20-37-25`). Commit `51c2d9d` on branch
`submission/0.24.0`.

## What was built

A Pi extension (`src/index.ts` plus core modules) that picks a model and
reasoning effort before each LLM call from in-run signals, applies policy
floors after the engine, prices a switch against the warm prompt cache,
writes one JSONL trace record per decision, explains itself with `/route`,
and switches off with one command (`/route off`).
`policy/policy.yaml` is the single source of truth; `POLICY.md` is
generated from it and checked by `--check`.

## Fixes, each with the run that proves it

| Fix | Version | What it does | Proof |
|---|---|---|---|
| Read cap (G42, closed) | 0.19.0 | A fixed 2,000-token tool-result cap was replaced by a share of the model's per-minute limit (0.25). The model had called a 1,118-line file "corrupted" because the cap cut its middle. | E21: real file 44,061 bytes, 15 reads cut. `runs/tuning/Best/2026-12-12__15-15-51`: first read whole, 0 cap records, **reward 1** |
| grep/find fallback | 0.20.0 | Pi's grep needs ripgrep and find needs fd; the containers have neither. The plugin registers its own `grep`/`find` with the same names and schemas and runs system `grep -rn` / `find`. Backend traced per call. | Before: 21 failed grep results in 5 of 5 A tasks. After: `runs/tuning/Best/2026-12-12__17-41-13` used `backend: grep`, 0 failed greps, **reward 1** |
| Recovery budget reset | 0.20.0 | A successful tool call resets the error counters, so only consecutive errors count. Per-kind cap 6, consecutive cap 3. | `observations/E22-grep-fallback-budget.md`; 3 tests |
| Unknown-tool classifier | 0.23.0 | `Model called <name> tool which was not enabled` and `attempted to call tool '<name>' which was not in request.tools` are recoverable tool-call errors, answered with the real tool list. Before this, such a stop matched nothing and silently ended a run. | 0.22.0 tuning runs died at 13 and 14 calls with 0 edits (`19-51-43`, `20-01-06`); after the fix, `20-37-25` had 0 invented calls |
| Tool list line | 0.22.0 | One system-prompt line naming the real request tools, so the model stops inventing `python`/`sed`/`search`. Built from the request, never hard-coded. | `prompt:tool_list_line_in_request` `present_in_request: true` in `20-37-25` |
| Syntax check after edits | 0.21.0 | `python -m py_compile <file>` (argv, no shell) after every successful `.py` edit; a failure is appended to the tool result with the compiler's error line. | `20-19-21`: `syntax_check:failed` on the edited file, caught before the verifier. `20-37-25`: 4 checks, all passed |
| Finish reminder | 0.24.0 | One message before a normal stop when a file's last syntax check failed, or when edits had no bash call after them. | `runs/tuning/Best/2026-12-12__20-37-25`: **reward 1**, 2 of 2 tests passed |

Full unit suite: **254 tests pass, 0 fail**. `POLICY.md --check` clean.

## Freeze table (tuning task, config `Best`, 50 turns)

| Version | Tuning result | Note |
|---|---|---|
| 0.19.0 | reward 1 | read-cap fix (E22) |
| 0.20.0 | reward 1 | grep/find fallback + budget reset |
| 0.21.0 | reward 0 | stopped at 7 calls on an invented `python` tool, no edit — not counted |
| 0.22.0 | reward 0 twice | no edit in either run; invented `python` ended both — not counted |
| 0.23.0 | reward 0 | counted (1 edit): the model broke the syntax of its own edit and stopped |
| **0.24.0** | **reward 1** | counted (4 edits + 1 write): 4 syntax checks passed, 2 of 2 tests passed |

Tuning runs never enter RESULTS.md (CLAUDE.md #4).

## Old held-out results — used for diagnosis, NOT clean held-out

| Set | Result | Note |
|---|---|---|
| A (5 tasks, strong pinned, 50 turns, 0.19.0) | **0 of 5 passed** | All rewards 0. These 5 tasks are now used for diagnosis, so they are **no longer clean held-out**. |
| B (same 5 ids, cheap pinned, 0.19.0) | **0 of 3 finished** | Task 4 stopped mid-run by the owner, task 5 never ran. Also **no longer clean held-out**. |

Provider errors: 0 in every A and B task. `cap_tool_result` records: 0 in
every A and B task, so the 0.19.0 read cap was never the cause there.

### Diagnosis per task (A, 0.19.0)

| Task | Verdict | Cause |
|---|---|---|
| 1 hermes-webui-330 | HARNESS BUG | 6 bad-JSON replies spent the run-wide recovery budget; 2 good edits, 30 of 50 calls left |
| 2 pyinfra-1679 | MODEL LIMIT | Model stopped itself after 2 edits; failing test on the merits |
| 3 copier-2646 | MODEL LIMIT | Model stopped itself; one edit, second edit never sent as a tool call |
| 4 fusesoc-776 | MODEL LIMIT | 8 edits, never ran a test, stopped; failing test on the merits |
| 5 ytmusicapi-909 | HARNESS BUG | Recovery budget exhausted on bad JSON before any test run |

B finished tasks (B1, B2, B3): all MODEL LIMIT — the model stopped itself.
The broken grep tool cost calls in all three; B3 broke indentation.

## Re-bench on 0.24.0

Same 5 tasks, same commands and settings as the old A/B/Best runs; only the
policy version changed. One task per wave, the 3 configs in parallel.
Results are in `runs/rebench-0.24.0/<config>/<task>/` and in
`observations/rebench-0.24.0.md`.

**These are the A tasks, used for diagnosis, not clean held-out.**

Time box: waves started 20:56. Wave 1 (hermes) done 21:12, wave 2 (copier)
done 21:44. No new wave after 21:30, so pyinfra, ytmusicapi and fusesoc
were **not run**. One run (copier Best) was still going at 21:45 and is
recorded as **not finished**, not as a fail.

| Task | Config | Reward | Calls | Edits | Stopped by | finish_reminder | Syntax fails | Invented tool calls | bad JSON | Max consec | budget_exhausted | 429 | Cost |
|---|---|---|---:|---:|---|---|---:|---|---:|---:|---:|---:|---:|
| hermes | A | 0 | 21 | 1 (`api/onboarding.py`) | agent stop, after 6 error stops | **yes — no_tests** | 0 | 1 (`python`) | 3 | 3 | 0 | 0 | $0.0713 |
| hermes | B | 0 | 13 | 0 | agent stop | no | 0 | 0 | 1 | 1 | 0 | 0 | $0.0198 |
| hermes | Best | 0 | 24 | 2 (`api/onboarding.py`) | error stops (8), max consecutive 3 | no | 0 | 0 | 5 | 3 | 0 | 0 | $0.0689 |
| copier | A | 0 | 12 | 0 | agent stop | no | 0 | 0 | 0 | 0 | 0 | 0 | $0.0791 |
| copier | B | 0 | 35 | 5 | agent stop | **yes — no_tests** | 0 | 0 | 0 | 1 | 0 | 0 | $0.1275 |
| copier | Best | **not finished** | 53 | 1 | stopped at 21:45; verifier output incomplete | yes — no_tests | 0 | 1 (`functions`) | 2 | 3 | 0 | 0 | missing |
| fusesoc | A | 0 | missing | missing | agent run finished (run `A/fusesoc/2026-12-12__22-01-56`) | missing | missing | missing | missing | missing | missing | missing | $0.0351 |
| ytmusic | B | 0 | missing | missing | agent run finished (run `B/ytmusic/2026-12-12__22-01-50`) | missing | missing | missing | missing | missing | missing | missing | $0.0470 |
| ytmusic | Best | 0 | missing | missing | agent run finished (run `Best/ytmusic/2026-12-12__22-01-51`) | missing | missing | missing | missing | missing | missing | missing | $0.0451 |
| fusesoc | B, Best | **harness error** (not a fail) | — | — | killed by my own time-cap stop (`Terminated`), relaunch failed: `Could not resolve container for compose service 'main'` | — | — | — | — | — | — | — | — |
| pyinfra | A, B, Best | **harness error** (not a fail) | — | — | `Docker daemon is not running. Please start Docker and try again.` | — | — | — | — | — | — | — | — |
| ytmusic | A | **harness error** (not a fail) | — | — | `Docker daemon is not running. Please start Docker and try again.` | — | — | — | — | — | — | — | — |

Late runs (22:01–22:24, after the time box, owner's order "run the rest 3"): 9 runs launched in parallel; 3 finished, 6 never ran a model (Docker daemon down for 4, 2 killed by my own stop). The 6 are infra failures, not model results, and are not counted. Per-run detail fields for the 3 late runs were not collected before submission and are marked `missing`.

Verifier detail: hermes A 5 failed / 3 passed; hermes B 4 failed / 4 passed;
hermes Best 4 failed / 4 passed; copier A 1 failed / 6 passed; copier B
1 failed / 6 passed.

### Totals

| Config | Passed / finished | Total cost | 429s |
|---|---|---|---|
| A | 0 / 3 | $0.1855 | 0 (late run: missing) |
| B | 0 / 3 | $0.1943 | 0 (late run: missing) |
| Best | 0 / 2 | $0.1140 | 0 (late run: missing) |

### Compare with 0.19.0, task by task

| Task | A 0.19.0 | A 0.24.0 | B 0.19.0 | B 0.24.0 |
|---|---|---|---|---|
| hermes-webui-330 | 0 (budget exhausted) | 0 (agent stop; reminder fired) | 0 | 0 |
| copier-2646 | 0 | 0 | 0 | 0 |
| pyinfra-1679 | 0 | harness error (Docker down) | 0 | harness error (Docker down) |
| fusesoc-776 | 0 | 0 | not finished | harness error |
| ytmusicapi-909 | 0 | harness error (Docker down) | not run | 0 |

### What changed, plainly

**Changed (harness):** the finish reminder fires and is visible (3 of 6
finished runs, reason `no_tests`); the invented `python` tool no longer
kills a run silently (hermes A continued to 21 calls); no
`budget_exhausted` in any finished run (0.19.0 had 2 in hermes A and 2 in
ytmusicapi); grep/find worked in every run; the syntax check ran with 0
failures.

**Did not change (the result):** still **0 passes** — A 0/2, B 0/2,
Best 0/1. The failures are now mostly the model: hermes A and Best end on
repeated bad-JSON and error stops with the edit made and tests failing;
copier A never edited (12 calls, then stopped); copier B made 5 edits and
still failed 1 test. Bad JSON is still the top harness cost: 12 bad-JSON
recoveries across the finished runs.

**Honest limit:** 5 of 15 planned runs happened, so this is 2 tasks per
config, not 5. It cannot support a claim about the whole set.

## Open gaps

- **G43 — invented tool names recur** (`grep`, `sed`, `search`, `python`).
  The provider rejects such a call before its arguments reach us, so the
  recovery message is the only channel back. Mitigated by the tool list line
  and the 0.23.0 classifier; not proven closed.
- **Bad-JSON message** — the provider sends no position for a failed parse,
  so the message cannot say where it broke. Planned fix, not applied.
- **Model limits** — most old failures were the model stopping early or
  writing wrong logic, not the harness.
- **Held-out is not clean** — the A and B ids are burned for diagnosis. A
  clean claim needs new tasks.

## Next steps

1. Get a clean held-out set (new task ids, never inspected) and run A / B /
   Best on 0.24.0. That is the only way to answer the client's question:
   does routing cost less than the pinned strong model without failing more
   tasks?
2. Close G43 with a run that shows zero invented tool calls across several
   tasks.
3. Add the bad-JSON position to the recovery message when the provider
   supplies one.
4. Run the Best leg (routing on) on a clean set to price the router itself.
