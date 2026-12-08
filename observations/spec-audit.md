# Spec-compliance audit

Repo checked against the Week 1 brief, the final brief/rubric, and the newer
interim spec. 0 requests spent. Run after STEP B, at commit `068b6fa` plus the
fixes made during the audit itself.

**Verdict in one line:** two policy items were genuinely missing (cost ceiling,
latency target) and are now added with code and tests; one item I had recorded
as absent turned out to have real evidence (thinking blocks); and the audit
itself created one new violation (DESIGN.md length) which is flagged rather
than silently fixed.

131 unit tests pass. Policy bumped to **0.4.0**.

---

## 1. `policy.yaml` required items

| Item | Before | Now | Where |
|---|---|---|---|
| allowed models | **yes** | yes | `policy/policy.yaml:49` (`models:`), 2 enabled + 1 disabled record |
| cost ceiling per task | **NO** | **yes, added + enforced** | `policy/policy.yaml:212`; enforced `src/policy.ts:447`; 6 tests `test/policy.test.ts` |
| latency target | **NO** | **yes, added + measured** | `policy/policy.yaml:214`; measured `src/router.ts` (`callsOverLatencyTarget`), reported in the receipt |
| floors | **yes** | yes | `policy/policy.yaml:115` |
| step-up | **yes** | yes | `policy/policy.yaml:135` |
| step-down | **yes** | yes | `policy/policy.yaml:150` |
| no-switch rules | **yes** | yes | `policy/policy.yaml:157` (`switching:` — budget, min calls, break-even, cold-cache triggers) |
| version number | **yes** | yes | `policy/policy.yaml:13` = `0.4.0` |

Two notes on the additions, because the difference is deliberate and a reviewer
should be able to tell it is not laziness:

- **The cost ceiling is enforced.** Once estimated task spend reaches
  `0.50`, non-mandatory **upgrades** are refused and traced as
  `cost_ceiling_exceeded`. Downgrades are never blocked (a downgrade is how
  spending slows), and a **floor still wins** — a `payments/` change does not
  get cheaper because the budget ran out. All three behaviours are tested.
- **The latency target is not enforced**, and says so in the YAML
  (`latency_target_enforced: false`). Every call is timed against it and the
  receipt reports how many exceeded it, but it never gates a decision. There is
  no evidence here that choosing a model on latency improves anything, and a
  rule invented to satisfy a checklist would be worse than an honest
  measurement. If the brief requires enforcement, this is a one-line policy
  change plus a gate, and it should be the owner's call.

Both figures are in stand-in-price dollars, so the ceiling binds on the
**estimate** — real spend is $0 (G25).

## 2. Engine output: model, effort, confidence

**Yes, all three** — `src/engines/types.ts:27-32` (`model`, `effort`,
`confidence`, plus `reason`).

Changed during the audit: `effort` was `null`, which a reader could fairly call
"missing". It is now fixed at `"default"` (`src/engines/rules.ts:94`) so the
contract is visibly complete, with the reasoning stated in DESIGN.md and in the
code comment: the interface carries an effort so a future engine can use it,
but `policy.effort.mode: never_change` means the policy applies nothing,
because on some providers an effort change invalidates the message-level cache
and we have no measurement that would justify paying for that.

Tests updated accordingly: the engine must report **one fixed value for every
input** (`test/engines-rules.test.ts`), while the *applied* effort on every
decision stays `null` (`test/router.test.ts`).

## 3. DESIGN.md required statements

| Required | Status | Where |
|---|---|---|
| per routing level: what context the work receives, and what it costs | **added** | DESIGN.md "The two routing levels" — a table covering both levels |
| what each switch loses (thinking blocks, tool/reasoning format differences) | **added** | DESIGN.md "What a switch loses" — four cited mechanisms |
| how compaction is handled | **added** (was partial) | DESIGN.md "How compaction is handled" |
| how setModel timing was tested | **yes, expanded** | DESIGN.md "How the setModel timing was tested", citing E4 both runs |

## 4. Evidence that Pi drops another model's thinking blocks after a switch

**Found — in Pi's own bundled documentation, not a trace.** Four independent
mechanisms:

1. `docs/models-configuration.md`: `supportsReasoningReplay` (default `true`)
   — "Whether the model accepts reasoning blocks from earlier assistant
   messages. **When false, earlier reasoning is not sent back.** The generated
   catalog disables this for Kimi K3 models, which fail on Converse when it is
   sent."
2. `docs/settings.md`: `notices.reasoningDrops` — "Show a notice when a
   provider drops reasoning items from a request, such as OpenAI reasoning
   items after a **prefix mismatch** or Anthropic thinking blocks during
   recovery." A prefix mismatch is what a switch risks.
3. `docs/models-configuration.md`: `requiresThinkingAsText` — thinking blocks
   may have to be converted to `<thinking>`-delimited text; `thinkingFormat`
   has **eleven** values, so two pool members can disagree on representation.
4. `docs/compaction.md`: thinking blocks are omitted from summarisation
   requests, so reasoning is already discarded at a compaction, before any
   switch is involved.

**What is still missing is our own trace.** Both pool models are reached
through one gateway with one `thinkingFormat`, so we have not observed
reasoning actually lost across one of *our* switches. Recorded as **G26**, with
a **<= 3-request check queued after STEP E**: run a routed task on the cheap
model until `usage.reasoning > 0`, force a step-up, and compare `reasoning` in
`message_end` either side of the boundary. A negative result is worth
recording too.

## 5. README

| Required | Status | Where |
|---|---|---|
| one install command | **yes** | `README.md:34-35` |
| one Harbor run command | **added** | `README.md:45` — `scripts/run_config.sh Best HELDOUT.md`; the script was **missing** and is now written |
| Pi version | **yes** | `README.md:63` — 1.8.0 |
| Harbor version | **added** (was "not yet pinned") | `README.md:66` — 0.28.0, and `run_config.sh` warns at run time on a mismatch |
| adapter | **added** (was "not yet chosen") | `README.md:67` — Harbor's pre-integrated `pi` agent, unmodified |
| credits | **expanded** | `README.md:75-98` |

Credits now state both negatives explicitly, since "not used" is itself a
claim: **Pi's sub-agent example is not used** (`subtask.ts` is written from the
documented API; if any of it is copied later it gets credited with the lines
taken), and **Jev is not used** — it routes once per session in v0.5.0, which
cannot express the per-call and sub-task levels this project requires, and its
published injection behaviour is the thing floors-after-engine exists to defend
against, so adopting it as engine 2 would remove the contrast being measured.

`scripts/run_config.sh` also enforces a safety property the brief implies:
tuning ids land in `runs/tuning/` by destination, not by good intentions, so a
tuning run cannot reach RESULTS.md (CLAUDE.md #4).

## 6. world-notes.md: who is PAGED

**Added** — `interim/world-notes.md` now has a "Who gets paged" table
separating owner from pager for seven parts, plus the two deliberate mismatches
that make the incidents hard:

- **cost-picture failures page nobody** — the savings line has no alert behind
  it, which is why I5 is found by a VP weeks later rather than by on-call;
- **provider outages page the person who cannot fix them** — platform on-call
  is woken for an upstream shared pool they do not control, which is exactly
  the pressure that makes "retry harder" and "pin everyone to one model"
  attractive, both listed as unsafe moves.

## 7. RESULTS plan

**Written as a working script rather than a plan**, since the columns are the
deliverable: `scripts/make_results.py`.

- `cost_provider_usd` — what the provider reported. **$0 on this pool, and $0
  is a measurement, not a gap.**
- `cost_estimate_usd` — the same real token counts priced at stand-in paid
  prices. **An estimate, never money spent.**
- The two are separate columns with a warning block above the table saying
  which is which. Collapsing them would be the easiest way to make this project
  look like it saved money when it spent nothing.
- `missing` is printed where a figure was not measured; never 0.
- A paired A-vs-Best section lists, by task id, where **Best did worse than A**
  rather than summarising it away.

Verified by running it against an empty `runs/`: every measured cell reads
`missing`.

**KNOWN_GAPS entry for "prices paid = $0": added as G25**, deliberately
separate from G6 (which is about the >=3x tier ratio). G25 is the stronger
statement: no saving can be *measured* at all on this tier, so the MEMO
recommendation must say that in those words.

---

## What this audit broke, and did not hide

**G27 — DESIGN.md is now ~259 lines, roughly 5 pages, against the brief's
"<= 2 pages".** The extra length is exactly the material items 3 and 4 above
required it to state. Two brief requirements now pull against each other.

I did not resolve this unilaterally, because restructuring the main design
document is the owner's call. Recommendation: keep DESIGN.md at <= 2 pages of
*decisions* and move the citations and evidence into a companion
`DESIGN-EVIDENCE.md` that DESIGN.md points at — the citations are what make the
claims checkable, and they do not need to be in the summary.

## Items outside this audit's scope, still open

- **G10** — the extension has never been proven to load inside a Harbor
  container. Everything in item 5 above describes a command that has not yet
  produced a trace line from inside Harbor. STEP D is the attempt.
- **G23** — with the mid tier disabled the pool is two models, so there is no
  provider fallback when `strong` is the failing model. A Best run reaches that
  state after any step-up.
- **G15** — four of six signals still unobserved against live Pi output.
- Engine 2 (`engines/hosted.ts`), `subtask.ts` and `scripts/replay.ts` do not
  exist yet; they are STEP C. The policy already names `hosted` in
  `engines.available` and the code **fails loudly** rather than silently
  running a different engine than the policy names
  (`src/index.ts`, the `engineName !== "rules"` guard).
