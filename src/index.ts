/**
 * Copperline Router — Pi extension entry point.
 *
 * This file only WIRES Pi's hooks to the router core (src/router.ts). The
 * decision logic lives there so it can be unit-tested without Pi.
 *
 * Context integrity (CLAUDE.md #6): every handler here is read-only with
 * respect to the request. `before_provider_request` and `turn_end` return
 * `undefined`, which Pi defines as "leave it unchanged". Nothing touches the
 * system prompt, the tool list or earlier messages, because any front-of-
 * request change is a cache miss on every subsequent call.
 *
 * Decision timing (E4): decisions are made BETWEEN calls, from the outcome of
 * the call that just finished, and applied with `pi.setModel` so they take
 * effect on the next call. We never decide inside `before_provider_request` —
 * the payload is already built by then, so the choice would land one call
 * later than the trace claims.
 *
 * Effort is never changed (policy.effort.mode = never_change).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { receipt, routeExplanation } from "./commands.ts";
import { RulesEngine } from "./engines/rules.ts";
import { loadPolicyFromString, modelByName, type Policy } from "./policy.ts";
import { Router } from "./router.ts";
import { TraceWriter } from "./trace.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

function loadPolicy(): Policy {
	const explicit = process.env.COPPERLINE_POLICY;
	const candidates = [explicit, join(HERE, "..", "policy", "policy.yaml"), join(process.cwd(), "policy", "policy.yaml")].filter(Boolean) as string[];
	const errors: string[] = [];
	for (const path of candidates) {
		try {
			return loadPolicyFromString(readFileSync(path, "utf8"));
		} catch (err) {
			errors.push(`${path}: ${String(err)}`);
		}
	}
	// Loud failure: a router that cannot read its policy must not invent one.
	throw new Error(`copperline: could not load policy.yaml. Tried:\n${errors.join("\n")}`);
}

/** Rough token estimate for a provider payload, ~4 chars per token. */
function estimatePrefixTokens(payload: unknown): number {
	try {
		return Math.ceil(JSON.stringify(payload ?? {}).length / 4);
	} catch {
		return 0;
	}
}

/** Does this bash command look like a test run? Keywords, not magic. */
const TEST_HINT = /(^|\s)(npm\s+(run\s+)?test|pytest|jest|vitest|go\s+test|cargo\s+test|mvn\s+test|tox|node\s+--test|unittest)(\s|$)/;

export default function (pi: any) {
	const policy = loadPolicy();
	const traceFile = process.env.COPPERLINE_TRACE_FILE ?? join(process.env.COPPERLINE_TRACE_DIR ?? "traces", "decisions.jsonl");
	const trace = new TraceWriter({
		file: traceFile,
		policyVersion: policy.policy_version,
		taskId: process.env.COPPERLINE_TASK_ID ?? null,
	});

	const engineName = policy.engines.active;
	if (engineName !== "rules") {
		// engines/hosted.ts arrives in Phase 6. Failing loudly beats silently
		// running a different engine than the policy names.
		throw new Error(`copperline: engine "${engineName}" is not implemented yet; policy.engines.active must be "rules" for now`);
	}

	const router = new Router({ policy, engine: new RulesEngine(policy), trace, startModel: null });

	// Proof of load, written before any session exists.
	//
	// Every other record needs a session or a provider call, so a run that dies
	// during setup leaves no evidence the extension was ever there — which is
	// exactly the state KNOWN_GAPS G10 is about. This line costs no provider
	// request and distinguishes "the plugin did not load" from "the plugin
	// loaded and the run failed for another reason".
	trace.write({
		call_index: 0,
		level: "extension_loaded",
		engine: null,
		engine_input: {
			policy_version: policy.policy_version,
			engine_active: policy.engines.active,
			models: policy.models.map((m) => m.name),
			trace_file: traceFile,
			cwd: process.cwd(),
			pid: process.pid,
		},
	});

	/**
	 * Tool arguments, captured at tool_execution_start and keyed by call id.
	 *
	 * tool_execution_end documents only toolCallId/toolName/result/isError, so
	 * `event.args` is not reliably present there. Reading it from the end event
	 * silently yielded "" and made every test run look like a plain command
	 * failure — the exact silent misclassification KNOWN_GAPS G15 warned about,
	 * confirmed by the G15 run.
	 */
	const toolArgs = new Map<string, any>();

	// Routing off (configs A and B): pin one model and stop deciding, but keep
	// the plugin loaded and logging exactly as it does with routing on. A and
	// Best then differ in routing alone, so a difference in results cannot be
	// blamed on whether anything was instrumented.
	if ((process.env.COPPERLINE_ROUTING ?? "on").toLowerCase() === "off") {
		const pinName = process.env.COPPERLINE_PIN_MODEL ?? policy.models.at(-1)!.name;
		try {
			router.pin(pinName);
			trace.write({
				call_index: 0,
				level: "routing_off",
				engine: null,
				engine_input: { pinned_to: pinName, source: "COPPERLINE_ROUTING=off" },
				rule_fired: `pinned:${pinName}`,
				decision: { from_model: pinName, to_model: pinName, effort: null, switched: false },
			});
		} catch (err) {
			throw new Error(`copperline: COPPERLINE_PIN_MODEL="${pinName}" is not a model in policy.yaml (${String(err)})`);
		}
	}

	/** Guards the pre-call-1 decision so it happens exactly once. */
	let firstDecisionMade = false;
	/** Turn-local progress tracking. */
	let turnHadSuccessfulTool = false;
	let turnHadErrorTool = false;
	/**
	 * Did any call in this turn actually return tokens? A turn whose every
	 * provider call 429'd produced nothing, so counting it as a clean turn let
	 * clean_turns climb during an outage and triggered a spurious step-down
	 * (seen in the G15 run).
	 */
	let turnProducedTokens = false;

	async function applyDecision(ctx: any, opts: { newSubtask?: boolean; beforeFirstCall?: boolean } = {}): Promise<void> {
		// Belt and braces for configs A and B: while pinned, setModel is never
		// reached. decideForNextCall already returns null when pinned, but this
		// makes the guarantee local and obvious rather than inherited.
		if (router.isPinned) return;
		const outcome = router.decideForNextCall(opts);
		if (!outcome || !outcome.decision.switched) return;
		const target = modelByName(policy, outcome.decision.to_model);
		try {
			const found = ctx?.modelRegistry?.find?.(target.provider, target.id);
			if (!found) {
				console.error(`[copperline] model not in registry: ${target.provider}/${target.id}; staying put`);
				return;
			}
			const ok = await pi.setModel(found);
			if (!ok) console.error(`[copperline] setModel refused ${target.id} (no credentials for ${target.provider}?)`);
		} catch (err) {
			console.error(`[copperline] setModel failed: ${String(err)}`);
		}
	}

	pi.on("session_start", async (event: any, ctx: any) => {
		// model_select does not fire on session restore, so read the starting
		// model here.
		trace.setSessionId(event?.sessionId ?? ctx?.sessionId ?? null);
		const startId: string | undefined = ctx?.model?.id;
		const known = startId ? policy.models.find((m) => m.id === startId) : undefined;
		// Seed the router with the real starting model, so the first decision
		// is a genuine switch and setModel is actually called (E7 bug).
		if (known) router.setCurrentModel(known.name);
		trace.write({
			call_index: 0,
			level: "session_start",
			engine: null,
			engine_input: { ctx_model: startId ?? null, recognised: Boolean(known) },
			decision: { from_model: null, to_model: known?.name ?? null, effort: null, switched: false },
			rule_fired: known ? `start:${known.name}` : "start:unknown_model_not_in_policy",
		});
	});

	// Capture the task text without altering it, then decide BEFORE call 1.
	//
	// Deciding here rather than in session_start is deliberate: the task text
	// only exists once the user's input arrives, and the engine's main input is
	// that text. session_start fires too early to route on anything but a
	// default, which would spend call 1 on the wrong model.
	pi.on("input", async (event: any, ctx: any) => {
		const text = typeof event?.text === "string" ? event.text : typeof event?.content === "string" ? event.content : null;
		if (text) router.setTaskText(text);
		if (!firstDecisionMade) {
			firstDecisionMade = true;
			await applyDecision(ctx, { beforeFirstCall: true });
		}
		return undefined; // never transform the input
	});

	pi.on("before_provider_request", async (event: any) => {
		router.noteCallStarted(estimatePrefixTokens(event?.payload));
		return undefined; // READ-ONLY: never edit the request prefix
	});

	pi.on("after_provider_response", async (event: any, ctx: any) => {
		const status = event?.status;

		// Count EVERY provider response, success or failure, including retried
		// attempts (Pi fires this hook for each). This is the only honest
		// request counter available to us: OpenRouter's GET /api/v1/key reports
		// credit spend, not request count, and reads 0 on a free pool
		// (KNOWN_GAPS G22). `scripts/count_requests.py` totals these records.
		//
		// Deliberately carries provider_error: null so it can never be mistaken
		// for a routing decision or disturb a switch count.
		trace.write({
			call_index: router.stats().callIndex,
			level: "provider_response",
			engine: null,
			engine_input: {
				status: status ?? null,
				retry_after: event?.headers?.["retry-after"] ?? null,
				billable_attempt: typeof status === "number",
			},
			decision: null,
		});

		if (typeof status !== "number" || status < 400) return;
		const retryAfterRaw = event?.headers?.["retry-after"];
		const { shouldFallback } = router.recordProviderError({
			code: status,
			provider_name: event?.headers?.["x-provider-name"] ?? null,
			retry_after_s: retryAfterRaw === undefined ? null : Number(retryAfterRaw),
		});
		if (!shouldFallback) return;

		// Persistent failure: move to another model at the same tier or higher.
		// This is NOT a routing switch and does not spend switch budget.
		const fb = router.providerFallback();
		if (!fb) return;
		try {
			const found = ctx?.modelRegistry?.find?.(fb.provider, fb.id);
			if (found && (await pi.setModel(found))) router.applyProviderFallback(fb);
		} catch (err) {
			console.error(`[copperline] provider fallback failed: ${String(err)}`);
		}
	});

	pi.on("tool_execution_start", async (event: any) => {
		const id = String(event?.toolCallId ?? "");
		// `input` is the documented shape for built-in tools ({command, ...});
		// `args` is carried by the start/update events. Keep whichever arrives.
		if (id) toolArgs.set(id, event?.input ?? event?.args ?? {});
	});

	pi.on("tool_execution_end", async (event: any) => {
		const name = String(event?.toolName ?? "");
		const id = String(event?.toolCallId ?? "");
		const a = event?.input ?? event?.args ?? toolArgs.get(id) ?? {};
		if (id) toolArgs.delete(id);
		const isError = Boolean(event?.isError);
		if (isError) turnHadErrorTool = true;
		else turnHadSuccessfulTool = true;

		if (name === "bash" || name === "shell" || name === "run") {
			const cmd = String(a?.command ?? a?.cmd ?? a?.script ?? "");
			if (cmd === "") {
				// Never classify blind: an unreadable command would otherwise be
				// filed as a generic failure and quietly skew the signals.
				console.error("[copperline] bash tool args unreadable; signal not recorded for this call");
				return undefined;
			}
			if (TEST_HINT.test(cmd)) router.signalsView.recordTestRun(!isError);
			else router.signalsView.recordCommand(!isError);
		} else if (name === "edit" || name === "write" || name === "str_replace" || name === "apply_patch") {
			const path = String(a?.path ?? a?.file_path ?? a?.filename ?? "");
			if (path) {
				router.signalsView.recordEdit(path);
				router.notePath(path);
			}
			if (isError) router.signalsView.recordCommand(false);
		} else if (name === "read" || name === "cat") {
			const path = String(a?.path ?? a?.file_path ?? "");
			if (path) router.notePath(path);
		}

		// An error naming the arguments is a protocol failure, not a task
		// failure: the model did not call the tool correctly.
		const resultText = typeof event?.result === "string" ? event.result : JSON.stringify(event?.result ?? "");
		if (isError && /invalid (argument|parameter|input)|schema|required property|unknown tool|validation/i.test(resultText)) {
			router.signalsView.recordInvalidToolCall();
		}
	});

	pi.on("message_end", async (event: any) => {
		if (event?.message?.role !== "assistant") return undefined;
		const u = event?.message?.usage ?? {};
		const modelId = String(event?.message?.model ?? "");
		const known = policy.models.find((m) => m.id === modelId);
		if ((u.output ?? 0) > 0 || (u.input ?? 0) > 0) turnProducedTokens = true;
		router.recordUsage({
			cacheRead: u.cacheRead ?? 0,
			cacheWrite: u.cacheWrite ?? 0,
			uncachedInput: u.input ?? 0,
			output: u.output ?? 0,
			// Only a provider-supplied cost is a measurement; anything else is
			// an estimate and must not be recorded as cost_usd.
			costUsdFromProvider: u?.cost?.totalFromProvider ? (u.cost.total ?? null) : null,
			model: known?.name ?? modelId,
		});
		trace.write({
			call_index: router.stats().callIndex,
			level: "usage",
			engine: null,
			engine_input: { message_model: modelId },
			reported_usage: {
				cache_read: u.cacheRead ?? 0,
				cache_write: u.cacheWrite ?? 0,
				uncached_input: u.input ?? 0,
				output: u.output ?? 0,
				cost_usd: u?.cost?.totalFromProvider ? (u.cost.total ?? null) : null,
			},
		});
		return undefined; // never replace the message
	});

	pi.on("turn_end", async (event: any, ctx: any) => {
		const progress = turnProducedTokens && (turnHadSuccessfulTool || (!turnHadErrorTool && (event?.toolResults?.length ?? 0) === 0));
		router.signalsView.endTurn(progress);
		turnHadSuccessfulTool = false;
		turnHadErrorTool = false;
		turnProducedTokens = false;

		// Decide here: the turn's outcome is known and the next provider
		// request has not been built yet (E4).
		firstDecisionMade = true;
		await applyDecision(ctx);
		return undefined; // never propose context entries
	});

	// Compaction rewrites history, so the cache is cold regardless of elapsed time.
	pi.on("session_compact", async () => {
		router.noteCompaction();
	});
	pi.on("session_before_compact", async () => {
		router.noteCompaction();
	});

	pi.on("model_select", async (event: any) => {
		trace.write({
			call_index: router.stats().callIndex,
			level: "model_select",
			engine: null,
			rule_fired: `source:${event?.source ?? "unknown"}`,
			decision: {
				from_model: policy.models.find((m) => m.id === event?.previousModel?.id)?.name ?? event?.previousModel?.id ?? null,
				to_model: policy.models.find((m) => m.id === event?.model?.id)?.name ?? event?.model?.id ?? null,
				effort: null,
				// Reported by Pi, not chosen here: this record observes the
				// change, it does not claim credit for it.
				switched: false,
			},
		});
	});

	pi.registerCommand("route", {
		description: "Explain recent routing decisions; /route off pins one model",
		handler: async (args: string, ctx: any) => {
			const arg = (args ?? "").trim().toLowerCase();

			if (arg === "off" || arg.startsWith("off ")) {
				const requested = arg.split(/\s+/)[1];
				const pinName = requested ?? router.currentModel ?? policy.models.at(-1)!.name;
				try {
					router.pin(pinName);
				} catch {
					ctx?.ui?.notify?.(`Unknown model "${pinName}". Known: ${policy.models.map((m) => m.name).join(", ")}`, "error");
					return;
				}
				const target = modelByName(policy, pinName);
				const found = ctx?.modelRegistry?.find?.(target.provider, target.id);
				if (found) await pi.setModel(found);
				ctx?.ui?.notify?.(`Routing OFF. Pinned to ${pinName} (${target.id}). Re-enable with /route on.`, "info");
				return;
			}

			if (arg === "on") {
				router.unpin();
				ctx?.ui?.notify?.("Routing ON.", "info");
				return;
			}

			if (arg === "receipt") {
				ctx?.ui?.notify?.(receipt({ policy, records: trace.all(), usage: router.stats().usage, latenciesMs: router.stats().latenciesMs, counterfactualModel: policy.models.at(-1)!.name }), "info");
				return;
			}

			ctx?.ui?.notify?.(routeExplanation(trace.all(), 5), "info");
		},
	});

	pi.on("session_shutdown", async () => {
		const text = receipt({ policy, records: trace.all(), usage: router.stats().usage, latenciesMs: router.stats().latenciesMs, counterfactualModel: policy.models.at(-1)!.name });

		// Write the receipt to a file as well as stdout, so a Harbor run leaves
		// one per task in runs/ rather than only in captured agent output.
		const receiptPath = process.env.COPPERLINE_RECEIPT_FILE ?? join(dirname(traceFile), `receipt-${process.env.COPPERLINE_TASK_ID ?? "task"}.txt`);
		try {
			mkdirSync(dirname(receiptPath), { recursive: true });
			writeFileSync(receiptPath, text + "
");
		} catch (err) {
			console.error(`[copperline] could not write receipt to ${receiptPath}: ${String(err)}`);
		}

		trace.write({
			call_index: router.stats().callIndex,
			level: "receipt",
			engine: null,
			engine_input: { switches: router.stats().switches, calls: router.stats().callIndex, models_used: [...new Set(router.stats().usage.map((u) => u.model))] },
		});
		console.log(text);
	});
}
