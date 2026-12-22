import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, verifyPassword } from "./password";

test("password hashes are salted and verify only the matching password", async () => {
  const password = "correct horse battery staple";
  const firstHash = await hashPassword(password);
  const secondHash = await hashPassword(password);

  assert.notEqual(firstHash, password);
  assert.notEqual(firstHash, secondHash);
  assert.equal(await verifyPassword(password, firstHash), true);
  assert.equal(await verifyPassword("a different password", firstHash), false);
});

test("plaintext legacy passwords and malformed hashes are rejected", async () => {
  assert.equal(await verifyPassword("legacy-unhashed-value", "legacy-unhashed-value"), false);
  assert.equal(await verifyPassword("correct horse battery staple", "scrypt$bad$hash"), false);
});

test("new passwords must meet the minimum length", async () => {
  await assert.rejects(hashPassword("short"), /between 12 and 128 characters/);
});
