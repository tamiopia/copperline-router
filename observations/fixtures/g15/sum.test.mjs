import { test } from "node:test";
import assert from "node:assert/strict";
import { add } from "./sum.mjs";

test("add(2,2) is 4", () => {
	assert.equal(add(2, 2), 4);
});
