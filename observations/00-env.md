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

## Owner-only steps still outstanding

These need the human (DEVELOPMENT_PLAN Phase 0, 👤):

1. Create the OpenRouter account and key; `cp .env.example .env` and fill in
   `OPENROUTER_API_KEY`.
2. Choose 2 free models from **different vendors** that support tool calling;
   record ids and prices in `models.md`.
3. Run one tiny prompt per model.

## One successful call per model

| Model id | Call succeeded? | Evidence |
|---|---|---|
| missing | missing | missing |
| missing | missing | missing |

## Conclusion

The sandbox is built and verified: Pi 1.8.0 runs as a non-root user on Node
v22.23.5 inside a digest-pinned image, the repo bind mount is writable so
traces can be produced, and `run.sh` refuses to start without a key file. The
Pi CLI exposes `--list-models`, `-e` for extensions and a `--thinking` level
set that the policy will reuse verbatim. What remains for Phase 0 is entirely
owner-gated: the key and the two model choices. No LLM call has been made yet,
so none of the 50/day free-tier budget has been spent.
