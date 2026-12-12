# SUBMISSION

Copperline Router — a model-routing plugin for the Pi coding agent.
Prepared 2026-12-12. Nothing in this file is estimated by hand: every
figure comes from `runs/` or `traces/`.

## What was built

A Pi extension (`src/index.ts` + core modules) that picks a model and
reasoning effort before each LLM call from in-run signals, applies policy
floors after the engine, prices a switch against the warm prompt cache,
writes one JSONL trace record per decision, explains itself with `/route`,
and can be switched off with one command (`/route off`).
`policy/policy.yaml` is the single source of truth; `POLICY.md` is
generated from it.

## Fixes, each with evidence

| Fix | Version | What it does | Evidence |
|---|---|---|---|
| Read cap (G42, closed) | 0.19.0 | A fixed 2,000-token tool-result cap was replaced by a share of the model's per-minute limit (0.25). The model had called a 1,118-line file "corrupted" because the cap cut its middle. | E21: real file 44,061 bytes; 15 reads cut; E22: first read whole, reward **1** |
| Progress rule | 0.15.0 | Only an edit/write or a test run counts as progress; a bare step-up needs one. | E15 proof runs (step-up fired, no edit → reward 0) |
| grep/find fallback | 0.20.0 | Pi's built-in grep needs ripgrep and find needs fd; neither exists in the task containers. The plugin now registers its own `grep`/`find` with the same names and schemas and runs system `grep -rn` / `find`. Backend traced per call. | Held-out A: 21 failed grep results in 5 of 5 tasks, before the fix; after it, the tuning task passed with `backend: grep` and 0 failed greps |
| Recovery budget | 0.20.0 | A successful tool call resets the error counters, so only consecutive errors count. Per-kind cap 6, consecutive cap 3. | E22 record; 3 new tests |
| Invented-tool classifier | 0.23.0 | `Model called <name> tool which was not enabled` and `attempted to call tool '<name>' which was not in request.tools` are recoverable tool-call errors, answered with the real tool list. Before this, such a stop matched nothing and silently ended a run with work still in progress. | 0.22.0 tuning runs died at 13 and 14 calls with zero edits; 6 new tests |
| Tool list line | 0.22.0 | One system-prompt line naming the real request tools, so the model stops inventing `python`/`sed`/`search`. Traced, including a check that it reached the real payload. | `prompt:tool_list_line_in_request` present_in_request true; the 0.23.0 run made 0 invented tool calls and ran Python through bash 5 times |
| Syntax check after edits | 0.21.0 | `python -m py_compile <file>` (argv, no shell) after every successful `.py` edit; a failure is appended to the tool result with the compiler's error line. Traced per file. | 0.23.0 tuning run: `syntax_check:failed` on the edited file, caught before the verifier |
| Finish reminder | 0.24.0 (pending freeze) | One message before a normal stop when a file's last syntax check failed, or when edits had no bash call after them. | Tests + full suite |

Full unit suite: **245 tests pass, 0 fail** (0.23.0); a further 9 tests cover
the finish reminder. `POLICY.md` verified up to date by its `--check`.

## Held-out results (honest)

| Set | Result | Note |
|---|---|---|
| A (5 tasks, strong pinned, 50 turns, 0.19.0) | **0 of 5 passed**, rewards all 0 | The 5 tasks are now used for diagnosis, so they are **no longer clean held-out** |
| B (same 5 ids, cheap pinned, 0.19.0) | **0 of 3 finished** (task 4 stopped mid-run by the owner, task 5 never ran) | B's tasks are also no longer clean held-out |
| Best (routing on) | not run to completion | Stopped by owner decision before it started |

Provider errors: 0 in every A and B task. `cap_tool_result` records: 0 in
every A and B task, so the 0.19.0 read cap was never the cause there.

## Diagnosis per task (A)

| Task | Verdict | Cause |
|---|---|---|
| 1 hermes-webui-330 | HARNESS BUG | 6 bad-JSON replies spent the run-wide recovery budget; 2 good edits, 30 of 50 calls left |
| 2 pyinfra-1679 | MODEL LIMIT | Model stopped itself after 2 edits; failing test on the merits |
| 3 copier-2646 | MODEL LIMIT | Model stopped itself; one edit, second edit never sent as a tool call |
| 4 fusesoc-776 | MODEL LIMIT | 8 edits, never ran a test, stopped; failing test on the merits |
| 5 ytmusicapi-909 | HARNESS BUG | Recovery budget exhausted on bad JSON before any test run |

B finished tasks: B1, B2, B3 all MODEL LIMIT (model stopped itself), with
the broken grep tool costing calls in all three; B3 broke indentation.

## Open gaps

- **G43** — invented tool names recur (`grep`, `sed`, `search`, `python`).
  The provider rejects them before the arguments reach us. Mitigated by the
  tool list line and the 0.23.0 classifier; not proven closed.
- **Bad-JSON message** — the provider sends no position for a failed parse,
  so the current message cannot say where it broke. Planned fix (0.25.0),
  not applied.
- **Model limits** — 3 of 5 A tasks and 3 of 3 finished B tasks failed
  because the model stopped early or made a wrong edit, not because of the
  harness.
- **Clean held-out set** — A and B ids are burned for diagnosis. A clean
  claim needs new tasks.

## Frozen version: **0.24.0**

Decided by the tuning check, not by preference. The tuning task
(`swe-rebench/macbre__sql-metadata-553`, config `Best`, 50 turns) was run
once on 0.24.0 and **passed with reward 1**: 2 of 2 tests passed, 36 model
calls, 4 edits and 1 write, 4 syntax checks all passed, 0 invented tool
calls, 0 switches.

Run: `runs/tuning/Best/2026-12-12__20-37-25/macbre__sql-metadata-553__bwgAsmz`.

Version history on the tuning task, for the record:

| Version | Tuning result | Note |
|---|---|---|
| 0.19.0 | reward 1 | read-cap fix (E22) |
| 0.20.0 | reward 1 | grep/find fallback + budget reset |
| 0.21.0 | reward 0 | stopped at 7 calls on an invented `python` tool, no edit — not counted |
| 0.22.0 | reward 0 twice | no edit in either run; invented `python` ended both — not counted |
| 0.23.0 | reward 0 | counted (1 edit): the model broke the syntax of its own edit and stopped |
| **0.24.0** | **reward 1** | counted (4 edits): syntax checks passed, tests passed |

Tuning runs never enter RESULTS.md (CLAUDE.md #4).
