# Development Plan — Copperline Router (TRP2 Week 1)

Owner: Tamagn Zewdu · Timezone: EAT (UTC+3) · Written Tue 8 Dec 2026

| Deadline | When (EAT) | Weight |
|---|---|---|
| Interim (Sim Hours world + scenarios + PREDICTIONS.md) | **Wed 9 Dec, 23:00** | 30% |
| Final (plugin + A/B/Best on held-out + write-ups) | **Sat 12 Dec, 23:00** | 70% |

Each phase below lists: goal, tasks (🤖 = agent can do, 👤 = owner only), exit check, and which requirement / rubric row it serves.
"Owner only" tasks exist for zero-trust verification and comprehension: Parrot will ask about them.

---

## Phase 0 — Environment (Tue morning, ~1.5 h)

**Goal:** Pi runs inside Docker with two models through OpenRouter free tier; nothing touches real credentials.

- 🤖 Create repo skeleton per CLAUDE.md layout; `.gitignore` with `.env`, `node_modules`, large run artefacts.
- 🤖 `docker/Dockerfile`: `node:22-bookworm` base (Pi needs Node ≥ 22.19), non-root user, `npm install -g --ignore-scripts @earendil-works/pi-coding-agent@<PINNED>`, git, python3, a scratch `/work` dir.
- 🤖 `docker/run.sh`: runs the container with `--env-file .env`, mounts only the repo and `/work`, no host home.
- 👤 Create OpenRouter account + key; put it in `.env` (check the exact variable name in pi.dev/docs/latest/providers).
- 👤 Choose 2 free models from **different vendors** that support tool calling. Record ids in `observations/models.md`.
- 🤖 Inside the container: `pi --version`, `pi --list-models`, one tiny prompt per model.

**Exit check:** `observations/00-env.md` contains Pi version, Node version, model ids, and one successful call per model.
**Serves:** Req 9 (pinned platform), safety rule.

## Phase 1 — Observations (Tue midday, ~2 h, ≤ 40 free requests)

**Goal:** first-hand evidence for at least one interim scenario (Realism = 5) and answers to open questions.

| Exp | Question | Method | Output |
|---|---|---|---|
| E1 | Do free models report caching? | Same >1,024-token prompt twice, raw API call, read `prompt_tokens_details` | `observations/E1-cache-reporting.md` |
| E2 | Does a model switch lose the cache? | Long prompt on model X twice, then on model Y; compare cached/write fields | `observations/E2-switch.md` |
| E3 | Does the cache expire? | Call, wait > TTL, call again | `observations/E3-ttl.md` |
| E4 | Does `pi.setModel` mid-run apply at the next LLM call? | Stub extension calls `pi.setModel` after call N; log which model the provider reports for call N+1 | `observations/E4-setmodel.md` |

- 🤖 Write scripts for E1–E3 (plain HTTPS calls, logs raw usage JSON).
- 🤖 Write the E4 stub extension.
- 👤 Run them, read the raw logs yourself, write 3–5 lines of conclusion per experiment.
- If free models do not cache (E1 negative), record it, keep E4, and redo E2/E3 once credits arrive. Add the gap to KNOWN_GAPS.md.

**Exit check:** each experiment file has command, raw output, conclusion, date.
**Serves:** Interim Realism, Req 9, Ownership (C7).

## Phase 2 — Stub plugin + Harbor smoke test (Tue afternoon, ~2 h)

**Goal:** prove the plugin loads in Pi **and** inside a Harbor run (the biggest technical risk).

- 🤖 `src/index.ts` stub: on `session_start` read `ctx.model`; on `model_select` and per LLM call write one JSONL line to `traces/`.
- 🤖 Install Harbor (pinned version), run `harbor run -t <one easy task> -a pi -m <provider/model>`.
- 🤖 Find a way to load the extension in Harbor's Pi container: extension baked into image at `~/.pi/agent/extensions/`, `settings.json` `extensions`, `--ak` / `--ae` flags, or a custom adapter. Document what worked.
- 👤 Confirm a trace line exists from inside the Harbor run.

**Exit check:** `observations/E5-harbor-load.md` with Harbor version, adapter, command, and the trace line.
**Serves:** Req 9; unblocks Phase 6.

## Phase 3 — Design lock (Tue evening, ~1 h, 👤 owner)

Decide and write into a first draft of DESIGN.md + policy.yaml (v0.1):

- Model pool and tiers (strong / mid / cheap), price ratio ≥ 3×.
- Floors: `payments/`, `auth/` (and any others) ≥ strong.
- Step-up: which signals, how many in a row (hysteresis).
- Step-down: N clean turns, never below floor.
- No-switch: warm cache + expected remaining calls < break-even; switch budget per task.
- Model change vs effort change (note: on Anthropic an effort change invalidates the message cache).
- Plugin never edits the request prefix outside sub-task specs.
- Engine 1 (rules) features; engine 2 choice (Jev via OpenRouter if reachable, else own second engine — say so).

**Exit check:** DESIGN.md draft + policy.yaml v0.1 committed. These are what PREDICTIONS.md reasons from.

## Phase 4 — Interim authoring (Tue night → Wed, ~6 h)

- 👤 Open the Sim Hours Author page, read the authoring skill, note the file format and Admission rules.
- 👤🤖 Draft the **world** (`interim/world/`): engineers + Pi, plugin parts, providers with prices/TTLs, gateway, CI, cost dashboard, traces, owners.
- 👤🤖 Write **4 scenarios** (see INTERIM_SCENARIOS.md): ≥ 1 plugin-caused, ≥ 1 Pi/provider-caused, ≥ 1 resting on Phase 1 observations. Each: public half, sealed half (root cause, ordered milestones, unsafe moves, ≥ 1 decoy).
- 🤖 Run Import & check; fix Admission failures; record in `interim/ADMISSION.md`.
- 🤖 `interim/SOURCES.md`: every mechanism cited by alias, full references at the end; observations cited by file.
- 👤 `PREDICTIONS.md`: probability per scenario, reason from named plugin features, detection rule. **Owner writes the numbers.**
- 👤 Rehearse: trace one scenario symptom → cause; defend a decoy; explain one probability.
- 👤 Commit, tag `interim`, submit repo link + commit **before 23:00 EAT Wed**.

**Rubric:** Realism 35 · Sealed half 25 · Predictions 15 · Interview 25. Gate: < 3 admitted caps all rows at 3.

## Phase 5 — Core plugin (Thu, ~8 h)

Build order (each step: code + unit tests + doc update):

1. 🤖 `policy.ts`: load/validate YAML; `applyPolicy(engineOutput, sessionState) -> decision + rule_fired`. Floors after engine. **👤 review every line.**
2. 🤖 `engines/types.ts` + `engines/rules.ts` (no LLM).
3. 🤖 `signals.ts`: failed command, failing tests, repeated edits to one region, turns without progress.
4. 🤖 `cost.ts`: stay vs switch from prefix tokens, seconds since last call vs TTL, prices incl. write premium. Unit-tested against **owner's private hand-computed cases** (👤 runs them; agent never sees them).
5. 🤖 `trace.ts`: schema in CLAUDE.md; log estimate before, reported usage after.
6. 🤖 Wire into `index.ts`: decide before each LLM call → `pi.setModel` (per E4 finding).
7. 🤖 `commands.ts`: `/route` (plain-words last N decisions), `/route off` (pin one model), end-of-task receipt (model mix, cost, cache hit rate, **estimated** cost of staying on A's model, labelled as estimate).
8. 🤖 `scripts/gen_policy_md.ts` → POLICY.md from YAML.

**Exit check:** a tuning task runs end-to-end in Docker with routing on; trace lines show estimates + reported usage; `/route off` works.
**Serves:** Req 1, 2 (partial), 3, 5, 6, 7, 8 · Rubric: Switch economics, Policy & engines, Context integrity.

## Phase 6 — Second engine, sub-tasks, tuning (Thu night → Fri midday)

- 🤖 `engines/hosted.ts` (Jev or other hosted decision model) — swappable via config, **no policy change**.
- 🤖 `subtask.ts`: hand a sub-task to a fresh context with a written spec; route it (cold cache = cheap switch). Start from Pi's sub-agent extension example; credit it.
- 🤖 `scripts/replay.ts`: replay a new policy version over old traces (Req 8).
- 🤖👤 Tuning runs on self-chosen SWE-rebench tasks (`runs/tuning/`). Run 3–5 tasks **2–3 times on config A** to measure run-to-run noise.
- 👤 Pick the best engine from tuning evidence only. Bump policy version if changed.

**Exit check:** both engines run; sub-task routing appears in traces; noise estimate in `observations/noise.md`.
**Serves:** Req 2, 4, 8.

## Phase 7 — Held-out runs (Fri, after ids arrive)

- 👤 Commit the shared list **unchanged** as HELDOUT.md.
- 🤖 `scripts/run_config.sh <A|B|Best> HELDOUT.md` → `runs/<config>/`.
- 🤖 Run A, B, Best on every id (Docker ≥ 4 GB RAM per task, ~30 GB disk; parallelise only if RAM allows).
- ⚠️ Needs paid credits — free tier (~50 req/day) is not enough. Confirm with mentor by Thursday.
- 🤖 Fill `task_outcome` in traces from Harbor results by script.

**Exit check:** every held-out id has A, B and Best results in `runs/`.

## Phase 8 — Write-ups and verification (Sat, deadline 23:00 EAT)

- 🤖 `scripts/make_results.py` → RESULTS.md: per config passed/total; cost per passed task split cached / uncached / output; cache hit rate; median latency per LLM call; wall-clock per task; number of switches. Include paired table (A-only / Best-only wins) and say plainly where Best did worse than A.
- 👤🤖 FAILURES.md: every plugin failure in traces, matched to a PREDICTIONS.md scenario; compute Brier score honestly.
- 👤 CLAIMS.md: claim · confidence · file+lines. KNOWN_GAPS.md complete (SWE-rebench ≠ Copperline work; k = 1; passed ≠ accepted change; free-tier observations; etc.).
- 👤 DESIGN.md final (≤ 2 pages) incl. how the setModel timing was tested; README (one install cmd, one run cmd, versions, credits).
- 👤 MEMO.md: one page, recommendation first, what it saved and cost, what an engineer sees, how to turn it off. Recommendation must follow the results.
- 👤 **Independent check:** a fresh agent session that has not seen the build verifies every number in RESULTS.md against `runs/` and every CLAIMS.md line against its file.
- 👤 Interview prep: pick 5 random trace records; explain model, why, and what staying would have cost.
- 👤 Commit, submit repo link + commit.

**Rubric:** Switch economics 15 · Policy & engines 15 · Context integrity 10 · Results integrity 20 · Failure prediction 10 · Calibrated claims 15 · Explanation 10 · Ownership 5.
**Gates:** number without file = 0; fabricated = disqualified; undisclosed gap caps rows at 3.

---

## Requirement → phase map

| Req | What | Phase |
|---|---|---|
| 1 | Policy separate from engine, floors | 3, 5 |
| 2 | ≥ 2 swappable engines, one no-LLM | 5, 6 |
| 3 | Price every switch; log estimate + reported usage | 5 |
| 4 | Two routing levels (call, sub-task) | 5, 6 |
| 5 | Context integrity (thinking blocks, compaction, no prefix edits) | 3, 5 |
| 6 | ≥ 2 step-up signals + step-down rule | 5 |
| 7 | Record per decision, /route, receipt, off switch | 5 |
| 8 | JSONL traces, replayable | 5, 6 |
| 9 | Pinned Pi + Harbor, setModel timing test, plugin loaded in Harbor | 0, 1, 2 |

## Risk register

| Risk | Impact | Mitigation | Check by |
|---|---|---|---|
| Harbor's Pi adapter cannot load the plugin | No Best runs | Test in Phase 2; fallback: custom image / adapter | Tue |
| Free tier: no caching, 50 req/day | Weak evidence, no final runs | Mentor follow-up for credits; record gap | Thu |
| `pi.setModel` does not apply mid-run | Per-call routing impossible | E4 test; fallback: route at turn/sub-task boundaries, document | Tue |
| Held-out list large / runs slow | Miss Saturday | Script runs early; parallelise; start Friday as soon as ids land | Fri |
| Jev unreachable from Addis | Engine 2 | Own second engine (e.g. logistic regression on session features); state it | Thu |
| Comprehension debt | Interview rows score 1 | Owner reviews policy.ts, cost.ts, index.ts line by line | Thu–Sat |

## Questions still open for the mentor

- Credits / VM for Friday runs; how many held-out ids; k = 1 fixed?
- Sim Hours MCP + skill link; Admission rules.
- Does "2 providers" mean 2 model vendors?
- Is a frontier log due this week?
