# PREDICTIONS

**Frozen at the interim commit.** The owner fills every `P = __`; the reasons
and detection rules below are drafted from named plugin features, experiments
and commits, and should be edited rather than trusted.

## Window

A prediction is about **runs that start after the interim commit**. Anything in
`observations/` or `runs/tuning/` dated before that commit is evidence for the
reasoning, never a confirmation of the prediction. Concretely:

- window opens: the commit tagged `interim`
- window closes: the final submission (Sat 12 Dec, 23:00 EAT)
- counted runs: every Harbor run in `runs/` plus every local routed run whose
  trace lands in `traces/` or `observations/raw/`
- excluded: re-runs of a trace through `scripts/replay.ts`, because replay
  makes no provider calls and cannot produce a new incident

Each `P` is the probability that the incident occurs **at least once** inside
that window.

## How FAILURES.md will score these

For each incident: did it happen (yes/no) by the detection rule below, judged
from trace files and run artefacts only, never from memory. Brier score is then
computed per prediction and averaged, with the resolved outcome and the
deciding file named for every row. A prediction with no detection rule cannot
be scored and does not belong here.

---

## I1 — The receipt names a model the bill does not

**P = __**

**Reason (draft).** This already happened once, in the first end-to-end run
(`observations/E7-e2e-routing.md`, before commit `76edc62`): the trace claimed
`strong` while all six calls ran on `cheap`. The cause was that
`session_start` never seeded the router's current model, so the first decision
recorded `switched: false` and `pi.setModel` was never called — a direct
consequence of E4's finding that only an actual switch needs to reach Pi.

Arguing for a low probability: the specific hole is fixed and has two
regression tests (`a seeded starting model makes the first escalation a real
switch`). Arguing for a non-trivial probability: the fix depends on
`ctx.model.id` matching a model declared in `policy.yaml`, and the trace
records `start:unknown_model_not_in_policy` when it does not — which is exactly
the state a Harbor run could produce, because Harbor picks the model from its
own `-m` flag. The class of bug (router state diverging from provider state) is
not closed by fixing one instance of it.

**Detection rule.** In any trace from the window, find a `usage` record whose
`engine_input.message_model` resolves to a different policy model than the
`decision.to_model` of the most recent preceding `call` record. One such pair
counts as an occurrence. Script it over `traces/*.jsonl`; do not eyeball.

---

## I2 — Switches drop to zero while the model mix keeps changing

**P = __**

**Reason (draft).** Also already observed, in the second end-to-end run: the
receipt printed `made 0` while the mix showed two models. The cause was a
provider error sharing a trace record with a genuine switch, so the
`provider_error` exclusion added after E6 hid the switch. Fixed in `e846200`
by giving provider errors their own record, and re-verified end-to-end in
`observations/G18-switch-count.md`.

Arguing for a non-trivial probability: the underlying driver is outside our
control. E6 measured 429s on 4 of 11 requests and the G15 run saw 4 more, so a
window of real runs will contain many provider errors. Any *new* place where an
error and a decision are recorded together would reproduce the symptom, and
sub-task routing (`subtask.ts`) adds exactly such a place. Arguing for a low
probability: the invariant is now explicit and tested — provider errors carry
`decision: null`.

**Detection rule.** For each run in the window, compare the receipt's
`Switches: made N` against the number of distinct model transitions in that
run's `usage` records. If transitions > 0 and N = 0, that is an occurrence.
Also flag any trace record where `provider_error` is non-null **and**
`decision.switched` is true — that combination is the defect itself and should
never appear.

---

## I3 — Cache hit rate collapses with no change in switching

**P = __**

**Reason (draft).** This is the one admitted incident we have **not**
reproduced. It rests on documentation (Prompt caching prices A, Pi extensions)
plus our own rule `context_integrity.edit_request_prefix: false`, enforced by
every hook in `src/index.ts` returning `undefined`.

Arguing for a very low probability: nothing in the plugin writes to the
request, the rule is in `policy.yaml` and rendered into `POLICY.md`, and the
sub-task path deliberately builds a *fresh* context instead of editing the
current one. Arguing against zero: Phase 6's `subtask.ts` is the first code
that composes a prompt at all, and a spec that embeds anything varying (a
timestamp, a task id, a file list in nondeterministic order) would reproduce
this inside the sub-task context. Note also that this incident is only visible
on a model that caches at all — on nvidia the hit rate is 0% already (E1), so
the symptom would be invisible there.

**Detection rule.** Restricted to models with `cache_observed: true` in
`policy.yaml` (currently only `cheap`). An occurrence is a run where, across
calls with the same model and no intervening switch, `reported_usage.cache_read`
is 0 on a call whose `estimate.prefix_tokens` exceeded 1,024 and whose
`estimate.cache_warm` was true. In words: the estimator believed the cache was
warm and the provider disagreed, with no switch to explain it.

---

## I5 — Warm sessions go cold while waiting for CI

**P = __**

**Reason (draft).** The mechanism is measured: E3 showed a cached prefix held
at +20 s and gone at +310 s, so the TTL is ~300 s. Whether it *occurs* in the
window depends only on whether any task has a gap longer than that, which is a
property of the task, not the router.

Arguing for a high probability: SWE-rebench tasks run test suites, and the
Harbor runs add container work between calls. Arguing for a lower one: the
observed local runs were fast — the E7 run's calls were 1-8 s apart, nowhere
near the TTL — and `--ak max_turns` caps how long a Harbor task runs. This
prediction is really a question about task shape, so it should probably carry
the highest P of the five.

Note this incident is a *correct* router behaviour with a surprising cost
signature, not a defect. If it occurs, FAILURES.md should record it as
"occurred, not a plugin failure".

**Detection rule.** An occurrence is any trace record in the window with
`estimate.cold_cache_reason == "idle_exceeds_ttl"` and
`estimate.seconds_since_last_call > estimate.cache_ttl_s`. Count runs, not
records. Separately report how many of those were followed by a switch, since
that is the behaviour the incident is about.

---

## I6 — The router steps up for the wrong reason

**P = __**

**Reason (draft).** Observed and fixed tonight (`e846200`,
`observations/G15-signal-test.md`): the command text was read from
`event.args.command` on `tool_execution_end`, which does not carry it, so
`TEST_HINT` never matched and every test failure was filed as
`failed_commands_in_a_row`. The fix captures arguments at
`tool_execution_start` and refuses to classify when the text is unreadable.

Arguing for a non-trivial probability: only *one* of six signals has now been
seen firing correctly against live Pi output. `same_file_edits`,
`turns_without_progress`, `invalid_tool_call` and `broken_output_format` remain
unobserved (KNOWN_GAPS G15), and `invalid_tool_call` still depends on matching
phrases like "invalid argument" in result text — a guess about wording that has
never matched anything real. The failure mode is silent: a signal that never
fires looks identical to a signal whose condition never occurred. Arguing for a
lower probability: the misclassification specifically is fixed and verified,
and the "refuse to classify" guard converts a future silent failure into a
logged one.

**Detection rule.** Two parts, both scriptable over window traces.
(a) A step-up whose `rule_fired` names a signal that the run's own
`engine_input.signals` counters do not support — for example
`step_up:failed_commands_in_a_row` on a run where no `bash` tool call returned
an error. (b) Any run containing at least two failing test runs (visible in
tool results) where `engine_input.signals.failingTestRunsInARow` never exceeds
0. Either counts.

---

## Spares, not predicted unless promoted

**I4 (effort change invalidates the cache).** Cannot occur while
`effort.mode: never_change` holds, and `test/router.test.ts` asserts every
decision records `effort: null`. If promoted, P should be near zero with the
detection rule "any trace record with non-null `decision.effort`".

**I7 (router sits on a dead model forever).** Observed in the G15 trace and
fixed in `e846200`; a zero-token usage record no longer clears the
consecutive-error tally. If promoted, detection rule: a run where
`retry_count` never exceeds `provider_errors.max_retries` despite three or more
consecutive `provider_error` records on the same model, and no `model_select`
follows.

---

## Honest notes for the owner before filling in numbers

1. **Three of five already happened** (I1, I2, I6) and are fixed. A prediction
   that a *fixed* bug recurs is a different claim from a prediction that the
   *class* recurs — decide which you are forecasting and say so, because the
   Brier score depends on it.
2. **I3 is the weakest evidenced** and the only one resting purely on
   documentation. It is also the one most likely to be triggered by Phase 6
   work (`subtask.ts`), which does not exist yet at the interim commit.
3. **I5 is barely a router prediction** — it is a prediction about task shape.
4. The window may be short on evidence: the free tier is 50 requests/day
   (`limit_remaining` confirmed by `GET /api/v1/key`), Harbor extension loading
   is still unproven (G10), and no held-out ids arrive until Friday. A small
   number of runs makes every P hard to resolve, which argues for detection
   rules that can fire on a single trace — as drafted above.
