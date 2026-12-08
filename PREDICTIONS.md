# PREDICTIONS

**Frozen at the interim commit.** The owner fills every `P = __`; the reasons
and detection rules below are drafted and should be edited rather than trusted.

Admitted incidents: **I1, I2, I5, I6, I7** (see `interim/INCIDENTS.md`).

## What is being predicted

Each `P` is the probability that **the class of failure defined by that
incident's detection rule occurs at least once inside the window**.

This is deliberately a claim about the *class*, not about the specific bug we
already found and fixed. The detection rule is the definition: if a new,
different defect trips the same rule, the prediction resolves yes. A fixed bug
recurring would also trip it, but is not what the number is mainly about. The
rules are written to be mechanical, so "did this class occur" is decided by a
script over trace files rather than by judgement.

## Window

- **Opens:** the commit tagged `interim`.
- **Closes:** the final submission (Sat 12 Dec, 23:00 EAT).
- **Counted:** every Harbor run under `runs/`, and every local routed run whose
  trace lands in `traces/` or `observations/raw/`, where the run *started*
  after the interim commit.
- **Excluded:** replays via `scripts/replay.ts`. Replay makes no provider calls
  and re-evaluates old traces, so it cannot produce a new occurrence; counting
  it would let us manufacture confirmations.
- **Excluded:** everything listed under "Earlier occurrences" below.

## Earlier occurrences — recorded, not scored

Four of the five classes have already been observed **before** the window, in
the course of building the plugin. They are listed so the reasoning is
checkable and so nobody later mistakes them for confirmations:

| Class | Earlier occurrence | Where | Fixed in |
|---|---|---|---|
| I1 | trace claimed `strong` while all 6 calls ran on `cheap` | `observations/E7-e2e-routing.md` | `76edc62` |
| I2 | receipt printed `made 0` switches with a two-model mix | `observations/E7-e2e-routing.md` | `e846200` |
| I6 | test failures counted as `failed_commands_in_a_row` | `observations/G15-signal-test.md` | `e846200` |
| I7 | `retry_count` reset on every 429, fallback never fired | `observations/G15-signal-test.md` | `e846200` |

I5 has **no** earlier occurrence of the class: the TTL mechanism is measured
(E3) but no run has yet produced a receipt whose savings figure was shown to be
wrong. The local runs so far were far too fast to exceed the TTL — calls were
1–8 s apart.

None of the four rows above count towards any `P`. They are the reason the
priors are not near zero, which is a different thing from being evidence that
the prediction came true.

## How FAILURES.md will score these

For each class: did it occur (yes/no) by the detection rule, judged from trace
files and run artefacts only. Brier score computed per prediction and averaged,
with the resolved outcome and the deciding file named for every row. Any
prediction whose rule never became checkable (for example because too few runs
happened) is reported as **unresolved** and excluded from the average, with the
exclusion stated rather than quietly dropped.

---

## I1 — Router state diverges from provider state

**P = __**

**Class.** The router's recorded belief about which model is in use disagrees
with what the provider actually served, in the same run.

**Reason (draft).** The specific hole is closed: `session_start` now seeds the
router from `ctx.model`, with two regression tests. But the class is wider than
the fix. The seeding depends on `ctx.model.id` matching a model declared in
`policy.yaml`, and the trace has a dedicated value for when it does not —
`start:unknown_model_not_in_policy`. A Harbor run is exactly the case that can
produce it, because Harbor selects the model from its own `-m` flag rather than
from our policy. Two further paths write `currentModel` without going through a
traced decision: `applyProviderFallback` (I7's recovery path) and `pin` behind
`/route off`. Each is a place the belief can move without the provider moving.

**Detection rule.** Over every window trace: for each `usage` record, resolve
`engine_input.message_model` to a policy model name, and compare it with
`decision.to_model` from the nearest preceding `call` record. Any mismatch is
an occurrence. Scripted, not eyeballed.

---

## I2 — A provider failure corrupts a routing count

**P = __**

**Class.** A reported routing statistic (switches made, blocked, model mix) is
wrong because a provider error was conflated with a routing decision, in either
direction — under-count or over-count.

**Reason (draft).** The invariant is now explicit: provider errors get their
own trace record with `decision: null`, verified end-to-end in
`observations/G18-switch-count.md`. What keeps the probability off the floor is
that the *driver* is outside our control and frequent: E6 measured 429s on 4 of
11 requests, and the G15 run saw 4 more in one task. Any new code path that
records an error and a decision together would reproduce the class, and
`subtask.ts` (STEP C) introduces exactly such a path — a second place where
decisions are written, at the sub-task boundary. The fallback path in I7 also
changes the model without spending switch budget, which is a count that could
drift the other way.

**Detection rule.** Two parts, either sufficient.
(a) Any window trace record where `provider_error` is non-null **and**
`decision.switched` is true — the defect itself, which should be impossible.
(b) For each window run, compare the receipt's `Switches: made N` against the
number of distinct model transitions in that run's `usage` records; if
transitions > 0 and N = 0, that is an occurrence.

---

## I5 — A reported cost figure is materially wrong

**P = __**

**Class.** A cost or savings number shown to a human (receipt, `/route`) is
wrong about what actually happened, because the aggregation assumed cache
warmth that the run did not have.

**Reason (draft).** The mechanism is measured and not in doubt: the cache
expires at ~300 s (E3 — held at +20 s, gone at +310 s), and the receipt infers
warmth per call from `cache_read > 0`. Whether the class *occurs* depends on
whether any run in the window has a gap longer than the TTL, which is a
property of the task rather than the router. Arguing up: SWE-rebench tasks run
test suites, Harbor adds container work between calls, and a single long gap in
a single run is enough to trip the rule. Arguing down: `--ak max_turns` caps
task length, our local runs were 1–8 s between calls, and the class is only
*visible* on a model that caches at all — `cache_observed: true` currently
holds for the cheap tier only, so a run that stays on strong cannot trip it.

This class is also the one where the router is *correct* and the reporting is
wrong, so FAILURES.md should record any occurrence as a reporting failure, not
a routing failure.

**Detection rule.** Restricted to calls on models with `cache_observed: true`.
An occurrence is a window run containing at least one trace record where
`estimate.cold_cache_reason == "idle_exceeds_ttl"` **and**
`estimate.seconds_since_last_call > estimate.cache_ttl_s`, **and** whose
receipt prints a non-zero `ESTIMATED difference: saved`. In words: the run
demonstrably paid a cold re-warm and the summary still claimed a saving
without accounting for it. Report the count of such runs and, separately, how
many TTL-exceeding gaps occurred overall.

---

## I6 — A signal is mislabelled or silently never fires

**P = __**

**Class.** A step-up or step-down is attributed to the wrong signal, or a
declared signal never fires because its extractor cannot see the evidence.

**Reason (draft).** The highest of the five, on the plain argument that **only
one of six signals has been observed working**. `failing_test_runs_in_a_row` is
verified after the fix in `e846200`; `same_file_edits`,
`turns_without_progress`, `invalid_tool_call` and `broken_output_format` have
never been seen firing against live Pi output (KNOWN_GAPS G15). Two of those
rest on guesses of the same kind that already failed once:
`invalid_tool_call` matches phrases like "invalid argument" in result text, and
nothing has ever matched it. The failure is silent by construction — a signal
that never fires looks exactly like a condition that never occurred — which is
why the class deserves a higher number than the fixed instance would suggest.
The mitigation that lowers it: an unreadable command now refuses to classify
and logs, converting a future silent failure into a visible one.

**Detection rule.** Either of:
(a) a window run containing two or more failing test runs (visible in tool
results) where `engine_input.signals.failingTestRunsInARow` never exceeds 0;
(b) a window step-up whose `rule_fired` names a signal unsupported by that
run's own counters — for example `step_up:failed_commands_in_a_row` on a run
where no `bash` tool call returned an error.
Also report, without scoring, which of the six signals were observed firing at
all during the window; a signal still at zero after the final runs is reported
as unverified in KNOWN_GAPS rather than as a pass.

---

## I7 — The router fails to leave a failing model

**P = __**

**Class.** A run suffers repeated provider errors on one model and the router
neither falls back nor stops, because its own error accounting does not reach
the threshold in `policy.yaml`.

**Reason (draft).** Fixed and regression-tested in `e846200`: only a call that
produced tokens now clears the consecutive-error tally. The reason the number
is not near zero is the environment. Shared-pool 429s are routine here (E6: 4
of 11; G15: 4 in one task), the mid tier was 429ing on 8 of ~10 attempts the
evening before the interim, and the fallback path has **never been observed
completing successfully** — in the one run where it fired, the target was
itself unavailable. So the recovery branch is essentially untested in
production conditions, and `fallbackModel` returns `null` when the failing
model is already the top tier, which is precisely the configuration a Best run
uses when it steps up.

**Detection rule.** A window run where three or more consecutive
`provider_error` records name the same model, `retry_count` never exceeds
`provider_errors.max_retries`, and no `model_select` or decision record naming
a different model follows. Separately report any run that ends with zero
successful calls, which is the user-visible version of the same failure.

---

## Spares, not predicted unless promoted

- **S1 warm-return mispricing** (measured, E2/G20). If promoted, detection
  rule: a window record with `blocked_by` containing
  `warm_cache_below_breakeven` whose `wanted_model` appeared in an earlier
  `usage` record of the same run within that model's TTL.
- **S2 front-of-request edit** (documentation only). Detection rule: on a
  `cache_observed: true` model, `cache_read == 0` on a call with
  `estimate.cache_warm: true` and `prefix_tokens > 1024`, with no intervening
  switch.
- **S3 effort change** (documentation only). Cannot occur while
  `effort.mode: never_change` holds; detection rule would be any trace record
  with non-null `decision.effort`.

## Honest notes for the owner before filling in numbers

1. **The numbers are about classes, not about the four bugs we fixed.** Those
   four are listed above as earlier occurrences and are explicitly not scored.
   Resist letting "we fixed it" drag every `P` towards zero: in each case the
   fix closes one instance and the detection rule covers a family.
2. **I6 should probably be the highest** and **I5 the most uncertain** — I5
   depends on task shape, not on our code, and a short window of fast runs
   could easily contain no TTL-exceeding gap at all.
3. **The window may be thin.** Free tier is 50 requests/day, Harbor extension
   loading is still unproven (G10), and held-out ids do not arrive until
   Friday. Few runs means several rules may be unresolvable; the scoring note
   above says such rows are excluded and declared, not silently dropped.
4. **Three rules can fire on a single trace** (I1, I2, I7), which is
   deliberate — with a small window, a rule needing many runs to resolve is a
   rule that will not resolve.
