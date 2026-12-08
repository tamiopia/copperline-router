/**
 * Copperline Router — Pi extension entry point.
 *
 * PHASE 2 STUB. This is deliberately observe-only: it records what Pi and the
 * provider report, and makes no routing decision. The engine, policy and cost
 * estimator arrive in Phase 5. Its job right now is to prove the extension
 * loads inside Harbor's Pi container and writes a trace line (E5).
 *
 * Context integrity (CLAUDE.md #6): this extension never alters the request.
 * The `before_provider_request` handler returns `undefined`, which Pi defines
 * as leaving the payload unchanged. Nothing here touches the system prompt,
 * the tool list or earlier messages, because any front-of-request change is a
 * cache miss on every call.
 *
 * Trace records follow the schema in CLAUDE.md. Fields that only a real
 * decision can fill (engine output, estimate, rule_fired) are null or zero in
 * this stub rather than invented.
 *
 * Retrieval: inside a Harbor sandbox the trace file may not be reachable from
 * the host, so every record is ALSO written to stdout behind a fixed marker.
 * Grepping the marker in Harbor's agent log is how E5 recovers the line.
 */

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const TRACE_DIR = process.env.COPPERLINE_TRACE_DIR ?? "traces";
const TRACE_FILE = process.env.COPPERLINE_TRACE_FILE ?? join(TRACE_DIR, "decisions.jsonl");
/** Fixed marker so a trace line can be recovered from a log stream. */
const STDOUT_MARKER = "COPPERLINE_TRACE";
const POLICY_VERSION = "0.0.0-stub";

let callIndex = 0;
let sessionId: string | null = null;
let currentModel: string | null = null;
/** Set by after_provider_response, consumed by the next record written. */
let pendingProviderError: Record<string, unknown> | null = null;
let pendingRetryCount = 0;

function modelName(m: any): string | null {
	if (!m) return null;
	return `${m.provider ?? "?"}/${m.id ?? "?"}`;
}

/** One JSON object per line, per CLAUDE.md. */
function writeTrace(partial: Record<string, unknown>): void {
	const record = {
		ts: new Date().toISOString(),
		task_id: process.env.COPPERLINE_TASK_ID ?? null,
		session_id: sessionId,
		call_index: callIndex,
		level: "call",
		policy_version: POLICY_VERSION,
		engine: null,
		engine_input: {},
		engine_output: null,
		rule_fired: null,
		decision: {
			from_model: currentModel,
			to_model: currentModel,
			effort: null,
			// A stub makes no decisions, so it never claims a switch.
			switched: false,
		},
		estimate: null,
		reported_usage: null,
		provider_error: pendingProviderError,
		retry_count: pendingRetryCount,
		task_outcome: null,
		...partial,
	};

	const line = JSON.stringify(record);

	// stdout copy first: it is the retrieval path that survives a sandbox whose
	// filesystem we cannot read afterwards.
	console.log(`${STDOUT_MARKER} ${line}`);

	try {
		mkdirSync(dirname(TRACE_FILE), { recursive: true });
		appendFileSync(TRACE_FILE, line + "\n");
	} catch (err) {
		// Never let tracing break a run; the stdout copy is already out.
		console.error(`[copperline] trace write failed (${TRACE_FILE}): ${String(err)}`);
	}

	pendingProviderError = null;
	pendingRetryCount = 0;
}

export default function (pi: any) {
	pi.on("session_start", async (event: any, ctx: any) => {
		// model_select does not fire on session restore, so the starting model
		// must be read here (Pi docs; CLAUDE.md tech notes).
		currentModel = modelName(ctx?.model);
		sessionId = event?.sessionId ?? ctx?.sessionId ?? null;
		writeTrace({
			level: "session_start",
			decision: { from_model: null, to_model: currentModel, effort: null, switched: false },
		});
	});

	pi.on("before_provider_request", async (event: any, ctx: any) => {
		callIndex += 1;
		// payload.model is what is actually being sent, so it is the authority
		// on which model this call used.
		const payloadModel = event?.payload?.model ?? null;
		currentModel = modelName(ctx?.model) ?? currentModel;
		writeTrace({
			level: "call",
			engine_input: { payload_model: payloadModel },
		});
		// Observe only — see header.
		return undefined;
	});

	pi.on("after_provider_response", async (event: any) => {
		const status = event?.status ?? null;
		if (typeof status === "number" && status >= 400) {
			// Keep a provider failure distinct from a routing decision
			// (CLAUDE.md trace schema notes, observations/E6).
			pendingProviderError = {
				code: status,
				retry_after_s: event?.headers?.["retry-after"] ?? null,
			};
			// This hook also fires for retried attempts, so each extra 4xx/5xx
			// on the same call counts as a retry.
			pendingRetryCount += 1;
		}
	});

	pi.on("model_select", async (event: any) => {
		const from = modelName(event?.previousModel);
		const to = modelName(event?.model);
		currentModel = to ?? currentModel;
		writeTrace({
			level: "model_select",
			// A real switch did occur here, but the stub did not choose it —
			// `engine` stays null so nothing credits this to a router decision.
			decision: { from_model: from, to_model: to, effort: null, switched: from !== to },
			rule_fired: `source:${event?.source ?? "unknown"}`,
		});
	});

	pi.on("message_end", async (event: any) => {
		if (event?.message?.role !== "assistant") return undefined;
		const u = event?.message?.usage ?? {};
		writeTrace({
			level: "usage",
			reported_usage: {
				cache_read: u.cacheRead ?? 0,
				cache_write: u.cacheWrite ?? 0,
				uncached_input: u.input ?? 0,
				output: u.output ?? 0,
				// Only a provider-supplied cost is recorded as cost_usd; a
				// locally computed one would be an estimate, not a measurement.
				cost_usd: u?.cost?.totalFromProvider ? (u.cost.total ?? null) : null,
			},
			engine_input: { message_model: event?.message?.model ?? null },
		});
		return undefined;
	});

	pi.on("session_shutdown", async () => {
		writeTrace({ level: "session_shutdown", engine_input: { total_calls: callIndex } });
	});
}
