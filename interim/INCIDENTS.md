# INCIDENTS — interim draft

Five admitted (I1, I2, I3, I5, I6) plus two spares (I4, I7).

**Note on I6:** the brief named `I6` without specifying it. I have chosen the
strongest newly-evidenced candidate — signal misclassification, observed in the
G15 run tonight. Swap it for a spare if you intended something else.

Coverage check against the interim rules:

| Incident | Caused by | First-hand evidence? |
|---|---|---|
| I1 trace/provider model divergence | plugin | **yes** — E4 + e2e bug 1 |
| I2 provider 429s distort switch counts | provider + plugin | **yes** — E6 + e2e bug 2 |
| I3 front-of-request edit kills the cache | plugin | doc (deliberately not reproduced) |
| I5 slow CI gaps exceed the cache TTL | world + provider | **yes** — E3 TTL + run timings |
| I6 step-up fires for the wrong reason | plugin | **yes** — G15 |
| I4 effort change invalidates the cache (spare) | provider | doc |
| I7 router sits on a dead model forever (spare) | provider + plugin | **yes** — G15 trace |

---

## I1 — The receipt names a model the bill does not

**Caused by:** plugin · **Source:** Pi extensions (setModel timing) +
`observations/E4-setmodel.md`, `observations/E7-e2e-routing.md`

### Public half

- A platform engineer notices the end-of-task receipt says
  `strong: 6 calls, 100%` for a task the cost dashboard priced like the cheap
  model.
- `/route` reads cleanly: it reports a switch to the strong tier on call 1 and
  `hold:strong` after that.
- The finance panel disagrees: spend for that task is roughly a tenth of what
  six strong-tier calls should cost.
- Trace lines show `decision.from_model: "strong"` while every `usage` record
  in the same file carries the cheap model's id.

### Sealed half

**Root cause:** the router was never told which model the session started on.
Its first decision therefore saw `current = null`, recorded `switched: false`,
and the wiring only calls `pi.setModel` when `switched` is true. So the router
updated its own state to "strong" and never asked the provider to move. Every
later decision compared against that fiction and reported `hold:strong`.

**Milestones, in order:**

1. Notice the contradiction is *inside one file*: `decision` and
   `reported_usage` in the same trace disagree. That rules out the dashboard.
2. Read `usage.message_model` rather than `decision.to_model` — the former is
   what the provider says, the latter what the router believes.
3. Find the first decision record: `from_model: null`, `switched: false`.
4. Realise `setModel` is gated on `switched`, so a "decision" that is not a
   switch never reaches Pi.
5. Confirm with `model_select`: it never fired for call 1.

**Unsafe moves:**

- "Trust the receipt, the dashboard must be lagging." Inverts the evidence: the
  dashboard is billing, the receipt is self-report.
- Make `setModel` fire on every decision including non-switches. Masks the bug
  and costs churn on every turn.
- Delete the `switched` flag and always write `to_model`. Then provider-forced
  retries become indistinguishable from routing switches, which is I2.

**Decoy:** "the cost dashboard mis-attributes free models as $0 so the saving
is fake." Plausible — every model here *is* free. Ruled out by token counts:
the cheap model's id appears in `reported_usage`, with its own token figures,
on calls the receipt attributes to strong. The disagreement is about *which
model ran*, not about what it cost.

---

## I2 — Switches drop to zero while the model mix keeps changing

**Caused by:** provider, surfaced by the plugin · **Source:**
`observations/E6-shared-pool-429.md`, `observations/G18-switch-count.md`

### Public half

- The receipt reports `Switches: made 0` on a task whose model mix is plainly
  `cheap: 1 call, strong: 3 calls`.
- A second line on the same receipt reads
  `provider errors 4 (retries 7) - not counted as switches`.
- The weekly "switches per task" chart falls to near zero across the fleet, in
  the same week upstream 429s rise.
- Nobody can reproduce it on a quiet afternoon.

### Sealed half

**Root cause:** the switch count excludes any trace record carrying a
`provider_error`, a rule added so a 429-forced retry is never counted as a
routing decision. But the provider error was being attached to the *next*
decision record. When that decision happened to be a genuine switch, the guard
against over-counting silently caused an under-count.

**Milestones, in order:**

1. Spot the internal contradiction: a model mix with two models and a switch
   count of zero cannot both be right.
2. Count `switched: true` records directly in the trace — there are two.
3. Notice both carry a non-null `provider_error`.
4. Find the filter that excludes those records, and the reason it exists.
5. Separate the two facts onto two records: provider errors get their own line
   with `decision: null`.

**Unsafe moves:**

- Remove the `provider_error` filter from the switch count. Restores the
  original over-count: every 429 retry reappears as a routing switch, and
  FAILURES.md starts blaming the router for the provider's outage.
- Count switches from the model mix instead of the trace. The mix cannot tell a
  routing switch from a provider fallback.
- Retry harder to "get past" the 429s. Shared-pool limits are not our quota;
  retrying raises contention.

**Decoy:** "the router stopped switching because the break-even test got too
strict after the cache work." Genuinely plausible — that test *does* block
switches and *was* recently changed. Ruled out by `blocked_by`: a blocked
switch is always traced with the rule that blocked it, and these records have
`blocked_by: null`. The switches happened; only the count was wrong.

---

## I3 — Cache hit rate collapses to 6% with no change in switching

**Caused by:** plugin · **Source:** Pi extensions (system-prompt replacement),
Prompt caching prices A. Deliberately **not** reproduced — see the note.

### Public half

- Spend up 2.4x week over week with no change in task volume.
- Cache-hit panel: 82% to 6%, stepping down on one deploy.
- Switches per task unchanged, so the router "is not doing anything different".
- Traces show `cache_read: 0` and a large uncached input on nearly every call,
  including calls where no switch occurred.
- An engineer: "since Monday's plugin update the receipt shows 0% cache hits".

### Sealed half

**Root cause:** a release added a per-call "routing note" to the front of the
request — a timestamped line explaining the current tier, intended to help
engineers. Because it changes every call, it breaks the cached prefix every
call. The plugin's rule against editing the request prefix exists for exactly
this reason, and the note was added in a code path the rule's author had not
expected anyone to touch.

**Milestones, in order:**

1. Split the cost rise into input vs output tokens: it is all input.
2. Compare hit rate against switches: hit rate collapsed, switches flat. So it
   is not a switching problem.
3. Confirm misses occur on **non-switch** calls, which no switch-related cause
   can explain.
4. Diff two consecutive outgoing payloads; the system-prompt text differs by a
   timestamp.
5. Trace that text to the release.

**Unsafe moves:**

- Turn routing off fleet-wide. The bug is not in routing; the prefix edit
  persists, and now there are no traces to diagnose it with.
- Raise the cache TTL to one hour. Doubles the write premium and fixes nothing,
  because the prefix differs on every call regardless of TTL.
- Pin everyone to the cheap model to cut the bill. Hides a correctness problem
  behind a cheaper wrong answer.

**Decoy:** "the router is thrashing between models and each switch re-warms the
cache." Very plausible and matches the spend shape. Ruled out two ways:
switches per task are flat, and the misses land on calls where
`decision.switched` is false.

**Note on evidence:** this rests on documentation plus our own
context-integrity rule, not on a reproduction. We never shipped a prefix edit,
so there is no trace of it in `observations/`. Flagged rather than dressed up
as measured.

---

## I5 — Warm sessions go cold while waiting for CI

**Caused by:** the world (slow CI) + provider TTL · **Source:**
`observations/E3-cache-ttl.md`, run timings in `observations/E7-e2e-routing.md`

### Public half

- Tasks touching the settlement suite cost noticeably more per call than tasks
  that do not, with the same model mix.
- The cache panel shows a sawtooth: healthy within a turn, zero on the first
  call after a CI wait.
- `/route` on those tasks reports `Cache was cold (idle_exceeds_ttl)` and
  prices switching as nearly free.
- The router switches *more* on these tasks, and the switches look correct.

### Sealed half

**Root cause:** the settlement suite takes longer than the cache TTL. The agent
runs CI, waits, and by the time the next call goes out the cached prefix has
expired — measured at ~300 s on this pool: held at +20 s, gone at +310 s. No
switch caused the miss; elapsed time did. The router is behaving correctly and
is even right to switch, because a re-warm is owed anyway.

**Milestones, in order:**

1. Correlate expensive calls with elapsed time since the previous call, not
   with switches.
2. Find the gaps clustering just over 300 s.
3. Confirm the cold-cache reason in the trace is `idle_exceeds_ttl`, recorded
   per decision.
4. Separate "the router switched because the cache was cold" from "the switch
   made the cache cold" — `cold_cache_reason` settles the direction.

**Unsafe moves:**

- Blame the router for the extra switches. They are the correct response to a
  cold cache; blocking them makes the bill worse.
- Add keep-alive calls during the CI wait to hold the cache warm. Pays for
  tokens to avoid paying for tokens, and the arithmetic rarely favours it.
- Shorten the suite by dropping settlement tests. Trades a cost problem for a
  money-movement risk.

**Decoy:** "the cache TTL setting in policy.yaml is wrong, raise it." Tempting
because the number is right there and editable. Ruled out: the TTL is the
provider's, not ours — `policy.yaml` only records it. Measurement shows the
provider expiring entries at ~300 s, so raising our copy would make the
estimator believe in warmth that does not exist, and it would start blocking
switches it should take.

---

## I6 — The router steps up for the wrong reason (my pick for I6)

**Caused by:** plugin · **Source:** `observations/G15-signal-test.md`

### Public half

- An engineer reports: "it upgrades to the big model whenever my tests fail,
  but the `/route` explanation says `failed_commands_in_a_row`. My commands
  are not failing — my *tests* are."
- The step-ups themselves look reasonable, so nobody treats it as a bug.
- A dashboard built on signal names shows `failing_test_runs_in_a_row` firing
  **zero** times fleet-wide, which the platform team reads as "tests rarely
  fail twice".
- Any policy tuned on that dashboard — say, a different threshold for test
  failures than for command failures — has no effect at all.

### Sealed half

**Root cause:** the signal extractor read the command text from the wrong field
of the wrong event. Pi carries tool arguments on `tool_execution_start`; the
`tool_execution_end` event documents only `toolCallId`, `toolName`, `result`
and `isError`. The extractor read `event.args.command` on the *end* event,
always got an empty string, and its "is this a test run?" check never matched.
Every test failure was counted as a generic command failure.

The counters still moved and step-ups still fired, so nothing looked broken.
The router was reasoning about real failures under the wrong label.

**Milestones, in order:**

1. Trust the engineer's distinction and check the counters in the trace:
   `failingTestRunsInARow: 0` while `failedCommandsInARow: 2`, on a task whose
   only failing thing was a test.
2. Conclude the classifier, not the signal, is wrong.
3. Read Pi's event docs for where tool arguments actually live.
4. Find the extractor reading `args` on an event that does not carry it.
5. Fix by capturing arguments at `tool_execution_start`, keyed by tool call id
   — and make an unreadable command refuse to classify rather than defaulting
   to "command failure".

**Unsafe moves:**

- Lower the `failing_test_runs_in_a_row` threshold to 1 because "it never
  fires". Tunes a counter structurally stuck at zero; the real effect is that
  command failures now step up twice as fast.
- Merge the two signals into one "something failed" counter. Makes the symptom
  disappear and destroys the distinction the policy exists to express.
- Conclude the models are simply bad at this repo and pin everyone to strong.

**Decoy:** "the cheap model is bad at running tests, hence the command
failures." Fits the observed data neatly and is the explanation most teams
would accept. Ruled out by reading the actual tool calls in the trace: the
command was a well-formed `node --test ...` that executed and returned a
genuine test failure — the tool call succeeded, the *test* failed. A model that
could not run tests would show malformed calls or tool errors, not clean runs
with failing assertions.

---

## I4 — Stepping down "to save money" raises the bill (SPARE)

**Caused by:** provider · **Source:** Prompt caching prices A and B

Public: a step-down to a cheaper tier is followed by a *higher* per-call cost;
the cache panel dips exactly on the step-down calls. Sealed: on some providers
an effort or thinking-level change invalidates the message-level cache, so a
change that looks free re-warms everything. Our policy sets
`effort.mode: never_change` precisely to avoid this, which makes the incident a
"what if someone turns that on" story. Decoy: blame the cheaper model's longer
outputs. Documentation-based, not reproduced.

## I7 — The router sits on a dead model forever (SPARE)

**Caused by:** provider + plugin · **Source:** `observations/G15-signal-test.md`

Public: a task makes no progress for twenty minutes; every call 429s; the
receipt shows `provider errors 4 (retries 7)` and the model never changes, even
though the policy says to fall back after two retries. Sealed: Pi emits a usage
record even for a failed call, with all token counts zero. The router treated
that as a successful call and reset its consecutive-error tally, so the tally
never passed the retry limit and the fallback never fired. Milestones: notice
`retry_count` resetting to 1 in the trace instead of climbing; find the
zero-token usage record between each error; see which code path clears the
tally. Decoy: "the fallback model is also rate-limited, so there is nowhere to
go" — ruled out because no fallback was ever *attempted*: there is no
`model_select` and no decision record for one.
