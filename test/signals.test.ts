import { test } from "node:test";
import assert from "node:assert/strict";
import { Signals, type SignalThresholds } from "../src/signals.ts";

const T: SignalThresholds = { failed_commands_in_a_row: 2, failing_test_runs_in_a_row: 2, same_file_edits: 3, turns_without_progress: 4 };

test("one failed command is not enough; two in a row fires", () => {
	const s = new Signals(T);
	s.recordCommand(false);
	assert.deepEqual(s.summary().hysteresisMet, [], "hysteresis means one failure is not a signal");
	s.recordCommand(false);
	assert.deepEqual(s.summary().hysteresisMet, ["failed_commands_in_a_row"]);
});

test("a success breaks the run of failures", () => {
	const s = new Signals(T);
	s.recordCommand(false);
	s.recordCommand(true);
	s.recordCommand(false);
	assert.deepEqual(s.summary().hysteresisMet, [], "not consecutive, so no signal");
});

test("two failing test runs in a row fires", () => {
	const s = new Signals(T);
	s.recordTestRun(false);
	s.recordTestRun(false);
	assert.deepEqual(s.summary().hysteresisMet, ["failing_test_runs_in_a_row"]);
});

test("same file edited 3 times fires; spread across files does not", () => {
	const s = new Signals(T);
	s.recordEdit("a.ts");
	s.recordEdit("a.ts");
	assert.deepEqual(s.summary().hysteresisMet, []);
	s.recordEdit("a.ts");
	assert.deepEqual(s.summary().hysteresisMet, ["same_file_edits"]);

	const s2 = new Signals(T);
	s2.recordEdit("a.ts");
	s2.recordEdit("b.ts");
	s2.recordEdit("c.ts");
	assert.deepEqual(s2.summary().hysteresisMet, []);
});

test("edit paths are normalised so Windows separators count as the same file", () => {
	const s = new Signals(T);
	s.recordEdit("src/a.ts");
	s.recordEdit("src\\a.ts");
	s.recordEdit("src/a.ts");
	assert.deepEqual(s.summary().hysteresisMet, ["same_file_edits"]);
});

test("four turns without progress fires", () => {
	const s = new Signals(T);
	for (let i = 0; i < 3; i++) s.endTurn(false);
	assert.deepEqual(s.summary().hysteresisMet, []);
	s.endTurn(false);
	assert.deepEqual(s.summary().hysteresisMet, ["turns_without_progress"]);
});

test("immediate signals fire on first occurrence", () => {
	const s = new Signals(T);
	s.recordInvalidToolCall();
	assert.deepEqual(s.summary().immediate, ["invalid_tool_call"]);
	s.recordBrokenOutputFormat();
	assert.deepEqual(s.summary().immediate.sort(), ["broken_output_format", "invalid_tool_call"]);
});

test("clean turns count only when nothing failed and progress was made", () => {
	const s = new Signals(T);
	s.endTurn(true);
	s.endTurn(true);
	assert.equal(s.summary().cleanTurns, 2);

	s.recordCommand(false);
	s.endTurn(true);
	assert.equal(s.summary().cleanTurns, 0, "a failure inside the turn resets the streak");

	s.endTurn(true);
	s.endTurn(false);
	assert.equal(s.summary().cleanTurns, 0, "no progress is not a clean turn");
});

test("a failing test inside a turn makes it unclean", () => {
	const s = new Signals(T);
	s.endTurn(true);
	s.recordTestRun(false);
	s.endTurn(true);
	assert.equal(s.summary().cleanTurns, 0);
});

// This is the anti-ratchet guarantee.
test("step-up consumes the evidence, so the same failures cannot step up twice", () => {
	const s = new Signals(T);
	s.recordCommand(false);
	s.recordCommand(false);
	s.recordInvalidToolCall();
	assert.ok(s.summary().hysteresisMet.length > 0);
	s.onStepUpApplied();
	const after = s.summary();
	assert.deepEqual(after.hysteresisMet, []);
	assert.deepEqual(after.immediate, []);
	assert.equal(after.counters.failedCommandsInARow, 0);
	assert.equal(after.counters.maxEditsToOneFile, 0);
});

test("step-down consumes its clean turns", () => {
	const s = new Signals(T);
	s.endTurn(true);
	s.endTurn(true);
	s.endTurn(true);
	assert.equal(s.summary().cleanTurns, 3);
	s.onStepDownApplied();
	assert.equal(s.summary().cleanTurns, 0);
});

test("counters are reported for the trace", () => {
	const s = new Signals(T);
	s.recordCommand(false);
	s.recordEdit("x.ts");
	s.recordEdit("x.ts");
	s.endTurn(false);
	const c = s.summary().counters;
	assert.equal(c.failedCommandsInARow, 1);
	assert.equal(c.maxEditsToOneFile, 2);
	assert.equal(c.turnsWithoutProgress, 1);
});

test("a zero threshold disables that signal rather than firing constantly", () => {
	const s = new Signals({ ...T, failed_commands_in_a_row: 0 });
	s.recordCommand(false);
	s.recordCommand(false);
	assert.deepEqual(s.summary().hysteresisMet, []);
});
