import assert from "node:assert/strict";
import test from "node:test";
import {
  isNewerVersion,
  nextUpdateCheckAt,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_RETRY_INTERVAL_MS,
} from "./update-check.ts";

test("release version comparison recognizes newer patch, minor, and major versions", () => {
  assert.equal(isNewerVersion("v0.2.6", "0.2.5"), true);
  assert.equal(isNewerVersion("0.3.0", "0.2.99"), true);
  assert.equal(isNewerVersion("1.0.0", "0.99.99"), true);
});

test("release version comparison rejects equal and older versions", () => {
  assert.equal(isNewerVersion("v0.2.5", "0.2.5"), false);
  assert.equal(isNewerVersion("0.2.4", "0.2.5"), false);
});

test("successful update checks wait a day and failed checks retry within an hour", () => {
  const checkedAt = 1_800_000_000_000;

  assert.equal(
    nextUpdateCheckAt(checkedAt, true),
    checkedAt + UPDATE_CHECK_INTERVAL_MS,
  );
  assert.equal(
    nextUpdateCheckAt(checkedAt, false),
    checkedAt + UPDATE_RETRY_INTERVAL_MS,
  );
  assert.ok(UPDATE_RETRY_INTERVAL_MS < UPDATE_CHECK_INTERVAL_MS);
});
