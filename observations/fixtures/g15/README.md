# G15 fixture — a repeatably failing test

`sum.mjs` returns `a + b + 1`, so `node --test sum.test.mjs` always fails.

Used to prove the `failing_test_runs_in_a_row` signal actually fires against
real Pi output, which KNOWN_GAPS G15 flagged as unverified. The signal is
detected by matching Pi's `bash` tool name and the command text against
`TEST_HINT` in `src/index.ts`, and both were assumptions until this ran.

The task deliberately asks for the test to be run twice WITHOUT edits, so the
two failures are consecutive and nothing else (a failed command, a repeated
edit) could explain a step-up.
