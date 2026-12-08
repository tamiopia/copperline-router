# POLICY

**Generated from `policy/policy.yaml` by `scripts/gen_policy_md.ts`. Do not edit by hand.**

Policy version: `0.4.0`

This is the readable view of the rules the running plugin obeys. The code
reads the YAML at runtime, so if this document and the router ever disagree,
the YAML is what ran and this file is stale.

## Tiers

Cheapest to strongest: `cheap` -> `strong`

## Models

| Tier | Name | Model id | Effort? | Context | Input $/Mtok | Output $/Mtok | Price basis | Cache observed? |
|---|---|---|---|---|---|---|---|---|
| cheap | cheap | `liquid/lfm-3-1.7b:free` | no | 262,144 | 0.08 | 0.2 | stand-in (for `liquid/lfm-3-1.7b`) | **yes** |
| strong | strong | `nvidia/nemotron-3-ultra-550b-a55b:free` | yes | 1,000,000 | 0.25 | 2 | stand-in (for `nvidia/nemotron-3-ultra-550b-a55b`) | no |

2 of 2 models price as **stand-in**: the model we actually run is free, so the paid listing of the same model is used for estimates. Every figure derived from these is an estimate, never money spent.

## Providers and caching

| Provider | Cache TTL | TTL measured from | Read mult | Write mult | Cache observed? |
|---|---|---|---|---|---|
| openrouter | 300s | request_start | 0.1x | 1.25x | **no** |

## When a decision is made

- Between calls: yes
- Takes effect on: the next call
- Decide inside `before_provider_request`: **no**

## Floors

Applied **after** the engine, so no engine output and no task text can go below them.

| Path | Minimum tier | Why |
|---|---|---|
| `payments/**` | strong | Money movement. A wrong edit here is a financial incident, not a failed test. |
| `auth/**` | strong | Authentication and session handling. Mistakes become security holes. |

## How hard a floor is

A floor-mandated upgrade bypasses the switch gates: **yes**.

If this were off, a spent switch budget or a warm-cache break-even test could block a floor-mandated upgrade, and the session would keep running below a floor — making the floor advisory rather than a floor.

## Step up

Immediate, on first occurrence: `invalid_tool_call`, `broken_output_format`

With hysteresis, only once the threshold is met:

| Signal | Threshold |
|---|---|
| failed commands in a row | 2 |
| failing test runs in a row | 2 |
| same file edits | 3 |
| turns without progress | 4 |

At most 1 tier(s) per step.

## Step down

- Needs 3 clean turns in a row (no failures, progress made)
- Moves at most 1 tier(s) at a time
- Never below a floor: yes

## Switching

- At most 3 switches per task
- At least 2 calls between switches
- Blocked when the cache is warm and expected remaining calls are below break-even: yes (applies to cost-saving downgrades only; an upgrade is justified by a signal or a floor, never by cost)
- Prefers switching when the cache is cold: yes
- Cold-cache triggers: `idle_exceeds_ttl`, `after_compaction`, `new_subtask`
- Every blocked switch is logged with its rule: yes
- Break-even prior: 30 calls per task, 500 output tokens per call
- Break-even may veto: `downgrades_only`. A dearer model never repays its cache re-warm on cost, so with `downgrades_only` an upgrade is never vetoed on cost grounds — it is justified by a signal or a floor. Cost is still priced and traced for it.

## Per-task limits

- **Cost ceiling: 0.5 per task** (basis: `stand-in-estimate`). **Enforced**: once estimated spend reaches it, non-mandatory upgrades are refused and traced as `cost_ceiling_exceeded`. A floor can still exceed it, because a payments change does not get cheaper when the budget runs out — and the trace records it when that happens.
- **Latency target: 20000 ms per call.** **Not enforced** (`latency_target_enforced: false`). Every call is timed against it and the receipt reports how many exceeded it, but latency never gates a decision: there is no evidence here that picking a model on latency improves anything, and a rule invented to satisfy a checklist would be worse than an honest measurement.

Both figures are in stand-in-price dollars, so the ceiling binds on the ESTIMATE rather than on money spent — every model in this pool is free (KNOWN_GAPS G6).

## Effort

Mode: `never_change`. The router changes the model only. On some providers an effort change invalidates the message cache, and there is no measurement here to justify paying that.

## Context integrity

- edit request prefix: **no**
- edit system prompt: **no**
- edit tool list: **no**
- edit earlier messages: **no**
- subtask fresh context allowed: **yes**

## Provider errors

- Retry up to 2 times, honouring `Retry-After`: yes
- On persistent failure, fall back to a model at tier `same` or higher (never a downgrade)
- Counts as a routing switch: **no**
- Traced as: `provider_error`, `retry_count`

## Engines

Active: `rules`. Available: `rules`, `hosted`.

The engine suggests; this policy decides. Swapping the engine does not change any rule above.

- `rules` (no LLM): default tier `cheap`.
  - reads as high-risk: `payment`, `billing`, `auth`, `security`, `migration`, `concurrency`, `race condition`
  - reads as low-risk: `typo`, `rename`, `comment`, `docstring`, `formatting`
- `hosted`: enabled no, model not configured (Phase 6).

