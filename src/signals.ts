/**
 * In-run signals that argue for a stronger or cheaper model.
 *
 * Thresholds are NOT defined here — they come from policy.yaml and are passed
 * in (CLAUDE.md #8). This file only counts things and reports which named
 * conditions are currently met.
 *
 * Hysteresis lives in the reset behaviour: after a step-up is applied the
 * counters that fired are cleared, so the same evidence cannot push the model
 * up twice. Without that, one bad patch of a run would ratchet straight to the
 * top tier.
 */

export interface SignalThresholds {
	failed_commands_in_a_row: number;
	failing_test_runs_in_a_row: number;
	same_file_edits: number;
	turns_without_progress: number;
}

export interface SignalSummary {
	/** Conditions that fire on first occurrence. */
	immediate: string[];
	/** Hysteresis conditions whose thresholds are currently met. */
	hysteresisMet: string[];
	cleanTurns: number;
	counters: {
		failedCommandsInARow: number;
		failingTestRunsInARow: number;
		maxEditsToOneFile: number;
		turnsWithoutProgress: number;
	};
}

export class Signals {
	private failedCommandsInARow = 0;
	private failingTestRunsInARow = 0;
	private turnsWithoutProgress = 0;
	private cleanTurns = 0;
	private editCounts = new Map<string, number>();
	private immediate = new Set<string>();
	/** Any failure seen during the current turn, used to judge turn cleanliness. */
	private turnHadFailure = false;

	// Declared explicitly rather than as a constructor parameter property:
	// Node's --experimental-strip-types runs in strip-only mode and rejects
	// those, and the extension must load without a build step.
	private thresholds: SignalThresholds;

	constructor(thresholds: SignalThresholds) {
		this.thresholds = thresholds;
	}

	recordCommand(ok: boolean): void {
		if (ok) {
			this.failedCommandsInARow = 0;
		} else {
			this.failedCommandsInARow++;
			this.turnHadFailure = true;
		}
	}

	recordTestRun(passed: boolean): void {
		if (passed) {
			this.failingTestRunsInARow = 0;
		} else {
			this.failingTestRunsInARow++;
			this.turnHadFailure = true;
		}
	}

	recordEdit(path: string): void {
		const key = path.replace(/\\/g, "/");
		this.editCounts.set(key, (this.editCounts.get(key) ?? 0) + 1);
	}

	recordInvalidToolCall(): void {
		this.immediate.add("invalid_tool_call");
		this.turnHadFailure = true;
	}

	recordBrokenOutputFormat(): void {
		this.immediate.add("broken_output_format");
		this.turnHadFailure = true;
	}

	/**
	 * Close a turn. A turn is clean when nothing failed in it and it made
	 * progress; only clean turns count towards a step-down.
	 */
	endTurn(progress: boolean): void {
		if (progress) this.turnsWithoutProgress = 0;
		else this.turnsWithoutProgress++;

		if (this.turnHadFailure || !progress) this.cleanTurns = 0;
		else this.cleanTurns++;
		this.turnHadFailure = false;
	}

	private maxEdits(): number {
		let max = 0;
		for (const n of this.editCounts.values()) if (n > max) max = n;
		return max;
	}

	summary(): SignalSummary {
		const met: string[] = [];
		const t = this.thresholds;
		if (t.failed_commands_in_a_row > 0 && this.failedCommandsInARow >= t.failed_commands_in_a_row) met.push("failed_commands_in_a_row");
		if (t.failing_test_runs_in_a_row > 0 && this.failingTestRunsInARow >= t.failing_test_runs_in_a_row) met.push("failing_test_runs_in_a_row");
		if (t.same_file_edits > 0 && this.maxEdits() >= t.same_file_edits) met.push("same_file_edits");
		if (t.turns_without_progress > 0 && this.turnsWithoutProgress >= t.turns_without_progress) met.push("turns_without_progress");
		return {
			immediate: [...this.immediate],
			hysteresisMet: met,
			cleanTurns: this.cleanTurns,
			counters: {
				failedCommandsInARow: this.failedCommandsInARow,
				failingTestRunsInARow: this.failingTestRunsInARow,
				maxEditsToOneFile: this.maxEdits(),
				turnsWithoutProgress: this.turnsWithoutProgress,
			},
		};
	}

	/** Hysteresis: the evidence that caused a step-up is spent. */
	onStepUpApplied(): void {
		this.failedCommandsInARow = 0;
		this.failingTestRunsInARow = 0;
		this.turnsWithoutProgress = 0;
		this.editCounts.clear();
		this.immediate.clear();
		this.cleanTurns = 0;
	}

	/** A step-down consumes its clean turns, so the next one must be earned. */
	onStepDownApplied(): void {
		this.cleanTurns = 0;
	}
}
