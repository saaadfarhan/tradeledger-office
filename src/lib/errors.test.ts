import test from "node:test";
import assert from "node:assert/strict";
import { errorMessage } from "./errors.ts";

test("errorMessage preserves Error, string, and message-object details", () => {
  assert.equal(errorMessage(new Error("network refused"), "fallback"), "network refused");
  assert.equal(errorMessage("plain failure", "fallback"), "plain failure");
  assert.equal(errorMessage({ message: "object failure" }, "fallback"), "object failure");
});

test("errorMessage trims blanks and falls back for unknown values", () => {
  assert.equal(errorMessage(new Error("   "), "fallback"), "fallback");
  assert.equal(errorMessage("   ", "fallback"), "fallback");
  assert.equal(errorMessage({ message: "" }, "fallback"), "fallback");
  assert.equal(errorMessage(undefined, "fallback"), "fallback");
});
