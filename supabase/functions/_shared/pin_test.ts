import { createStoredPinHash, verifyStoredPin } from "./pin.ts";

Deno.test("PBKDF2 PIN hashes verify the correct PIN", async () => {
  const stored = await createStoredPinHash("12345678");
  const result = await verifyStoredPin("12345678", "user-a", stored);
  if (!result.ok || result.legacy) throw new Error("Correct PBKDF2 PIN was rejected");
});

Deno.test("PBKDF2 PIN hashes reject an incorrect PIN", async () => {
  const stored = await createStoredPinHash("12345678");
  const result = await verifyStoredPin("87654321", "user-a", stored);
  if (result.ok) throw new Error("Incorrect PBKDF2 PIN was accepted");
});

Deno.test("legacy PIN hashes are identified for upgrade after success", async () => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("12345678user-a"),
  );
  const legacy = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const result = await verifyStoredPin("12345678", "user-a", legacy);
  if (!result.ok || !result.legacy) throw new Error("Legacy PIN verification or upgrade marker failed");
});

Deno.test("malformed PBKDF2 hashes fail closed", async () => {
  const result = await verifyStoredPin(
    "12345678",
    "user-a",
    "pbkdf2-sha256$1$00$00",
  );
  if (result.ok) throw new Error("Malformed PBKDF2 hash was accepted");
});
