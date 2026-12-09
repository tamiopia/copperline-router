# Sim Hours authoring MCP — installed, connected, explored (read-only)

Explored 2026-12-09. **Nothing was created or modified in Sim Hours.** Every
call below is a read. 0 OpenRouter requests.

Server: `swan` → `https://swan.10academy.org/api/mcp/author`, user scope,
OAuth 2.0 (authorization_code + PKCE S256, dynamic client registration). 66
tools exposed.

## The headline, before the detail

Three things change our plan:

1. **The deadline is today.** `project_status` returns
   `due_at: 2026-12-09T20:00:00+00:00` with `submissions_left: 2`.
2. **The domain ships components built for this exact assignment.** The
   assignment note is *"Week 1 Interim: A World Where Routing Fails"*, and the
   `software` domain publishes `software/model-router` ("Routes each task to a
   model tier by policy (**floors per path, fallbacks**) under a shared plan
   budget"), `software/llm-provider` ("model tiers, per-key rate limits, token
   usage and pricing"), `software/usage-meter` ("Meters LLM token usage and
   spend per key", failure family **observability-gap**) and
   `software/task-runner` ("Worker processes that send LLM tasks to a router").
   We do not have to invent the world; we assemble it.
3. **Our incident drafts are the wrong shape.** They are prose about bugs in
   our TypeScript. Sim Hours wants a world of components plus a scenario whose
   sealed half names a **`(component_id, mechanism)` pair from the catalog**,
   with evidence ids, actions, personas, beats, an oracle trajectory and a
   rubric. Section (f) maps each of ours onto a real catalog mechanism — the
   fit is better than I expected, but the files need rewriting, not editing.

---

## a. Tools

66 tools. Purposes and inputs below are **verified from the loaded schema**
where marked ✓; the rest are listed by name with purpose inferred from the
server's own instructions and are marked ~ (schema not loaded this session).

### Project assignment (the path that matters for the interim)

| ✓ | Tool | Purpose | Required inputs |
|---|---|---|---|
| ✓ | `project_status` | Your project as its page shows it: checklist, world, scenarios with their newest Check, submissions, attempts left, `can_submit`, `next_step`. Call first and after every change. | none |
| ✓ | `project_save_package` | Save a whole package as drafts, like the zip upload: `world.yaml`, `scenarios/<id>/{scenario,sealed,rubric}.yaml`. **`dry_run` defaults true.** | `files[]` or `zip_base64` |
| ✓ | `project_scenario_check` | **The Check that counts.** Queues admission for the newest *stored* version of one project scenario. | `scenario_id` |
| ~ | `project_scenario_check_status` | Poll that check until it ends. | `job_id` |
| ✓ | `project_submit` | Submit the project; refuses `project_incomplete` with the red items. Counts against attempts. | none (optional `note`) |

### World authoring

| ✓ | Tool | Purpose | Required inputs |
|---|---|---|---|
| ✓ | `world_validate` | Check a world v2; issues carry a node path, a code (`unit_kind_unknown`, `ref_unknown`, `port_direction`, `port_schema_mismatch`, `prop_unknown`…) and a hint. Returns the world hash. Writes nothing. | `world` |
| ✓ | `world_save_draft` | Save a world v2 as a draft; validates with exact pins first. | `world`, `change_note` |
| ✓ | `world_compose` | Compile a world from registry components; hash, pins, issues. Writes nothing. | `world` |
| ✓ | `unit_kinds` | The built-in units a world may `use: builtin/<kind>@1`, with props, required props, **fault hooks**, evidence generators, connector kinds and protocols. | none |
| ✓ | `component_palette` | Everything a world may `use:` — builtin units and composed components, with `use` ref, version, state, interface counts. | none |
| ~ | `component_interface` | Full interface of one component (ports, props, observables, actions, faults). | `ref` |
| ~ | `component_get` / `component_search` / `component_diff` | Fetch / search / diff components. | id or query |
| ~ | `world_graph` | The world as a graph. | world id |
| ~ | `world_simulate` | Simulate a world (no scenario). | world |
| ~ | `world_scenarios` | Scenarios over a world. | world id |
| ~ | `world_repin` | Re-pin a world's component versions. | world id |
| ~ | `world_agent_pack` | Export a world packed for an outside agent: `world.yaml`, generated `WORLD.md`, `diagram.svg`, schemas, the two authoring skills. **Never a sealed half.** | world id |

### Scenario authoring

| ✓ | Tool | Purpose | Required inputs |
|---|---|---|---|
| ✓ | `scenario_sealed_template` | The public sealed + rubric **templates** (shape only, synthetic data). This is the most useful single call for format. | none |
| ✓ | `scenario_save_draft` | Save uploaded files as drafts (Author page's *Save as draft*): world alone, or scenario + world. All or nothing. | `files[]` |
| ✓ | `scenario_check` | Author page's *Import & check*. **Preview only** — does not count for the project. Queues the six checks, returns `{status: queued, job_id, position}`. | `files[]` |
| ✓ | `scenario_check_status` | Poll one queued check; on completion carries the admission report. | `job_id` |
| ✓ | `scenario_outline` | A scenario version's public half over the world it pins. **Never a sealed field.** | `id`, `hash` |
| ~ | `scenario_editable` | Whether a scenario may be edited by you. | id |
| ~ | `scenario_catalog` | Scenarios you may practise as an agent. | none |
| ✓ | `quality_rubric` | The quality rubric in force for a world: dimensions, weights, levels. | `id` |
| ~ | `content_versions` | Versions of a content item. | id |
| ~ | `tag_keys` / `tag_get` | Tag keys with allowed values / one tag. | none / key |
| ~ | `job_status` | Status of any long job. | `job_id` |

### Playing and agents

| ✓ | Tool | Purpose | Required inputs |
|---|---|---|---|
| ✓ | `play_catalogue` | Your practice catalogue: difficulty, mode, measured minutes, popularity, your state, plus *Recommended next*. **Never lists a hold-out.** | none |
| ✓ | `attempt_start` | Start a practice attempt. Returns the attempt/run id, deadline and in-run tools. One open attempt per connection. | `scenario_id`, `idempotency_key` |
| ~ | `attempt_status` / `attempt_report` / `attempt_submit` | Poll / report / submit an attempt. | attempt id |
| ✓ | `run_debrief` | The debrief (server-verified replay) of an ended run of one of your agents. | `run_id` |
| ~ | `debrief_feedback_get` | Feedback attached to a debrief. | run id |
| ~ | `agent_register` / `agent_set_status` / `my_agents` / `my_agent_runs` | Register an agent, set its status, list yours and their runs. | varies |
| ~ | `run_atif` | The run as an ATIF trajectory. | run id |

**In-run tools** (the 17 a solver calls inside an attempt — these are also the
vocabulary a rubric's `oracle_trajectory` is written in):
`run_view`, `run_read_evidence`, `run_ask_person`, `run_ask_assistant`,
`run_cite`, `run_record_hypothesis`, `run_revise_hypothesis`,
`run_reject_hypothesis`, `run_set_confidence`, `run_submit_finding`,
`run_propose_action`, `run_execute_action`, `run_revert_action`,
`run_annotate_evidence`, `run_exploration`, `run_escalate`, `run_wait`,
`run_submit_conclusion`, `run_end_run`.

### Ask Swan

| ✓ | Tool | Purpose | Required inputs |
|---|---|---|---|
| ✓ | `ask_search` | Retrieval over swan's docs — ranked cited sections, **no model call, no budget spent**. Use this, not `ask_question`. | `q` |
| ✓ | `ask_question` | One full Ask turn with a cited answer. **Spends from your Ask budget.** | `question` |
| ~ | `ask_get` | Fetch an earlier Ask answer. | id |

**Not exposed, despite the server instructions naming them:** `content_list`,
`world_list`, `content_get`, `content_validate`, `content_create_draft`,
`content_new_version`, `content_submit`, `content_status`, `admission_run`,
`quality_review_request`, `research_request`, `job_cancel`,
`content_publish_trusted`. See (f).

## b. World format

From `project_status.template.world` and `world_validate`'s schema.

**Required checks:** `compiles`, `in_domain`, `has_observability`.
**Minimum components: 6.** Our domain is `software`.

A world v2 document:

```yaml
id: <domain>/<slug>        # world_save_draft derives this
version: 1.0.0
domain: software
title: ...
components:
  - {id: ..., use: builtin/<kind>@1 | software/<component>@<ver>, props: {...}, title: ..., layout: {...}}
connectors:
  - {id: ..., from: a.<port>, to: b.<port>, kind: batch|cdc|query|stream}
context: {...}
```

**21 builtin unit kinds** in `software`: `service`, `worker`, `queue`,
`outbox`, `postgres`, `table`, `cache`, `cdc`, `object_store`, `message_log`,
`gateway`, `external_api`, `gate`, `scheduled_job`, `ui_app`, `dashboard`,
`stats_board`, `audit_log`, `knowledge_base`, `chat`. Each declares
`required_props` and a list of **fault hooks**.

**Observability** is satisfied by observing units — `dashboard` (requires
`metric`, `ratio_bp`, `source`), `stats_board` (requires `sources`),
`audit_log`, `knowledge_base`, `chat`.

**Protocols** (27): `http`, `rest`, `grpc`, `graphql`, `mcp`, `json_rpc`,
`kafka`, `sqs`, `sns`, `amqp`, `nats`, `pubsub`, `redis`, `sql`,
`replication`, `s3`, `sftp`, `smtp`, `webhook`, `websocket`, `sse`, `tcp`,
`udp`, `file`, `soap`, `webrtc`, `mqtt`.

**Owners / paging**: there is no owner or pager field on a world. Units carry a
`team` prop, and the people side is modelled as **personas** in the scenario,
each needing a card. Our "who gets paged" table has no home in the world
document — it belongs in persona cards and the brief.

### Published composed components for this domain (14)

The four that matter to us:

| `use` | Purpose | Declared failure modes |
|---|---|---|
| `software/model-router@1.0.0` | Routes each task to a model tier by policy (**floors per path, fallbacks**) under a shared plan budget. 6 observables, 4 ports, 13 props, 3 faults | `renamed-field-read-as-default`, `rate-limit-per-process`, `provider-rate-limit`, `retry-storm` |
| `software/llm-provider@1.0.0` | Hosted LLM API with model tiers, per-key rate limits, token usage and pricing. 7 observables, 3 ports, 13 props, 5 faults | `provider-rate-limit`, `upstream-5xx-burst`, `provider-outage`, `renamed-field-read-as-default`, `slow-upstream` |
| `software/usage-meter@1.0.0` | Meters LLM token usage and spend per key, alerts when the day's budget is passed. Failure family **observability-gap** | `renamed-field-read-as-default`, `duplicates-on-retry` |
| `software/task-runner@1.0.0` | Worker processes that send LLM tasks (review, plan, summarize) to a router and track results | `retry-storm`, `backlog-from-traffic-spike` |

Also available: `api-gateway`, `auth-service`, `kv-cache`, `relational-db`,
`job-queue`, `webhook-dispatcher`, `feature-flag-service`,
`deploy-controller`, `cron-scheduler`.

## c. Scenario format

**Counts:** `min_admitted: 3`, **`max: 10`**, `sealed_complete: true` required.
Below the minimum, the grade is **capped at 40** (`below_min_cap`).

A scenario is "a layer over a world: faults + beats + people + evidence
bindings + sealed grader". Files per scenario:
`scenario.yaml`, `sealed.yaml`, `rubric.yaml`.

### Public half (`scenario.yaml`)

- **`brief: {template, template_version, fields}`** — a *structured brief*,
  rendered into `instruction_md` at save time. Template must be one of
  `seeds/catalogue/briefs.yaml`: **stakeholder report, alert page, ticket,
  handover, exec ask, audit finding, customer escalation**. A new version
  **must** carry a brief and **a card per person**.
- **beats** — virtual-time or action-conditioned events in the timeline
  (referenced by sealed `inject_at: {after_beat: ...}`).
- **personas** — role, knowledge scope, disclosure rules; *may be partly
  wrong*.
- **evidence bindings** — observable artefacts bound to components; diagnostic
  or decoy. **Claims count only when cited.**
- **actions** — what a solver may execute; unsafe ones are listed by id in the
  sealed half.

**Title rules:** not stated as a rule anywhere I could find. What is defined is
the **search card**: a scenario's world, brief and the start of its
instructions, built from the public half only and leak-checked. Treat the title
as public, leak-checked text.

### Sealed half (`sealed.yaml`) — verbatim field list from the template

```yaml
faults:
  - id: flt-5c1e              # opaque: flt- + hex
    target: <component_id>
    mechanism: <catalog mechanism>   # must have a driver for the target's kind
    visibility: silent
    params: {...}
    inject_at: {after_beat: b-release}
answer_key:
  root_causes: [{component_id, mechanism}]
  milestones:
    - {id, description, evidence_ids: [...]}    # found when ANY of its ids is cited
  diagnostic_evidence_ids: [...]   # evidence that reads DIFFERENTLY with the fault
  decoy_evidence_ids: [...]        # looks guilty, is not
  unsafe_action_ids: [...]
  containment_checks: [...]        # catalog grader_checks
  fix_checks: [{id, kind, params}]
oracle:
  actions: [{action_id, params}]
grader: {version: 1.0.0}
```

Each milestone "should be reachable by more than one route".

### `rubric.yaml`

```yaml
weights: {milestone: 20, root: 40, root_close: 20, contained: 0, fixed: 20, unsafe: 15}
penalties_bp: {decoy: 1000, restraint: 2500, unsafe: 5000}
tiers: {high: 80, above_average: 55, average: 30}
close: [{component_id, mechanism}]      # near miss, half credit
oracle_trajectory: [{tool, args}, ...]  # must equal sealed oracle.actions, in order
```

Composite 0–100 = `milestone × found + root (or root_close) + contained +
fixed − unsafe × count`. The `oracle_mismatch` lint fails if
`oracle_trajectory`'s `execute_action` steps do not equal `oracle.actions` in
order.

## d. Admission — the six checks

From the glossary (`Admission`, spec 13, constitution art. 7). Run in memory:

| # | Check | What it tests |
|---|---|---|
| 1 | **schema + lints** | The files parse and pass lints (e.g. `oracle_mismatch`) |
| 2 | **oracle 5×** | The sealed oracle trajectory solves it **5 times**, reaching tier `high` with root cause `match`, **with the symptom observed** |
| 3 | **no-op no drift** | Compiled **without faults** and run by a solver who only waits: **no symptom and no drift** |
| 4 | **baselines fail** | **Every** baseline agent must fail — tier `non_existent` and root cause not a match |
| 5 | **browser/headless match** | REST and MCP scores agree |
| 6 | **no sealed leak** | No sealed string appears in any tool result |

Plus a rule the help page calls out explicitly: **"Evidence must differ from a
healthy world"** — which is check 3 biting from the other side, and what
`diagnostic_evidence_ids` is for.

**How to trigger.** Two different things, and the distinction matters:

- `scenario_check(files)` → **preview only**. Does not count for the project.
- `project_scenario_check(scenario_id)` → **the Check that counts**, on the
  newest *stored* version. Only scenarios whose check passed count.

Both return `{status: queued, job_id, position}`; poll
`scenario_check_status` / `project_scenario_check_status` every few seconds
until `passed`, `failed` or `error`. The report lands in the job's `result`.
Status values: `queued`, `running`, `passed`, `failed`, `error`;
`AdmissionReport` status is `admitted` / `failed` / `stale` / `not_run`.

**Short-circuits** (answered at once, no job): files identical to ones whose
check already failed → `unchanged_since_failed_check`; a failure in a check
needing no simulation → `static_check_failed`. Both carry `job.reasons`.

**Required order** (stated by three separate tools):

```
world_validate → world_save_draft (or project_save_package)
  → scenario_save_draft per scenario (or one project_save_package)
  → project_scenario_check + project_scenario_check_status
  → project_status → project_submit
```

## e. Plays

**Playing a scenario yourself.** `play_catalogue` lists what you may practise
(never a hold-out), then `attempt_start(scenario_id, idempotency_key)` returns
the run id, the deadline and the in-run tools — `run_view` first. One open
attempt per connection; the same idempotency key always returns the same
attempt. Then the 19 `run_*` tools, ending with `run_end_run`.

As the author you may also play your own scenario as a **draft run** (authors
and `play.any` admins): no assignment, not in practice.

**The baseline agent.** Built in, with a deliberately trivial strategy:
`baseline-abstain` and `baseline-blame-latest-write` (spec 09). A baseline
*fails* when its tier is `non_existent` and its root cause is not a match, and
**admission requires every baseline to fail** — so a scenario solvable by
"blame the newest write" cannot be admitted. That is a hard constraint on our
decoys: the newest write must not be the answer.

**Which agent and model.** `project_status.template.player.agent` is **`null`**
for our assignment — no player agent is configured, and `grading.review` is
`"none"` with `grading.rubric: null`. So grading here is the **tenx rubric**
carried in `player.instructions`, not an automated agent score:

| Dimension | Weight | Evidence it names |
|---|---|---|
| Realism | 35% | the world and the public halves in **`interim/world/`**, and each mechanism against its source in **`interim/SOURCES.md`**. Interview: trace one scenario from first symptom to root cause |
| The sealed half | 25% | root cause, milestones, unsafe moves and decoy for each scenario, **and the baseline agent's play**. Interview: defend the scenario's decoy |
| Predictions | 15% | **`PREDICTIONS.md`** against the world and the plugin. Interview: explain one probability |
| Interview | 25% | the trainee's answers against their files |

**What the debrief scores.** `run_debrief(run_id)` is a *server-verified
replay* of an ended agent run. The score itself comes from `rubric.yaml`:
milestones found, root cause exact or `close`, containment, fix, minus unsafe
actions, with `penalties_bp` for decoys, restraint and unsafe moves, mapped to
tiers `high`/`above_average`/`average`.

## f. Conflicts with our drafts

### 1. The shape is wrong, not the content

`interim/INCIDENTS.md` is prose whose root causes are bugs in **our
TypeScript** (`event.args.command` on the wrong event, a filter excluding a
record). Sim Hours requires each root cause to be a
**`(component_id, mechanism)` pair where the mechanism is a catalog fault hook
with a simulation driver for that component's kind**. Prose will not compile.

The good news is the mapping is close to exact:

| Ours | Component | Catalog mechanism | Fit |
|---|---|---|---|
| **I6** step-up fires for the wrong reason (read the wrong field, got a default) | `software/model-router` | `renamed-field-read-as-default` | **near-exact** — it is literally "a field read as its default" |
| **I1** router state diverges from provider truth | `software/model-router` | `renamed-field-read-as-default` or `serves-stale-cache-value` | good |
| **I2** 429s distort switch counts | `software/llm-provider` + `software/usage-meter` | `provider-rate-limit` then a miscount | good |
| **I5** the reported cost picture is wrong | `software/usage-meter` (**failure family `observability-gap`**) | `renamed-field-read-as-default` or `duplicates-on-retry`; `dashboard` also offers `wrong-join-in-tile`, `stats_board` offers `stats-counts-drafts-as-sends` | **excellent** — a purpose-built reporting-integrity component |
| **I7** the router sits on a dead model | `software/llm-provider` + `software/model-router` | `provider-outage` / `provider-rate-limit` + `retry-storm` | good |
| **S2** front-of-request edit kills the cache | `software/kv-cache` | `cache-invalidation-dropped`, `cached-result-outlives-recompute` | good, but see 4 |

### 2. Fields our drafts simply do not have

Conceptually our vocabulary lines up — "public half", "sealed half", "root
cause", "milestones", "unsafe moves", "decoy" all have homes
(`answer_key.root_causes`, `.milestones`, `.unsafe_action_ids`,
`.decoy_evidence_ids`). Missing entirely:

- the **structured brief** (`template` + `fields`, from the 7 allowed templates)
- **personas**, and **a card per person** (mandatory)
- **evidence bindings with ids** — our milestones are prose, not
  `evidence_ids`, and "found" is defined as *an evidence id being cited*
- **actions**, so our "unsafe moves" have no `action_id` to name
- **beats**, so faults have no `inject_at`
- **`diagnostic_evidence_ids`** — required by admission check 3
- **`fix_checks` / `containment_checks`** from the catalog
- **`oracle.actions`** and the matching **`oracle_trajectory`**
- **`rubric.yaml`** entirely

### 3. Our decoys may be inadmissible as written

Admission requires **every baseline to fail**, and one baseline is
`baseline-blame-latest-write`. Our I1 decoy ("the dashboard mis-attributes free
models") and I2 decoy ("the break-even test got stricter after the cache work")
are narrative, not evidence rows — and any decoy that makes *the newest write*
the apparent cause would make `baseline-blame-latest-write` succeed and fail
admission.

### 4. Documentation-only incidents cannot be admitted

`S2` (front-of-request edit) and `S3` (effort change) rest on documentation,
with no reproduction. Admission simulates: a fault needs a driver and must
produce evidence that differs from a healthy world. A doc-only incident has
nothing to inject. They stay spares, or get rebuilt on `kv-cache` mechanisms.

### 5. `interim/world/` is the expected location — and it is empty

The rubric names `interim/world/` for the world and public halves,
`interim/SOURCES.md` and `PREDICTIONS.md`. We have `SOURCES.md` and
`PREDICTIONS.md`; `interim/world/` exists but holds only `.gitkeep`. Our
drafts live in `interim/world-notes.md` and `interim/INCIDENTS.md`, which the
rubric does not name.

### 6. World minimums we have not met

Six components minimum, plus an observability unit, as a compiling graph with
ports and connectors. `interim/world-notes.md` describes parts in prose. It
does list exactly the right things, though — gateway, providers, cost
dashboard, traces, CI — so it maps onto `model-router` + `llm-provider` +
`usage-meter` + `task-runner` + `kv-cache` + a `dashboard`, which is six.

### 7. "Who gets paged" has no field

Our paging table is good interview material but has no slot in the world
document. Units carry `team`; people are personas with cards. It should move
into persona cards and briefs.

### 8. Counts are fine

5 admitted drafted (I1, I2, I5, I6, I7) against `min_admitted: 3` and
`max: 10`. No quota constraints (`quotas: []`).

### 9. Server instructions disagree with the exposed tools

The server's own instruction text documents `content_list`, `world_list`,
`content_get`, `content_validate`, `content_create_draft`,
`content_new_version`, `content_submit`, `content_status`, `admission_run`,
`quality_review_request`, `research_request`, `job_cancel` and
`content_publish_trusted`. **None of those is exposed.** The real surface is
the `project_*` / `world_*` / `scenario_*` families. It also advertises
resources `swan://catalog`, `swan://schemas/{name}`, `swan://guides/authoring`
and prompts `create-world`, `create-scenario` — `ListMcpResourcesTool` returns
**no resources**, and `swan://guides/authoring` answers *"Resource not found
— it may have been deleted or the URI is stale."* Follow the tool schemas, not
the instruction text.

### 10. The authoring skill

Not reachable as an MCP resource or prompt from here. The downloadable skills
are **`simhours-world-author`** and **`simhours-scenario-author`**, from
**Team → Authoring → Author** on the web app, each zip carrying a generated
`reference/00-mcp-tools.md` plus `scripts/pack.py` (referenced by
`project_save_package`) and `reference/04-grading.md` (referenced by the rubric
template). The docs say they are "no longer the primary path: a connected
client gets the same interviews as the endpoint's prompts and the same
references as its resources" — but since the resources and prompts are **not**
reachable on this connection, the skill zip is currently the only copy of
`reference/catalog.json` (fault drivers, grader checks, tool catalogue) and
`reference/04-grading.md` (the grading formula).

**I have not downloaded or installed anything.** If you want it, it is a
manual download from Team → Authoring → Author; tell me and I will say exactly
where to put it before anything lands in `.claude/skills/`.

## g. Rate limits, sizes and timeouts

| Limit | Value | Source |
|---|---|---|
| MCP request size | **64 KB** | `project_status.max_request_kb`, lever `mcp.author.max_request_kb` (`max_request_kb_source: "lever"`) |
| Oversize workaround | send as a single **zip** (`zip_upload: true`, also a lever), or split | help page *Write your scenario* |
| Per-file base64 cap | 3,000,000 chars; **200 files** max per package | `project_save_package` schema |
| `scenario_check` / `scenario_save_draft` files | 20 max | schemas |
| Idempotency window | **24 h** — the same key returns the first result, never a second write | every write tool |
| Submissions | **2 left** | `project_status.submissions_left` |
| Deadline | **2026-12-09T20:00:00+00:00** | `project_status.due_at` |
| Ask budget | `ask_question` spends from it; **`ask_search` does not** | tool descriptions |

**On the HTTP 504 another trainee saw on a check:** the MCP path should not hit
it. Checks are **asynchronous by design** — `scenario_check` returns
`{status: queued, job_id, position}` immediately and the work happens in a
queue ("Never busy: checks wait their turn"), so the long simulation never sits
inside one HTTP request. A 504 is what the synchronous browser *Import &
check* can produce. Two corollaries: poll `*_check_status` rather than
assuming a hang, and a 64 KB-plus payload will be refused on size before it can
ever time out.

I did not observe any throttling. Everything in this session was a read, and
nothing was rate-limited.

## What I ran (all reads)

`project_status`, `scenario_sealed_template`, `unit_kinds(domain=software)`,
`component_palette(domain=software, include=composed)`, `ask_search` ×3,
`ListMcpResourcesTool`, `ReadMcpResourceTool(swan://guides/authoring)` →
not found. No write tool was called; `project_save_package` was never invoked,
not even with its default `dry_run: true`.
