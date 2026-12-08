# 00 — Environment

Exit check for Phase 0. Every filled field below came from a command run
against the built image, pasted verbatim. Fields not yet run say `missing`.

Date: 2026-12-08

## Host

| Field | Value | How |
|---|---|---|
| Host OS | Windows 11 Home 10.0.26300 | host shell |
| Docker | 29.7.2 (build a7dcaa6) | `docker --version` |
| Docker Compose | v5.4.0 | `docker compose version` |
| Host git | 2.45.2.windows.1 | `git --version` |

Host Node (v26.1.0) and Python (3.11.9) are noted for completeness only — Pi
never runs on the host (CLAUDE.md #1).

## Pinned versions

| Thing | Pin | Source |
|---|---|---|
| Pi | `@earendil-works/pi-coding-agent@1.8.0` | `npm view` 2026-12-08: `latest` dist-tag = 1.8.0, `engines.node >= 22.19.0` |
| Base image | `node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb` | pinned by digest, so rebuilds are identical at the Node/Pi level |
| Our image | `copperline-pi:1.8.0`, manifest `sha256:b8a99f5334b911cc6dbbeb3346cee7e5831ee9c77a4251132953a4253435c34b` | `docker build` output 2026-12-08 |
| Harbor | missing | Phase 2 |

Why slim and not `node:22-bookworm` as the plan said: the full tag is ~1.1 GB
and its pull did not complete on this connection (stalled ~20 min at 258 MB).
Slim is ~80 MB, same Debian bookworm userland; git, python3, curl,
ca-certificates and jq are installed explicitly in the Dockerfile.

## Container — verified

Command: `docker run --rm --entrypoint sh copperline-pi:1.8.0 -c '...'`

| Field | Value |
|---|---|
| `id` | `uid=1000(node) gid=1000(node) groups=1000(node)` — non-root confirmed |
| `pi --version` | `1.8.0` |
| `node --version` | `v22.23.5` (above Pi's 22.19.0 floor) |
| `git --version` | `git version 2.39.5` |
| `python3 --version` | `Python 3.11.2` |
| `jq --version` | `jq-1.6` |
| `curl` | `curl 7.88.1`, OpenSSL 3.0.22 |

Mounts, run as `node` with the repo bind-mounted at `/repo`:

- `/repo` is writable by the non-root user (wrote and removed `traces/.write-probe`).
  This is what lets the plugin write JSONL traces from inside the sandbox.
- `/work` (anonymous volume) is writable.
- `docker/run.sh` with no `.env` exits 1 with
  `ERROR: .../.env not found. Copy .env.example to .env and fill it in.`

## Provider key variable

`OPENROUTER_API_KEY` — https://docs.pi.dev/latest/providers (fetched
2026-12-08): "With a key, Pi lists only the OpenRouter chat models that key may
use, with the key's context size, max output, and prices."

With no key, `pi --list-models` prints:

    No models available. Use /login to log into a provider via OAuth or API key.

## Pi CLI surface relevant to later phases

From `pi --help` and `pi auth --help` inside the image (full output in
`pi-cli-help.txt`):

| Flag / command | Why it matters |
|---|---|
| `--list-models [search]` | **The plan's assumption was right** and the providers doc was incomplete — this flag does exist. Closes KNOWN_GAPS G2. |
| `pi auth check [--provider] [--json]` | Verifies the key is usable **without** an LLM call. Use this before spending any of the 50/day free-tier budget. |
| `--extension, -e <path>` (repeatable), `pi install <source>`, `pi list` | Phase 2 extension loading. `-e` also accepts `builtin:<name>`. |
| `--agent-dir <dir>` (or `PI_CODING_AGENT_DIR`) | Relocates settings/auth/resources — a likely lever for loading our plugin inside Harbor's Pi container. |
| `--print, -p` and `--mode text\|json\|rpc` | Non-interactive runs and machine-readable output for scripted experiments. |
| `--thinking <level>`: `off, minimal, low, medium, high, xhigh, max` | These are the concrete effort values the policy's `effort` field must use. Phase 3 should name these exactly. |
| `--no-extensions, -ne` | A clean way to run a true control config (routing off) in A/B runs. |
| `--system-prompt` / `--append-system-prompt` | Noted as things we must NOT use per call (CLAUDE.md #6 — front-of-request changes are a cache miss). |

## Owner-gated steps — now complete

1. ~~Create the OpenRouter account and key~~ — **done**, key verified ready
   via `pi auth check` (no LLM call spent).
2. ~~Choose free models from **different vendors** that support tool calling~~
   — **done**, pool locked at nvidia / particle-ai / liquid. The originally
   chosen `google/gemma-4-31b-it:free` was dropped: 429 on Google's shared
   free pool on both attempts.
3. ~~Run one tiny prompt per model~~ — **done**, see the table above.

## One successful call per model

Key readiness, with no LLM call spent:

    $ pi auth check --provider openrouter --json
    {"status":"ready","provider":"openrouter","authType":"api_key"}

| Model id | Call succeeded? | Evidence |
|---|---|---|
| `nvidia/nemotron-3-ultra-550b-a55b:free` | yes | replied `OK`; real `read` tool call returned `# Known gaps` |
| `particle-ai/particle-1:free` | yes | replied `OK`; tool call returned `# Known gaps` on 2nd attempt (one transient 429) |
| `liquid/lfm-3-1.7b:free` | yes | replied `OK`; tool call returned `# Known gaps` |
| `recursive/flint-v1.1:free` | yes | replied `OK` (tested as a cheap-tier candidate, not in the final pool) |
| `google/gemma-4-31b-it:free` | **no — 429 upstream** | `limit_source: upstream_provider_shared_pool`, `provider_name: Google AI Studio`; failed on two attempts |

Details and exact commands: `models.md`. Requests spent: **11 of the 50/day**,
4 of them upstream 429s.

### Pool locked

| Role | Model id | Vendor |
|---|---|---|
| strong | `nvidia/nemotron-3-ultra-550b-a55b:free` | nvidia |
| mid | `particle-ai/particle-1:free` | particle-ai |
| cheap | `liquid/lfm-3-1.7b:free` | liquid |

Three vendors. All three verified to tool-call through Pi, including the 1.7B
cheap tier.

## Conclusion

Phase 0 is complete. The sandbox is built and verified end to end: Pi 1.8.0
runs as a non-root user on Node v22.23.5 inside a digest-pinned image, the repo
bind mount is writable so traces can be produced, and `run.sh` refuses to start
without a key file. The OpenRouter key is live, confirmed by `pi auth check`
without spending a request.

The model pool is locked at three vendors — nvidia 550B (strong),
particle-ai particle-1 (mid), liquid lfm-3-1.7b (cheap) — and **all three were
made to issue a real tool call** through Pi against the bind-mounted repo, not
merely advertised as tool-capable. The two large models also accept
`reasoning_effort`, so effort routing is exercisable.

Two findings are recorded as gaps rather than smoothed over, because both
change what Week 1 can honestly claim:

- **G6:** every free model prices at 0 / 0, so the free tier cannot demonstrate
  switch economics at all. A "cost saved" of $0 vs $0 is meaningless, and
  Phase 3's `>= 3x` price ratio is arithmetically impossible here. Real cost
  numbers need paid credits.
- **G8:** free models come from upstream *shared* pools and 429 independently of
  our quota — 4 of 11 requests failed this way, one model persistently. This is
  a live risk to the Friday held-out runs and means the trace schema must
  separate a provider 429 from a router decision, or FAILURES.md will blame the
  router for failures it did not cause.

11 of the 50 daily requests were spent.
