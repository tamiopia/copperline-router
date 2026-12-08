import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadPolicyFromString, modelByName, type Policy } from "../src/policy.ts";
import { cacheWarmth, counterfactualCost, estimate, type CostInputs } from "../src/cost.ts";

function realPolicy(): Policy {
	return loadPolicyFromString(readFileSync(new URL("../policy/policy.yaml", import.meta.url), "utf8"));
}

const P = realPolicy();
const strong = modelByName(P, "strong");
const cheap = modelByName(P, "cheap");

function inputs(over: Partial<CostInputs> = {}): CostInputs {
	return {
		fromModel: strong,
		toModel: cheap,
		prefixTokens: 10_000,
		secondsSinceLastCall: 10,
		expectedRemainingCalls: 10,
		expectedOutputTokensPerCall: 500,
		...over,
	};
}

test("TTL comes from policy, not from code", () => {
	assert.equal(cacheWarmth(P, inputs()).ttl, 300);
	assert.equal(P.providers.openrouter.cache_ttl_s, 300);
});

test("cache is warm inside the TTL and cold past it", () => {
	assert.equal(cacheWarmth(P, inputs({ secondsSinceLastCall: 299 })).warm, true);
	const cold = cacheWarmth(P, inputs({ secondsSinceLastCall: 301 }));
	assert.equal(cold.warm, false);
	assert.equal(cold.reason, "idle_exceeds_ttl");
});

test("compaction and a new sub-task make the cache cold regardless of elapsed time", () => {
	const afterCompact = cacheWarmth(P, inputs({ secondsSinceLastCall: 1, compactionSinceLastCall: true }));
	assert.equal(afterCompact.warm, false);
	assert.equal(afterCompact.reason, "after_compaction");

	const sub = cacheWarmth(P, inputs({ secondsSinceLastCall: 1, newSubtask: true }));
	assert.equal(sub.warm, false);
	assert.equal(sub.reason, "new_subtask");
});

test("no prefix means nothing to keep warm", () => {
	assert.equal(cacheWarmth(P, inputs({ prefixTokens: 0 })).reason, "no_prefix");
});

// Hand-checkable arithmetic. strong: in 0.25, out 2.00 $/Mtok. cheap: in 0.08, out 0.20.
// read multiplier 0.1, write multiplier 1.25. prefix 10k tokens, out 500/call.
test("per-call components match hand arithmetic", () => {
	const e = estimate(P, inputs({ expectedRemainingCalls: 1, secondsSinceLastCall: 10 }));
	// Staying, warm, 1 call: 10000*0.25/1e6*0.1 + 500*2.00/1e6
	//                      = 0.00025            + 0.001      = 0.00125
	assert.ok(Math.abs(e.stay_cost - 0.00125) < 1e-12, `stay_cost was ${e.stay_cost}`);
	// Switching, 1 call: 10000*0.08/1e6*1.25 + 500*0.20/1e6
	//                  = 0.001               + 0.0001        = 0.0011
	assert.ok(Math.abs(e.switch_cost - 0.0011) < 1e-12, `switch_cost was ${e.switch_cost}`);
});

test("a warm cache makes a short remaining run favour staying", () => {
	// Few calls left: the re-warm on the new model cannot be earned back.
	const e = estimate(P, inputs({ prefixTokens: 200_000, expectedRemainingCalls: 1, expectedOutputTokensPerCall: 50 }));
	assert.equal(e.cache_warm, true);
	assert.ok(e.switch_cost > e.stay_cost, "switching should look worse here");
	assert.ok(e.break_even_calls > 1);
});

test("a long remaining run favours switching to the cheaper model", () => {
	const e = estimate(P, inputs({ prefixTokens: 200_000, expectedRemainingCalls: 200, expectedOutputTokensPerCall: 500 }));
	assert.ok(e.switch_cost < e.stay_cost, "over many calls the cheaper model wins");
	assert.ok(e.break_even_calls < 200);
});

test("break-even is the crossover point, and the costs agree with it", () => {
	const base = inputs({ prefixTokens: 200_000, expectedOutputTokensPerCall: 500 });
	const n = estimate(P, base).break_even_calls;
	assert.ok(Number.isFinite(n) && n > 1, `break-even was ${n}`);

	const atN = estimate(P, { ...base, expectedRemainingCalls: n });
	assert.ok(atN.switch_cost <= atN.stay_cost, "at break-even, switching is no worse");

	const belowN = estimate(P, { ...base, expectedRemainingCalls: n - 1 });
	assert.ok(belowN.switch_cost > belowN.stay_cost, "one call earlier, switching is worse");
});

test("a cold cache removes the switch penalty: staying pays the write too", () => {
	const warm = estimate(P, inputs({ prefixTokens: 200_000, secondsSinceLastCall: 10, expectedRemainingCalls: 5 }));
	const cold = estimate(P, inputs({ prefixTokens: 200_000, secondsSinceLastCall: 999, expectedRemainingCalls: 5 }));
	assert.equal(cold.cache_warm, false);
	// The switch costs the same either way; it is STAYING that got more
	// expensive, which is why a cold cache is the moment to switch.
	assert.equal(warm.switch_cost, cold.switch_cost);
	assert.ok(cold.stay_cost > warm.stay_cost);
	assert.ok(cold.break_even_calls <= warm.break_even_calls);
});

test("switching to a more expensive model never breaks even on cost alone", () => {
	const e = estimate(P, inputs({ fromModel: cheap, toModel: strong, expectedRemainingCalls: 1000 }));
	assert.equal(e.never_breaks_even, true);
	assert.ok(e.switch_cost > e.stay_cost);
	// This is correct and important: an upgrade is justified by signals or a
	// floor, never by the cost model. The cost model's job is to say what it
	// costs, not to veto a needed upgrade.
});

test("estimates declare that prices are stand-ins and caching was never observed", () => {
	const e = estimate(P, inputs());
	assert.equal(e.prices_are_stand_in, true);
	assert.equal(e.cache_observed, false, "E1 measured cached_tokens = 0");
	assert.match(e.unit, /usd-estimate@stand-in-prices/);
});

test("expectedRemainingCalls below 1 is treated as 1 rather than producing a negative cost", () => {
	const e = estimate(P, inputs({ expectedRemainingCalls: 0 }));
	assert.ok(e.stay_cost > 0);
	assert.ok(e.switch_cost > 0);
});

test("counterfactual cost of staying on one model sums per call", () => {
	const calls = [
		{ prefixTokens: 10_000, outputTokens: 500, cacheWarm: false },
		{ prefixTokens: 10_000, outputTokens: 500, cacheWarm: true },
	];
	const got = counterfactualCost(P, strong, calls);
	// cold: 10000*0.25/1e6*1.25 = 0.003125 ; out 500*2/1e6 = 0.001
	// warm: 10000*0.25/1e6*0.1  = 0.00025  ; out 0.001
	assert.ok(Math.abs(got - (0.003125 + 0.001 + 0.00025 + 0.001)) < 1e-12, `got ${got}`);
});

test("unknown provider fails loudly instead of pricing at zero", () => {
	const broken = { ...strong, provider: "nowhere" };
	assert.throws(() => estimate(P, inputs({ fromModel: broken })), /no provider policy/);
});
