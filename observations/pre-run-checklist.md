# Pre-run checklist

Verified 2026-12-09, before STEP E. Nine items, each with evidence or a fix.
**Two were not done when the checklist started** and were fixed here; one is
verified only partially and says so.

| # | Item | Verdict |
|---|---|---|
| 1 | mounted toolchain on host | **yes** |
| 2 | agent user's `$HOME` from Harbor's source | **yes — root, `/root`** |
| 3 | plugin mounted read-only at `$HOME/.pi/agent/extensions/`; traces dir writable | **plugin yes; writable traces dir NOT yet demonstrated** |
| 4 | G23 fallback rule implemented + tested | **was half-done; now implemented and tested** |
| 5 | G22 request counter in traces | **yes** |
| 6 | receipt written to a file per task | **was missing; now implemented** |
| 7 | "off" mode for A/B: pinned, same logging, never calls setModel | **was wrong; now implemented and tested** |
| 8 | policy version stamped in every trace record | **yes** |
| 9 | tuning ids recorded before running | **yes** |

---

## 1. Mounted toolchain on host — yes

`scripts/build_toolchain.sh` builds `vendor/` on the host:

- `vendor/linux-x64/` — Node **22.23.5** + Pi **1.8.0**, 341 MB
- `vendor/plugin/` — the extension as a package: `package.json` with
  `pi.extensions`, `src/`, and `policy/policy.yaml` (14 files)
- `vendor/nvm/nvm.sh` — stub that puts `/opt/copperline/bin` on `PATH`

Verified **inside Harbor's own task image** before any request was spent:

```
node=v22.23.5  pi=1.8.0  which=/opt/copperline/bin/pi
```

Two build notes worth keeping: the first attempt failed with
`tar (grandchild): xz: Cannot exec: No such file or directory` because the
build container is `node:*-slim` with no `xz`, so the script now fetches
`.tar.gz`. And the `nvm.sh` stub is load-bearing rather than cosmetic —
Harbor's adapter unconditionally runs `. ~/.nvm/nvm.sh` before `pi`, and the
task image ships no `~/.nvm` at all.

## 2. Agent user's `$HOME` — yes, root and `/root`

From Harbor's source: `agents/installed/base.py:1117` `exec_as_agent` executes
"as the default agent user", which resolves to `environment.default_user`;
`environments/base.py:284` sets `self.default_user = None`, so the **image's**
default user applies.

Confirmed against Harbor's own built task image (0 requests):

```
User=""  whoami=root  uid=0  HOME=/root
arch=x86_64  libc=Ubuntu GLIBC 2.39
no node / no pi / no ~/.nvm
```

The arch and libc matter: they are why the official linux-x64 Node build is the
correct one to mount.

## 3. Mounts — plugin yes, writable traces dir not yet demonstrated

Plugin mount **proven working** in STEP D: Pi auto-discovered
`/root/.pi/agent/extensions/copperline` and wrote 10 trace records from inside
the container (`observations/E5-harbor-load.md`).

The writable traces mount is **not** demonstrated. In STEP D the plugin wrote
to `C:/Program Files/Git/harbor-traces/decisions.jsonl` because Git Bash
rewrote the `--ae` value (G29). The fix — `export MSYS_NO_PATHCONV=1` — is now
at the top of `scripts/run_config.sh`, but no run has yet produced a file on
the host through that mount. STEP E is the test.

Recording this as a partial pass rather than a pass: the evidence for STEP D
survived only because every record is also mirrored to stdout, which Harbor
captures to `pi.txt`.

## 4. G23 fallback — was half-done, now implemented and tested

When the checklist started, only the pure decision function existed
(`providerFailurePlan` in `src/policy.ts`) with its unit tests. Nothing in the
router or the Pi wiring could act on it, so a real outage would have behaved as
before. That is now wired:

- `router.planForProviderFailure(retryAfterS)` — tracks the retry window from
  the first error of a streak
- `router.applyProviderForcedMove(target, plan)` — moves the model, writes
  `provider_forced_downgrade` or `provider_forced_fallback`, and deliberately
  does **not** touch `switchesSoFar`
- `router.pendingRestoreTarget()` / `applyRestore()` — climbs back when the
  preferred model answers again, writing `provider_forced_restore`
- `router.recordProviderUnavailable(plan)` — writes `provider_unavailable` with
  `task_outcome: "stopped_provider_unavailable"`

Six router tests plus eleven policy tests cover: retry inside both budgets,
`Retry-After` winning over our backoff, the wait never overshooting the
remaining window, `cheap` escalating to `strong`, **a floored path stopping
rather than downgrading**, a non-floored path downgrading temporarily without
spending switch budget, the restore leg, and that neither leg counts as a
switch.

## 5. G22 request counter — yes

The plugin writes one `provider_response` record per provider response.
STEP D's recovered trace contains 2 of them, both HTTP 200, which matches the 2
requests that run cost. `scripts/count_requests.py` totals them per file and
falls back to a labelled derived count for traces written before the counter
existed.

## 6. Receipt to a file — was missing, now implemented

Previously the receipt only reached stdout and `ctx.ui.notify`. `session_shutdown`
now also writes it to `COPPERLINE_RECEIPT_FILE`, defaulting to
`<trace dir>/receipt-<task id>.txt`, so a Harbor run leaves one per task next
to its trace. Failure to write is logged and never breaks the run.

## 7. "Off" mode for A/B — was wrong, now implemented and tested

`run_config.sh` previously passed `--no-extensions` for A and B, which meant the
plugin was not loaded at all: A and Best would then have differed in *being
instrumented*, not only in routing, and any difference in results could have
been blamed on the plugin's presence.

Now `COPPERLINE_ROUTING=off` with `COPPERLINE_PIN_MODEL=<name>` keeps the plugin
loaded and logging, pins the model, and never calls `setModel`. Two guards:
`decideForNextCall` returns `null` while pinned, and `applyDecision` returns
early on `router.isPinned` so the guarantee is local rather than inherited.

Tested: five decision points while pinned produce five `routing_off` records,
zero switches, and no movement off the pinned model — including on a
`payments/` path. That last point is the honest consequence and is stated in
the test: **with routing off the floor is not enforced either**, which is why
A and B are controls and not safe configurations.

## 8. Policy version in every record — yes

Stamped by `TraceWriter` (`src/trace.ts:160`) on every record, and
`validateTraceRecord` rejects a record without it. Checked against the STEP D
trace: all 10 records carry `policy_version: "0.5.0"`.

The older `E4-setmodel*.jsonl` traces have no `policy_version` — correct, since
those came from the standalone E4 probe script rather than the plugin.

## 9. Tuning ids recorded before running — yes

`runs/tuning/TUNING_IDS.md`, written before STEP E:

- **T2 = `swe-rebench/macbre__sql-metadata-553`** — smallest of the 860 tasks
  on disk, 346-byte instruction, and `verifier.timeout_sec = 3000` so G28's
  120 s verifier timeout does not apply.

Chosen on size and timeout headroom only; not screened for a likely pass.

---

## Risks going into STEP E

1. **The task image is an unknown-size pull**
   (`swerebench/sweb.eval.x86_64.macbre_1776_sql-metadata-553:latest`, 8 GB
   memory and 16 GB storage declared). On this connection a large pull is the
   single most likely failure, and `node:22-bookworm` already failed outright
   in Phase 0.
2. **G23's stop path has never fired in a real run.** It is unit-tested only.
3. **G28** is understood but not fixed: the verifier timeout is a per-task
   setting (`hello-world` declares 120 s; T2 declares 3000 s), so T2 should
   avoid it rather than having solved it.
4. Four of six signals remain unobserved against live output (G15), so a run
   that produces no step-up is not evidence that step-up works.
