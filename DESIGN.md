# DESIGN — Copperline Router (draft, Phase 3/5)

A model-routing plugin for the Pi coding agent. An **engine** suggests a model,
a **policy** decides and enforces floors, and every switch is **priced against
the warm prompt cache** before it happens. Each decision is one JSONL line,
explained by `/route`, summarised in a receipt, and switched off with
`/route off`.

`policy/policy.yaml` is the single source of truth; `POLICY.md` is generated
from it. Nothing in TypeScript encodes a rule that is not in the YAML.

## Shape

```
index.ts     registers Pi hooks only; no decision logic
router.ts    session state; runs engine -> cost -> policy -> trace
policy.ts    loads/validates YAML; applyPolicy() is pure
engines/     types.ts (interface), rules.ts (engine 1, no LLM)
signals.ts   counts in-run evidence; thresholds come from YAML
cost.ts      stay vs switch, break-even, counterfactual
trace.ts     JSONL writer, full schema
commands.ts  /route, /route off, receipt (pure formatters)
yaml.ts      small YAML subset reader (no third-party package)
```

`applyPolicy`, `estimate` and the formatters are pure functions, so the whole
decision path is unit-tested with no Pi, no provider and no clock. 102 tests.

## When a decision happens

Between calls. E4 established that `pi.setModel` applies at the **next** LLM
call: the call in flight is unaffected because `before_provider_request` fires
after the payload is built. So the router decides in `turn_end`, when the
turn's outcome is known and the next request has not been built, and
`setModel` lands on the following call.

We never decide inside `before_provider_request`. Doing so would apply one call
later than the trace claims — the trace would be wrong, which is worse than
being slow.

## Decision order

1. **Engine suggests** a model from ticket keywords, touched paths and signals.
2. **Signals** may raise it (step up) or, after clean turns, lower it one tier.
3. **Floors** raise the result. Applied last, so no engine output and no task
   text can undercut them (CLAUDE.md #7).
4. **Switch gating** may refuse a non-mandatory switch.

With no signal either way the engine may *escalate* but not *cheapen*: dropping
a tier has to be earned by clean turns. That stops engine jitter from
thrashing the model between calls.

### Two rules derived while building, not handed down

Both are consequences of the owner's rules rather than new policy, and both are
regression-tested:

- **A floor-mandated upgrade bypasses switch gating.** If a switch budget or a
  break-even test could block it, the session would keep running below a floor
  and the floor would be advisory. `mandatory` is judged against the tier we
  land on, not against whether the engine happened to agree.
- **The break-even test applies only to downgrades.** A dearer model never
  breaks even on cost, so pricing an upgrade as if it had to repay itself
  disabled step-up entirely — found as a live bug when wiring the router. Cost
  is still priced and traced for upgrades; it is just not a veto.

## Signals and hysteresis

Step up immediately on `invalid_tool_call` or `broken_output_format`: the model
is not following the protocol, and waiting for a second instance wastes a call.
Otherwise thresholds must be met: 2 failed commands in a row, 2 failing test
runs in a row, 3 edits to one file, or 4 turns without progress.

Hysteresis lives in the reset: after a step-up the counters that fired are
cleared, so the same evidence cannot ratchet the model up twice. Step down
needs 3 clean turns (no failures, progress made), one tier at a time, never
below a floor.

## Switch economics

A switch is not free even to a cheaper model, because the new model starts cold
and must write the prefix again. Per call:

```
stay   = prefix x in_price(from) x (warm ? read_mult : write_mult) + out x out_price(from)
switch = prefix x in_price(to)   x (target_warm ? read_mult : write_mult) first call,
         read_mult after                                            + out x out_price(to)
break-even = 1 + ceil(up_front_extra / saving_per_call)
```

**Warmth is per model, not per session.** E2 measured that a cached prefix is
held per model and survives being switched away from: liquid read 1536 of 1597
tokens after an intervening nvidia call, while nvidia read 0 on the same
prefix. So the router tracks `last_call_at` for each pool member, and a switch
to a model still inside its own TTL is priced as a **read**. Pricing every
switch as a write made the break-even test refuse exactly the cheap return it
should have taken (this was G20). A first visit still pays the write, and
compaction or a new sub-task makes every model cold because the prefix itself
has changed.

A switch is blocked when the cache is warm and expected remaining calls are
below break-even; it is preferred when the cache is already cold, because the
re-warm is owed anyway — idle past the TTL, after compaction, or at a new
sub-task. Limits: 3 switches per task, 2 calls minimum between switches. Every
blocked switch is traced with the rule that blocked it, so "did nothing" is
always distinguishable from "chose to stay".

TTLs, prices and multipliers live in `policy.yaml`. TTL is measured from
request **start**, not response end; measuring from the response would
overstate warmth and skip switches we should take.

## Honesty about the numbers

Every model we can run is free (0/0), so a measured saving is meaningless
(G6). `policy.yaml` carries the **paid list price of the same model** as a
`stand-in`, and every figure derived from it is labelled an estimate in
`/route`, in the receipt and in the trace's `unit` field. The receipt separates
three things: provider-reported cost (real, currently $0), estimated actual
cost (real token counts at stand-in prices), and the estimated counterfactual
of staying on the strong model.

E1 measured `cached_tokens: 0` on byte-identical prefixes, so the cache
multipliers are unvalidated here and the receipt says so rather than printing
0% as if it were a result (G5).

## Context integrity

The plugin never edits the request. Every `before_provider_request`,
`message_end` and `turn_end` handler returns `undefined`, which Pi defines as
"unchanged". No system-prompt replacement, no tool-list change, no rewriting of
earlier messages — any front-of-request change is a cache miss on every call.
Effort is never changed either (`effort.mode: never_change`): on some providers
an effort change invalidates the message cache, and we have no measurement to
justify paying that. Phase 6 sub-task specs will assemble a **fresh** context
rather than editing this one, which is why they are not an exception.

## Provider failures are not routing decisions

Free models sit on shared upstream pools and return 429 regardless of our quota
(E6: 4 of 11 requests). So: retry up to twice honouring `Retry-After`; if it
persists, move to another model at the same tier or higher — never downgrade to
recover from someone else's outage. These carry `provider_error` and
`retry_count`, `decision.switched` stays false, and switch counts exclude them.
Without that, a forced retry would look identical to a routing switch and
FAILURES.md would blame the router for failures it did not cause.

## Engines

Engine 1 (`rules`) is deterministic and makes no network call: keywords from
YAML, touched paths, and session signals. Paths outrank words because they are
evidence of what the run is touching rather than what the ticket claims, and
high-risk words outrank low-risk ones because the cost of being wrong is
asymmetric — a needlessly strong model costs money, a needlessly weak one on a
payments change costs correctness.

The engine is deliberately allowed to suggest `cheap` for a floored path. The
floor, not the engine, is the guard; keeping the suggestion honest is what lets
`/route` show what the engine actually thought.

Engine 2 (`hosted`) is Phase 6. The interface exists and `policy.engines`
already names it; `active` must currently be `rules` and the code fails loudly
rather than silently running a different engine than the policy names.

## Known limits (see KNOWN_GAPS.md)

- Prefix tokens are estimated at ~4 chars/token from the serialized payload,
  not counted by a tokeniser (G14).
- Per-model warmth assumes the TTL is refreshed on use, which matches the
  published behaviour but is untested here (G20's remaining note).
- `expected_total_calls_per_task` is a flat prior in YAML, not learned (G13).
- Signal extraction matches Pi's tool names and output text heuristically;
  a renamed tool would silently stop producing signals (G15).
- The owner's private hand-computed cost cases have not been run against
  `cost.ts` yet (G16).
- Extension loading inside Harbor is still unproven (G9, G10).
