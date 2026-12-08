/**
 * Generate POLICY.md from policy/policy.yaml.
 *
 * POLICY.md is a VIEW. policy.yaml is the source of truth (CLAUDE.md #8), so
 * never hand-edit POLICY.md: run this instead.
 *
 *   docker/run.sh node --experimental-strip-types scripts/gen_policy_md.ts
 *
 * Pass --check to verify the committed POLICY.md is up to date (exit 1 if not)
 * without writing anything.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPolicyFromString, type Policy } from "../src/policy.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const YAML_PATH = join(ROOT, "policy", "policy.yaml");
const MD_PATH = join(ROOT, "POLICY.md");

function render(p: Policy): string {
	const L: string[] = [];
	L.push("# POLICY");
	L.push("");
	L.push("**Generated from `policy/policy.yaml` by `scripts/gen_policy_md.ts`. Do not edit by hand.**");
	L.push("");
	L.push(`Policy version: \`${p.policy_version}\``);
	L.push("");
	L.push("This is the readable view of the rules the running plugin obeys. The code");
	L.push("reads the YAML at runtime, so if this document and the router ever disagree,");
	L.push("the YAML is what ran and this file is stale.");
	L.push("");

	L.push("## Tiers");
	L.push("");
	L.push(`Cheapest to strongest: ${p.tiers.map((t) => `\`${t}\``).join(" -> ")}`);
	L.push("");

	L.push("## Models");
	L.push("");
	L.push("| Tier | Name | Model id | Effort? | Context | Input $/Mtok | Output $/Mtok | Price basis | Cache observed? |");
	L.push("|---|---|---|---|---|---|---|---|---|");
	for (const m of p.models) {
		const cache = m.cache_observed === undefined ? "(provider default)" : m.cache_observed ? "**yes**" : "no";
		L.push(`| ${m.tier} | ${m.name} | \`${m.id}\` | ${m.supports_effort ? "yes" : "no"} | ${m.context_tokens?.toLocaleString?.() ?? "?"} | ${m.input_usd_per_mtok} | ${m.output_usd_per_mtok} | ${m.price_basis}${m.price_stand_in_for ? ` (for \`${m.price_stand_in_for}\`)` : ""} | ${cache} |`);
	}
	L.push("");
	const standIns = p.models.filter((m) => m.price_basis === "stand-in");
	if (standIns.length > 0) {
		L.push(`${standIns.length} of ${p.models.length} models price as **stand-in**: the model we actually run is free, so the paid listing of the same model is used for estimates. Every figure derived from these is an estimate, never money spent.`);
		L.push("");
	}

	L.push("## Providers and caching");
	L.push("");
	L.push("| Provider | Cache TTL | TTL measured from | Read mult | Write mult | Cache observed? |");
	L.push("|---|---|---|---|---|---|");
	for (const [name, prov] of Object.entries(p.providers ?? {})) {
		L.push(`| ${name} | ${prov.cache_ttl_s}s | ${prov.cache_ttl_measured_from} | ${prov.cache_read_multiplier}x | ${prov.cache_write_multiplier}x | ${prov.cache_observed ? "yes" : "**no**"} |`);
	}
	L.push("");

	L.push("## When a decision is made");
	L.push("");
	L.push(`- Between calls: ${p.decision_point?.apply_between_calls ? "yes" : "no"}`);
	L.push(`- Takes effect on: the ${p.decision_point?.takes_effect_on_call} call`);
	L.push(`- Decide inside \`before_provider_request\`: ${p.decision_point?.decide_inside_before_provider_request ? "yes" : "**no**"}`);
	L.push("");

	L.push("## Floors");
	L.push("");
	if (p.floors.length === 0) {
		L.push("None declared.");
	} else {
		L.push("Applied **after** the engine, so no engine output and no task text can go below them.");
		L.push("");
		L.push("| Path | Minimum tier | Why |");
		L.push("|---|---|---|");
		for (const f of p.floors) L.push(`| \`${f.path_glob}\` | ${f.min_tier} | ${f.reason ?? ""} |`);
	}
	L.push("");

	L.push("## How hard a floor is");
	L.push("");
	L.push(`A floor-mandated upgrade bypasses the switch gates: **${p.floors_enforcement?.mandatory_bypasses_switch_gating ? "yes" : "no"}**.`);
	L.push("");
	L.push("If this were off, a spent switch budget or a warm-cache break-even test could block a floor-mandated upgrade, and the session would keep running below a floor — making the floor advisory rather than a floor.");
	L.push("");

	L.push("## Step up");
	L.push("");
	L.push(`Immediate, on first occurrence: ${(p.step_up.immediate ?? []).map((s) => `\`${s}\``).join(", ") || "none"}`);
	L.push("");
	L.push("With hysteresis, only once the threshold is met:");
	L.push("");
	L.push("| Signal | Threshold |");
	L.push("|---|---|");
	for (const [k, v] of Object.entries(p.step_up.hysteresis ?? {})) L.push(`| ${k.replace(/_/g, " ")} | ${v} |`);
	L.push("");
	L.push(`At most ${p.step_up.max_tiers_per_step} tier(s) per step.`);
	L.push("");

	L.push("## Step down");
	L.push("");
	L.push(`- Needs ${p.step_down.clean_turns_required} clean turns in a row (no failures, progress made)`);
	L.push(`- Moves at most ${p.step_down.max_tiers_per_step} tier(s) at a time`);
	L.push(`- Never below a floor: ${p.step_down.never_below_floor ? "yes" : "no"}`);
	L.push("");

	L.push("## Switching");
	L.push("");
	L.push(`- At most ${p.switching.max_switches_per_task} switches per task`);
	L.push(`- At least ${p.switching.min_calls_between_switches} calls between switches`);
	L.push(`- Blocked when the cache is warm and expected remaining calls are below break-even: ${p.switching.block_when_warm_and_below_breakeven ? "yes" : "no"} (applies to cost-saving downgrades only; an upgrade is justified by a signal or a floor, never by cost)`);
	L.push(`- Prefers switching when the cache is cold: ${p.switching.prefer_switch_when_cache_cold ? "yes" : "no"}`);
	L.push(`- Cold-cache triggers: ${(p.switching.cold_cache_triggers ?? []).map((t) => `\`${t}\``).join(", ") || "none"}`);
	L.push(`- Every blocked switch is logged with its rule: ${p.switching.log_blocked_switches ? "yes" : "no"}`);
	L.push(`- Break-even prior: ${p.switching.expected_total_calls_per_task} calls per task, ${p.switching.expected_output_tokens_per_call} output tokens per call`);
	L.push(`- Break-even may veto: \`${p.switching.breakeven_applies_to}\`. A dearer model never repays its cache re-warm on cost, so with \`downgrades_only\` an upgrade is never vetoed on cost grounds — it is justified by a signal or a floor. Cost is still priced and traced for it.`);
	L.push("");

	L.push("## Per-task limits");
	L.push("");
	L.push(`- **Cost ceiling: ${p.limits?.cost_ceiling_usd_per_task} per task** (basis: \`${p.limits?.cost_ceiling_basis}\`). **Enforced**: once estimated spend reaches it, non-mandatory upgrades are refused and traced as \`cost_ceiling_exceeded\`. A floor can still exceed it, because a payments change does not get cheaper when the budget runs out — and the trace records it when that happens.`);
	L.push(`- **Latency target: ${p.limits?.latency_target_ms_per_call} ms per call.** **Not enforced** (\`latency_target_enforced: ${p.limits?.latency_target_enforced}\`). Every call is timed against it and the receipt reports how many exceeded it, but latency never gates a decision: there is no evidence here that picking a model on latency improves anything, and a rule invented to satisfy a checklist would be worse than an honest measurement.`);
	L.push("");
	L.push("Both figures are in stand-in-price dollars, so the ceiling binds on the ESTIMATE rather than on money spent — every model in this pool is free (KNOWN_GAPS G6).");
	L.push("");

	L.push("## Effort");
	L.push("");
	L.push(`Mode: \`${p.effort.mode}\`. The router changes the model only. On some providers an effort change invalidates the message cache, and there is no measurement here to justify paying that.`);
	L.push("");

	L.push("## Context integrity");
	L.push("");
	for (const [k, v] of Object.entries(p.context_integrity ?? {})) L.push(`- ${k.replace(/_/g, " ")}: **${v ? "yes" : "no"}**`);
	L.push("");

	L.push("## Provider errors");
	L.push("");
	L.push(`- Retry up to ${p.provider_errors.max_retries} times, honouring \`Retry-After\`: ${p.provider_errors.honour_retry_after ? "yes" : "no"}`);
	L.push(`- On persistent failure, fall back to a model at tier \`${p.provider_errors.fallback_min_tier}\` or higher (never a downgrade)`);
	L.push(`- Counts as a routing switch: ${p.provider_errors.counts_as_switch ? "yes" : "**no**"}`);
	L.push(`- Traced as: ${(p.provider_errors.trace_fields ?? []).map((f) => `\`${f}\``).join(", ")}`);
	L.push("");

	L.push("## Engines");
	L.push("");
	L.push(`Active: \`${p.engines.active}\`. Available: ${p.engines.available.map((e) => `\`${e}\``).join(", ")}.`);
	L.push("");
	L.push(`The engine suggests; this policy decides. Swapping the engine does not change any rule above.`);
	L.push("");
	L.push(`- \`rules\` (no LLM): default tier \`${p.engines.rules.default_tier}\`.`);
	L.push(`  - reads as high-risk: ${(p.engines.rules.strong_keywords ?? []).map((k) => `\`${k}\``).join(", ")}`);
	L.push(`  - reads as low-risk: ${(p.engines.rules.cheap_keywords ?? []).map((k) => `\`${k}\``).join(", ")}`);
	L.push(`- \`hosted\`: enabled ${p.engines.hosted.enabled ? "yes" : "no"}, model ${p.engines.hosted.model ?? "not configured"} (Phase 6).`);
	L.push("");

	return L.join("\n") + "\n";
}

const policy = loadPolicyFromString(readFileSync(YAML_PATH, "utf8"));
const rendered = render(policy);

if (process.argv.includes("--check")) {
	let current = "";
	try {
		current = readFileSync(MD_PATH, "utf8");
	} catch {
		console.error("POLICY.md is missing. Run scripts/gen_policy_md.ts.");
		process.exit(1);
	}
	if (current !== rendered) {
		console.error("POLICY.md is out of date with policy/policy.yaml. Run scripts/gen_policy_md.ts.");
		process.exit(1);
	}
	console.log("POLICY.md is up to date.");
} else {
	writeFileSync(MD_PATH, rendered);
	console.log(`wrote ${MD_PATH} from ${YAML_PATH} (policy ${policy.policy_version})`);
}
