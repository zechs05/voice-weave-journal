function fromHex(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  return new Uint8Array(value.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    mismatch |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return mismatch === 0;
}

async function derivePinHash(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function createStoredPinHash(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(pin, salt, 310_000);
  return "pbkdf2-sha256$310000$" + toHex(salt) + "$" + toHex(hash);
}

export async function verifyStoredPin(pin: string, userId: string, storedHash: string) {
  if (storedHash.length > 200) return { ok: false, legacy: false };
  const [algorithm, iterationText, saltText, hashText] = storedHash.split("$");
  if (algorithm !== "pbkdf2-sha256") {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(pin + userId),
    );
    const legacyHash = toHex(new Uint8Array(digest));
    return {
      ok: constantTimeEqual(
        new TextEncoder().encode(legacyHash),
        new TextEncoder().encode(storedHash),
      ),
      legacy: true,
    };
  }

  const iterations = Number(iterationText);
  const salt = fromHex(saltText ?? "");
  const expected = fromHex(hashText ?? "");
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000
    || !salt || salt.length !== 16 || !expected || expected.length !== 32) {
    return { ok: false, legacy: false };
  }

  const candidate = await derivePinHash(pin, salt, iterations);
  return { ok: constantTimeEqual(candidate, expected), legacy: false };
}
