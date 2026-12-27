import test from "node:test";
import assert from "node:assert/strict";
import { validateTaotikUsername } from "./user-profile";

test("rejects empty or single-character usernames", () => {
  assert.equal(validateTaotikUsername("").valid, false);
  assert.equal(validateTaotikUsername("   ").valid, false);
  assert.equal(validateTaotikUsername("a").valid, false);
});

test("accepts valid usernames and collapses repeated whitespace", () => {
  const res = validateTaotikUsername("  maki   sensei_1.0  ");
  assert.equal(res.valid, true);
  assert.equal(res.normalized, "maki sensei_1.0");
  assert.equal(res.error, null);
});

test("rejects usernames longer than 24 characters or containing invalid symbols", () => {
  assert.equal(validateTaotikUsername("x".repeat(25)).valid, false);
  assert.equal(validateTaotikUsername("bad@name!").valid, false);
});
