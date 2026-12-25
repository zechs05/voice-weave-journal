import { hashPin, verifyStoredPin } from "./pin.ts";

const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");

Deno.test("PBKDF2 PIN hashes use a random salt and verify correctly", async () => {
  const pin = "12345678";
  const firstHash = await hashPin(pin);
  const secondHash = await hashPin(pin);

  assert(firstHash.startsWith("pbkdf2-sha256$310000$"), "hash must include the PBKDF2 version and work factor");
  assert(firstHash !== secondHash, "each PIN hash must use a fresh random salt");

  const valid = await verifyStoredPin(pin, "test-user", firstHash);
  assert(valid.ok && !valid.legacy, "the correct PIN must verify as a current hash");

  const invalid = await verifyStoredPin("87654321", "test-user", firstHash);
  assert(!invalid.ok && !invalid.legacy, "an incorrect PIN must fail verification");
});

Deno.test("legacy SHA-256 PIN hashes verify and are marked for upgrade", async () => {
  const pin = "12345678";
  const userId = "legacy-test-user";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(pin + userId),
  );
  const legacyHash = toHex(new Uint8Array(digest));

  const valid = await verifyStoredPin(pin, userId, legacyHash);
  assert(valid.ok && valid.legacy, "a valid legacy hash must verify and request rehashing");

  const invalid = await verifyStoredPin("87654321", userId, legacyHash);
  assert(!invalid.ok && invalid.legacy, "an incorrect PIN must not pass legacy verification");
});

Deno.test("malformed and unsupported PBKDF2 encodings fail closed", async () => {
  const malformed = await verifyStoredPin("12345678", "test-user", "pbkdf2-sha256$bad$salt$hash");
  assert(!malformed.ok && !malformed.legacy, "malformed PBKDF2 encodings must fail");

  const tooFewIterations = await verifyStoredPin(
    "12345678",
    "test-user",
    "pbkdf2-sha256$1000$00112233445566778899aabbccddeeff$00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  );
  assert(!tooFewIterations.ok && !tooFewIterations.legacy, "unsupported work factors must fail closed");
});
