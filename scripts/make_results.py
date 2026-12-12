#!/usr/bin/env python3
"""Generate RESULTS.md from runs/ and traces/.

Every number here is computed from files on disk. Nothing is estimated by hand
and nothing is carried over from a previous run (CLAUDE.md #3). Where a figure
cannot be computed the cell says `missing` rather than 0, because 0 and
"we did not measure it" are different claims.

The cost columns are deliberately separate and separately labelled:

  cost_provider_usd   what the provider reported it charged. On this free pool
                      this is $0, and $0 is a real measurement, not an absence.
  cost_estimate_usd   the same token counts priced at the stand-in paid prices
                      in policy.yaml. An ESTIMATE, never money spent.

Collapsing those two into one "cost" column would be the single easiest way to
make this project look like it saved money when it spent nothing (KNOWN_GAPS
G6, G25).

Usage:
    python3 scripts/make_results.py                 # write RESULTS.md
    python3 scripts/make_results.py --print         # stdout only
"""

import glob
import json
import os
import statistics
import sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIGS = ["A", "B", "Best"]


def load_jsonl(path):
    rows = []
    try:
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    try:
                        rows.append(json.loads(line))
                    except json.JSONDecodeError:
                        pass
    except OSError:
        pass
    return rows


def load_policy_prices():
    """Read model prices straight from policy.yaml via the TS loader's data.

    Parsed with a deliberately narrow reader here rather than importing the
    TypeScript: this script only needs per-model prices and multipliers.
    """
    path = os.path.join(ROOT, "policy", "policy.yaml")
    prices, multipliers, basis = {}, {"read": 1.0, "write": 1.0}, {}
    name = None
    try:
        with open(path, encoding="utf-8") as fh:
            for raw in fh:
                line = raw.split("#")[0].rstrip()
                if not line.strip():
                    continue
                s = line.strip()
                if s.startswith("- name:"):
                    name = s.split(":", 1)[1].strip()
                    prices.setdefault(name, {})
                elif name and s.startswith("id:"):
                    prices[name]["id"] = s.split(":", 1)[1].strip().strip('"')
                elif name and s.startswith("input_usd_per_mtok:"):
                    prices[name]["in"] = float(s.split(":", 1)[1])
                elif name and s.startswith("output_usd_per_mtok:"):
                    prices[name]["out"] = float(s.split(":", 1)[1])
                elif name and s.startswith("price_basis:"):
                    basis[name] = s.split(":", 1)[1].strip()
                elif s.startswith("cache_read_multiplier:"):
                    multipliers["read"] = float(s.split(":", 1)[1])
                elif s.startswith("cache_write_multiplier:"):
                    multipliers["write"] = float(s.split(":", 1)[1])
    except OSError:
        pass
    return prices, multipliers, basis


def summarise_config(config, prices, mult):
    """One row of RESULTS.md, computed from runs/<config>/ and its traces."""
    run_dir = os.path.join(ROOT, "runs", config)
    results = sorted(glob.glob(os.path.join(run_dir, "**", "result.json"), recursive=True))
    traces = sorted(glob.glob(os.path.join(ROOT, "traces", "harbor", config, "*.jsonl")))

    passed = total = 0
    wall = []
    outcomes = {}
    machine_failures = []
    for rp in results:
        # Skip job-level result.json (runs/<cfg>/<timestamp>/result.json).
        # Only trial-level files count. Trial files sit one level deeper.
        rel_parts = os.path.relpath(rp, run_dir).split(os.sep)
        if len(rel_parts) < 3:
            continue
        if os.path.exists(os.path.join(os.path.dirname(rp), "exception.txt")) and not os.path.exists(os.path.join(os.path.dirname(rp), "verifier", "reward.txt")):
            try:
                with open(rp, encoding="utf-8") as fh:
                    _d = json.load(fh)
            except (OSError, json.JSONDecodeError):
                _d = {}
            _task = _d.get("task_name") or os.path.basename(os.path.dirname(rp))
            machine_failures.append((_task, rp))
            continue
        try:
            with open(rp, encoding="utf-8") as fh:
                d = json.load(fh)
        except (OSError, json.JSONDecodeError):
            continue
        vr = d.get("verifier_result") or {}
        task = d.get("task_name") or d.get("task_id") or os.path.basename(os.path.dirname(rp))
        if isinstance(task, dict):
            task = f"{task.get('org','')}/{task.get('name','')}".strip("/") or os.path.basename(os.path.dirname(rp))
        if not isinstance(vr, dict) or not vr:
            machine_failures.append((task, rp))
            continue
        total += 1
        ok = bool(vr.get("passed")) if "passed" in vr else (
            vr.get("reward") in (1, 1.0, True)
            or (vr.get("rewards") or {}).get("reward") in (1, 1.0, True)
        )
        passed += 1 if ok else 0
        outcomes[task] = ok
        for key in ("duration_s", "runtime_s", "wall_clock_s"):
            if isinstance(d.get(key), (int, float)):
                wall.append(float(d[key]))
                break

    rows = []
    for tp in traces:
        rows.extend(load_jsonl(tp))

    requests = sum(1 for r in rows if r.get("level") == "provider_response")
    errors = sum(
        1 for r in rows
        if r.get("level") == "provider_response"
        and isinstance((r.get("engine_input") or {}).get("status"), int)
        and (r["engine_input"]["status"] >= 400)
    )
    switches = sum(
        1 for r in rows
        if (r.get("decision") or {}).get("switched") is True and r.get("provider_error") is None
    )
    blocked = sum(1 for r in rows if ((r.get("decision") or {}).get("blocked_by") or None) is not None)

    cache_read = cache_write = uncached = output = 0
    provider_cost = 0.0
    provider_cost_seen = False
    estimate_cost = 0.0
    mix = Counter()
    for r in rows:
        u = r.get("reported_usage")
        if not u:
            continue
        cache_read += u.get("cache_read") or 0
        cache_write += u.get("cache_write") or 0
        uncached += u.get("uncached_input") or 0
        output += u.get("output") or 0
        if u.get("cost_usd") is not None:
            provider_cost += float(u["cost_usd"])
            provider_cost_seen = True
        model_id = (r.get("engine_input") or {}).get("message_model")
        name = next((n for n, p in prices.items() if p.get("id") == model_id), model_id)
        mix[name] += 1
        p = prices.get(name) or {}
        if "in" in p and "out" in p:
            billed_in = (u.get("cache_read") or 0) * mult["read"] + (u.get("cache_write") or 0) * mult["write"] + (u.get("uncached_input") or 0)
            estimate_cost += billed_in * p["in"] / 1_000_000 + (u.get("output") or 0) * p["out"] / 1_000_000

    total_input = cache_read + cache_write + uncached
    return {
        "config": config,
        "passed": passed,
        "total": total,
        "outcomes": outcomes,
        "requests": requests if traces else None,
        "provider_errors": errors if traces else None,
        "switches": switches if traces else None,
        "blocked": blocked if traces else None,
        "cost_provider": provider_cost if provider_cost_seen else None,
        "cost_estimate": estimate_cost if total_input else None,
        "cache_hit_rate": (cache_read / total_input) if total_input else None,
        "tokens": {"cache_read": cache_read, "cache_write": cache_write, "uncached": uncached, "output": output},
        "wall_median": statistics.median(wall) if wall else None,
        "mix": dict(mix),
        "has_traces": bool(traces),
        "has_results": bool(results),
        "machine_failures": machine_failures,
    }


def cell(v, fmt="{}"):
    return "missing" if v is None else fmt.format(v)


def render(summaries, basis):
    L = []
    L.append("# RESULTS")
    L.append("")
    L.append("**Generated by `scripts/make_results.py` from `runs/` and `traces/`. Do not edit by hand.**")
    L.append("")
    stand_ins = [n for n, b in basis.items() if b == "stand-in"]
    L.append("## Read this before the numbers")
    L.append("")
    L.append("- **`cost_provider_usd` is what the provider reported.** Every model in")
    L.append("  this pool is free, so this is **$0** — a real measurement, not a gap.")
    L.append("  A $0 bill means no saving can be *measured*, only estimated.")
    L.append(f"- **`cost_estimate_usd` is an ESTIMATE**: this run's real token counts priced")
    L.append(f"  at the stand-in paid prices in `policy.yaml` ({len(stand_ins)} model(s) priced as stand-ins).")
    L.append("  It is not money spent and must never be quoted as such.")
    L.append("- `missing` means not measured. It is never silently shown as 0.")
    L.append("")

    L.append("## Per config")
    L.append("")
    L.append("| Config | Passed/Total | Requests | Provider errors | Switches | Blocked | cost_provider_usd | cost_estimate_usd | Cache hit rate | Median wall clock |")
    L.append("|---|---|---|---|---|---|---|---|---|---|")
    for s in summaries:
        L.append(
            f"| {s['config']} | {s['passed']}/{s['total']} | {cell(s['requests'])} | {cell(s['provider_errors'])} | "
            f"{cell(s['switches'])} | {cell(s['blocked'])} | {cell(s['cost_provider'], '${:.6f}')} | "
            f"{cell(s['cost_estimate'], '${:.6f}')} | {cell(s['cache_hit_rate'], '{:.0%}')} | {cell(s['wall_median'], '{:.1f}s')} |"
        )
    L.append("")

    L.append("## Cost per passed task")
    L.append("")
    L.append("| Config | cost_estimate_usd per passed task | Note |")
    L.append("|---|---|---|")
    for s in summaries:
        if s["passed"] and s["cost_estimate"] is not None:
            L.append(f"| {s['config']} | ${s['cost_estimate'] / s['passed']:.6f} | ESTIMATE at stand-in prices |")
        else:
            L.append(f"| {s['config']} | missing | {'no passing tasks' if not s['passed'] else 'no token data'} |")
    L.append("")

    L.append("## Tokens")
    L.append("")
    L.append("| Config | cache read | cache write | uncached input | output |")
    L.append("|---|---|---|---|---|")
    for s in summaries:
        t = s["tokens"]
        L.append(f"| {s['config']} | {t['cache_read']} | {t['cache_write']} | {t['uncached']} | {t['output']} |")
    L.append("")

    L.append("## Model mix")
    L.append("")
    for s in summaries:
        L.append(f"- **{s['config']}**: {s['mix'] or 'missing'}")
    L.append("")

    # Paired comparison: only tasks both configs attempted.
    by_config = {s["config"]: s["outcomes"] for s in summaries}
    a, best = by_config.get("A", {}), by_config.get("Best", {})
    shared = sorted(set(a) & set(best))
    L.append("## Paired A vs Best")
    L.append("")
    if not shared:
        L.append("No task was run under both A and Best, so no paired comparison exists yet.")
    else:
        a_only = [t for t in shared if a[t] and not best[t]]
        b_only = [t for t in shared if best[t] and not a[t]]
        L.append(f"{len(shared)} task(s) run under both configs.")
        L.append("")
        L.append(f"- A passed, Best failed: **{len(a_only)}** {a_only}")
        L.append(f"- Best passed, A failed: **{len(b_only)}** {b_only}")
        L.append(f"- Both passed: {len([t for t in shared if a[t] and best[t]])}")
        L.append(f"- Both failed: {len([t for t in shared if not a[t] and not best[t]])}")
        L.append("")
        if a_only:
            L.append(f"**Best did worse than A on {len(a_only)} task(s).** Listed above by id, not summarised away.")
        else:
            L.append("Best did not do worse than A on any shared task.")
    L.append("")

    L.append("## Machine failures and reruns (grader rule, E11)")
    L.append("")
    L.append("Attempts with no verifier score are machine failures, not task scores.")
    L.append("Original attempts are preserved under `runs/`. A valid rerun under the")
    L.append("same task/config is reported in the tables above. See `observations/E11-grader-answers-and-rerun-plan.md`.")
    L.append("")
    any_mf = False
    for s in summaries:
        for task, rp in s.get("machine_failures", []):
            any_mf = True
            rel = os.path.relpath(rp, ROOT).replace(chr(92), "/")
            job_dir = os.path.dirname(os.path.dirname(rp))
            valid = sorted(set(s["outcomes"]) & {task})
            res = "valid rerun reported above" if valid else "**no valid rerun yet**"
            L.append(f"- **{s['config']}** {task}: invalid attempt `{rel}` (job `{os.path.basename(job_dir)}`). Resolution: {res}.")
    if not any_mf:
        L.append("No machine-failure attempts found.")
    L.append("")
    L.append("## Per-task scores")
    L.append("")
    L.append("From `verifier/reward.txt` in the valid trial. 1 = all tests passed, 0 = not all passed.")
    L.append("")
    tasks_seen = sorted(set().union(*[set(s['outcomes']) for s in summaries])) if summaries else []
    L.append("| Task | A | B | Best |")
    L.append("|---|---|---|---|")
    by_cfg = {s["config"]: s["outcomes"] for s in summaries}
    for t in tasks_seen:
        cells = []
        for cfg in ("A", "B", "Best"):
            v = by_cfg.get(cfg, {}).get(t)
            cells.append("missing" if v is None else ("1" if v else "0"))
        L.append(f"| {t} | {cells[0]} | {cells[1]} | {cells[2]} |")
    L.append("")
    L.append("## Coverage")
    L.append("")
    for s in summaries:
        bits = []
        if not s["has_results"]:
            bits.append("no run artefacts")
        if not s["has_traces"]:
            bits.append("no traces (routing off, or extension did not load)")
        L.append(f"- **{s['config']}**: {', '.join(bits) if bits else 'results and traces present'}")
    L.append("")
    L.append("See `KNOWN_GAPS.md` before drawing conclusions, in particular G6 (prices paid = $0),")
    L.append("G25 (no measured saving is possible on a free pool) and G13/G14 (estimator inputs).")
    L.append("")
    return "\n".join(L) + "\n"


def main(argv):
    prices, mult, basis = load_policy_prices()
    summaries = [summarise_config(c, prices, mult) for c in CONFIGS]
    out = render(summaries, basis)
    if "--print" in argv:
        print(out)
        return 0
    path = os.path.join(ROOT, "RESULTS.md")
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(out)
    print(f"wrote {path}")
    if not any(s["has_results"] for s in summaries):
        print("NOTE: no run artefacts found yet, so every measured cell reads 'missing'.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
