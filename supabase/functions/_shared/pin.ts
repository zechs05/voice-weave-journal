export const PBKDF2_ITERATIONS = 310_000;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");

const fromHex = (value: string) => {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) throw new Error("Invalid encoded PIN hash");
  return new Uint8Array(value.match(/.{2}/g)!.map((byte) => parseInt(byte, 16)));
};

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return mismatch === 0;
}

async function derivePin(pin: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  return new Uint8Array(derived);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePin(pin, salt, PBKDF2_ITERATIONS);
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derived)}`;
}

export async function verifyStoredPin(
  pin: string,
  userId: string,
  storedHash: string,
): Promise<{ ok: boolean; legacy: boolean }> {
  if (storedHash.startsWith("pbkdf2-sha256$")) {
    try {
      const parts = storedHash.split("$");
      if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return { ok: false, legacy: false };

      const iterations = Number(parts[1]);
      if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) {
        return { ok: false, legacy: false };
      }

      const salt = fromHex(parts[2]);
      const expected = fromHex(parts[3]);
      if (salt.length !== 16 || expected.length !== 32) return { ok: false, legacy: false };

      const candidate = await derivePin(pin, salt, iterations);
      return { ok: constantTimeEqual(candidate, expected), legacy: false };
    } catch {
      return { ok: false, legacy: false };
    }
  }

  // Legacy SHA-256 hashes are upgraded after a successful verification.
  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(pin + userId),
    );
    const candidate = new Uint8Array(digest);
    const expected = fromHex(storedHash);
    return { ok: constantTimeEqual(candidate, expected), legacy: true };
  } catch {
    return { ok: false, legacy: false };
  }
}
