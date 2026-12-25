import assert from "node:assert/strict";
import test from "node:test";
import { isCurrentSessionRequest } from "../../src/lib/sessionRequestGuard.ts";

test("accepts the latest response for the active account", () => {
  assert.equal(isCurrentSessionRequest(4, 4, "user-a", "user-a"), true);
});

test("rejects an older response for the same account", () => {
  assert.equal(isCurrentSessionRequest(3, 4, "user-a", "user-a"), false);
});

test("rejects a previous account response after account switching", () => {
  assert.equal(isCurrentSessionRequest(3, 4, "user-a", "user-b"), false);
});

test("rejects pending account responses after sign-out", () => {
  assert.equal(isCurrentSessionRequest(3, 4, "user-a", null), false);
});

test("rejects a response from before switching away and back", () => {
  assert.equal(isCurrentSessionRequest(2, 5, "user-a", "user-a"), false);
});
