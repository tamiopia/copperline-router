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

    docker/run.sh            # interactive shell in the sandbox
    docker/run.sh pi         # Pi, inside the sandbox

Pi runs **only** inside this container. It has no permission system and its
extensions run with full OS access, so the host home directory is never
mounted. See CLAUDE.md rule 1.

## Pinned versions

| Thing | Version | Where it is checked |
|---|---|---|
| Pi | `@earendil-works/pi-coding-agent@1.8.0` | `docker/Dockerfile` ARG `PI_VERSION` |
| Node | v22.23.5, from `node:22-bookworm-slim` pinned by digest `sha256:be979e55…`. Pi's floor is >= 22.19.0 | `docker/Dockerfile` |
| Image | `copperline-pi:1.8.0`, manifest `sha256:b8a99f53…` | `docker build` output |
| Harbor | not yet pinned (Phase 2) | — |
| Adapter | not yet chosen (Phase 2) | — |

Verified from inside the built image on 2026-12-08: Pi 1.8.0, Node v22.23.5,
git 2.39.5, Python 3.11.2, running as non-root `uid=1000(node)`.

Exact resolved versions as reported from inside the image:
`observations/00-env.md`.

## Credits

- [Pi](https://github.com/earendil-works/pi) — the harness. Apache/MIT per repo.
- No third-party packages beyond Pi are installed yet. Any addition needs the
  owner's approval first (CLAUDE.md #9) and gets listed here with the licence
  and a note of exactly which parts are ours.

## Reading order

`CLAUDE.md` (rules) → `DEVELOPMENT_PLAN.md` (phases) → `DESIGN.md` → `POLICY.md`.
