# Copperline Router

A model-routing plugin for the [Pi coding agent](https://pi.dev). Before each
LLM call and for each sub-task, an **engine** suggests a (model, effort),
a **policy** decides and enforces floors, and every switch is **priced against
the warm prompt cache** before it happens. Every decision is one JSONL line,
explained by `/route`, summarised in an end-of-task receipt, and routing turns
off with one command.

Status: **Phases 0-5 built** (Phase 2 blocked, see below). The plugin runs
locally under Pi with routing on: it decides between calls, prices every
switch, traces each decision, and explains itself via `/route`.
106 unit tests pass. Loading it inside Harbor is still unproven (KNOWN_GAPS
G9/G10).

    docker/run.sh sh -c 'node --experimental-strip-types --test test/*.test.ts'
    docker/run.sh pi -e /repo/src/index.ts --provider openrouter --model "liquid/lfm-3-1.7b:free" -p "..."


Model pool (all free tier, three vendors; see `observations/models.md`):

| Role | Model |
|---|---|
| strong | `nvidia/nemotron-3-ultra-550b-a55b:free` |
| mid | `particle-ai/particle-1:free` |
| cheap | `liquid/lfm-3-1.7b:free` |

All three verified to issue a real tool call through Pi. Note that every free
model prices at 0 / 0, so the free tier proves the plumbing but **cannot**
demonstrate cost savings — see KNOWN_GAPS G6.

## Install

    cp .env.example .env     # then fill in OPENROUTER_API_KEY
    docker build -f docker/Dockerfile -t copperline-pi:1.8.0 .

## Run

One command for a local routed run:

    docker/run.sh pi -e /repo/src/index.ts --provider openrouter --model "liquid/lfm-3-1.7b:free" -p "<your task>"

One command for a Harbor run (config A, B or Best):

    scripts/run_config.sh Best HELDOUT.md

Other entry points:

    docker/run.sh                                        # shell in the sandbox
    docker/run.sh sh -c 'node --experimental-strip-types --test test/*.test.ts'
    docker/run.sh node --experimental-strip-types scripts/gen_policy_md.ts
    python3 scripts/count_requests.py --all              # provider requests per run
    python3 scripts/make_results.py                      # RESULTS.md from runs/

Pi runs **only** inside this container. It has no permission system and its
extensions run with full OS access, so the host home directory is never
mounted. See CLAUDE.md rule 1.

## Pinned versions

| Thing | Version | Where it is checked |
|---|---|---|
| Pi | `@earendil-works/pi-coding-agent@1.8.0` | `docker/Dockerfile` ARG `PI_VERSION` |
| Node | v22.23.5, from `node:22-bookworm-slim` pinned by digest `sha256:be979e55…`. Pi's floor is >= 22.19.0 | `docker/Dockerfile` |
| Image | `copperline-pi:1.8.0`, manifest `sha256:b8a99f53…` | `docker build` output |
| Harbor | **0.28.0** (`uv tool install "harbor==0.28.0"`) | `scripts/run_config.sh` checks it at run time and warns on a mismatch |
| Adapter | Harbor's **pre-integrated `pi` agent** (`harbor/agents/installed/pi.py`), driven with `--ak`/`--ae`/`--mounts`. No custom adapter was written. | `observations/E5-harbor-load.md` |

Verified from inside the built image on 2026-12-08: Pi 1.8.0, Node v22.23.5,
git 2.39.5, Python 3.11.2, running as non-root `uid=1000(node)`.

Exact resolved versions as reported from inside the image:
`observations/00-env.md`.

## Credits

- [Pi](https://github.com/earendil-works/pi) — the harness, pinned at 1.8.0.
  Its bundled `docs/` (extensions, models-configuration, settings, compaction)
  is the source for the hook contracts and the reasoning-replay behaviour cited
  in DESIGN.md.
- [Harbor](https://docs.harborframework.com) 0.28.0 — evaluation harness. Its
  pre-integrated `pi` adapter is used unmodified; we read its source to learn
  how it installs Pi and exports `PI_CODING_AGENT_DIR`.
- [uv](https://github.com/astral-sh/uv) 0.13.13 — installed with the owner's
  approval solely to run Harbor, which needs Python >= 3.12 (this host has
  3.11). It manages its own Python and does not touch the system one.
- **Pi's sub-agent example**: not used. `src/subtask.ts` is written from the
  documented extension API rather than adapted from the bundled example; if any
  of that example is later copied in, it will be credited here with the lines
  taken.
- **`pi-jev-router` (Jev): not used.** Two reasons, in order. It routes
  **once per session** (v0.5.0), which cannot express the per-call and
  sub-task levels this project is required to have. And its published
  prompt-injection behaviour is the thing we deliberately defend against with
  floors applied after the engine, so adopting it as engine 2 would remove the
  contrast the project is trying to measure. Engine 2 is instead a hosted
  decision model behind the same `Engine` interface.
- Everything in `src/`, `policy/`, `scripts/` and `test/` is ours.

## Reading order

`CLAUDE.md` (rules) → `DEVELOPMENT_PLAN.md` (phases) → `DESIGN.md` → `POLICY.md`.
