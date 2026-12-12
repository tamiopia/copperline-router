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
engines/     types.ts (interface), rules.ts (engine 1, no LLM),
             hosted.ts (engine 2, Jev via OpenRouter; shadow first)
signals.ts   counts in-run evidence; thresholds come from YAML
cost.ts      stay vs switch, break-even, counterfactual
trace.ts     JSONL writer, full schema
commands.ts  /route, /route off, receipt (pure formatters)
yaml.ts      small YAML subset reader (no third-party package)
```

`applyPolicy`, `estimate` and the formatters are pure functions, so the whole
decision path is unit-tested with no Pi, no provider and no clock. 131 tests.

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

## The two routing levels: what the work receives, and what it costs

| Level | When it decides | Context the work receives | What that costs |
|---|---|---|---|
| **1: per call** | at `turn_end`, applied via `setModel`, effective next call | the **whole existing conversation**. After the first call nothing in it is added, removed, reordered or edited (see the exception note below). | the prefix is re-read on the new model. A **read** if that model served a call inside its TTL, otherwise a **write** at 1.25x. Output is priced at the new model's rate. Measured: a return read 1536 of 1597 tokens (E2). |
| **2: sub-task** | at a sub-task boundary | a **fresh context**: a written spec with goal, files in scope, constraints, and what the parent already learned. It does **not** inherit the parent transcript. | a full prefix **write** for the sub-task's own much smaller prefix, and nothing for the parent's — which is why a sub-task boundary is the cheapest moment to switch. The parent's cache is untouched and still warm when it resumes. |

Level 2 is the only place the plugin composes prompt text, and it does so by
building a new context rather than editing the current one — which is why it is
not an exception to the no-prefix-edit rule.

**Corrected in 0.25.0 after the Week Final review.** The earlier wording
claimed the request is never altered. That was false as written. The precise
rule, enforced in code and stated in `policy.yaml` (`context_integrity`):
after the first call the prefix is never edited — no system-prompt change, no
tool-list change, no earlier-message edit. One declared exception exists
**before the first call only**: a single tool-list line appended to the system
prompt (policy 0.22.0), built from the real request tools, the same bytes on
every call, so the cache pays once before a prefix exists. Everything else
(recovery prompts, syntax-check notes, the finish reminder) is a new message
appended at the **end**; earlier bytes are untouched. Level 2 composes text
only for a fresh context (`src/subtask.ts`), never for the live request — so
future sub-task context is separated by construction: it is a new session's
first content, and the parent session's bytes do not change.

## What a switch loses

A switch is not a pure cost event; some context does not survive it. Evidence
from Pi's own documentation, bundled with 1.8.0:

- **Earlier reasoning may not be replayed at all.** `supportsReasoningReplay`
  (default `true`) controls "whether the model accepts reasoning blocks from
  earlier assistant messages. **When false, earlier reasoning is not sent
  back**" (`docs/models-configuration.md`). So switching to a model with this
  disabled silently drops the thinking the previous model produced.
- **Thinking may have to be reformatted.** `requiresThinkingAsText` decides
  "whether thinking blocks must be converted to text blocks with `<thinking>`
  delimiters", and `thinkingFormat` has **eleven** possible values
  (`openai`, `openrouter`, `deepseek`, `zai`, `qwen`, …). Two models in a pool
  can therefore disagree about how reasoning is represented, and a switch
  crosses that boundary.
- **Providers drop reasoning items in normal operation.** The
  `notices.reasoningDrops` setting exists to "show a notice when a provider
  drops reasoning items from a request, such as OpenAI reasoning items after a
  **prefix mismatch** or Anthropic thinking blocks during recovery"
  (`docs/settings.md`). A prefix mismatch is exactly what a switch risks.
- **Tool-call format differs by model.** `requiresNonNullAssistantContent`,
  `requiresAssistantAfterToolResult` and `requiresToolsWithToolHistory` are all
  per-model compatibility flags about replaying tool history.

What the router does about it: it changes the **model only**, never the effort
(`effort.mode: never_change`), which removes the one invalidation we could
cause ourselves. It does not attempt to translate reasoning between formats —
Pi owns that, and duplicating it would mean two implementations disagreeing.

**Not yet verified for our own pool.** We have no trace showing reasoning
actually dropped across one of our switches, because both pool models are
reached through one gateway with one `thinkingFormat`. Recorded as G26 with a
cheap check queued after the first real run.

## How compaction is handled

Compaction rewrites history, so the cached prefix is gone regardless of how
recently a call was made. The plugin subscribes to both
`session_before_compact` and `session_compact` and marks the cache cold in
router state; `cost.ts` then returns `cold_cache_reason: after_compaction`,
which makes every model cold including one used seconds earlier. That is the
correct reading: it is the prefix that changed, not the clock.

Compaction is therefore one of the three cold-cache triggers that make a switch
cheap (`idle_exceeds_ttl`, `after_compaction`, `new_subtask`), and the router
prefers to switch at those moments because the re-warm is owed anyway.

The plugin never performs or alters a compaction, and never edits the summary —
it only observes that one happened.

Caveat: Pi's own `docs/compaction.md` notes that thinking blocks are omitted
from the summarisation request. So a compaction already discards reasoning
before any switch is involved, which is worth separating from switch-caused
loss when reading a trace.

## How the setModel timing was tested

E4 (`observations/E4-setmodel.md`). A read-only probe extension counted LLM
calls in `before_provider_request` and called `pi.setModel` during call N, then
compared `payload.model` — the value actually sent to the provider — on call N
against call N+1, cross-checked against `message_end`'s `message.model`.

- Run 1, `setModel` during call 1: call 1 went out on nvidia, call 2 on liquid.
- Run 2, `setModel` during call 2: calls 1-2 nvidia, calls 3-4 liquid. Run 2
  exists to rule out a first-call artefact.

Conclusion: the change applies at the **next** call and never to the call in
flight, because `before_provider_request` fires after the payload is built.
That is why the decision point is `turn_end` and never inside
`before_provider_request` — deciding there would land one call later than the
trace claims, making the trace wrong.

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

Engine 2 (`hosted`) is built (Phase 6): TypeSafe Jev, called through
OpenRouter's decisions API (`POST /api/alpha/decisions`). Jev does not write
code; it answers two narrow questions with probabilities — is the task
sensitive, and does it need more than one step. A broad "simple or complex?"
question was measured to collapse (Google's test: almost everything routed
to simple), so the questions stay atomic. The state Jev receives is bounded
(task text truncated, touched paths capped, signal counters — never the
conversation, never tool output), and the thresholds live in `policy.yaml`.

Two modes. In **shadow** (the shipped setting) Jev records what it would pick
in the trace (`engine_input.hosted_shadow`) and the rules engine still
suggests, so decisions are unchanged and the shadow picks are the evidence
for trusting Jev. In **active**, the last completed Jev pick is the
suggestion. Either way the policy applies floors after the engine, and any
Jev failure — no key, HTTP error, timeout, malformed answer — falls back to
the rules engine and is traced, never silently swallowed. Engine 2 is the
hosted contrast Engine 1 is measured against; swapping engines needs no
policy-rule change, only `engines.active`.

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
