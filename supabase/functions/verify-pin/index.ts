import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, "Content-Type": "application/json" },
  });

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

async function verifyStoredPin(pin: string, userId: string, storedHash: string) {
  if (storedHash.length > 200) return { ok: false, legacy: false };
  const [algorithm, iterationText, saltText, hashText] = storedHash.split("$");
  if (algorithm !== "pbkdf2-sha256") {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(pin + userId),
    );
    const legacyHash = toHex(new Uint8Array(digest));
    return { ok: constantTimeEqual(new TextEncoder().encode(legacyHash), new TextEncoder().encode(storedHash)), legacy: true };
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

async function createStoredPinHash(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(pin, salt, 310_000);
  return `pbkdf2-sha256$310000$${toHex(salt)}$${toHex(hash)}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization");
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);
  if (!authorization || !match) return json({ error: "Unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Service unavailable" }, 503);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: claimsData, error: claimsError } = await userClient.auth.getClaims(match[1]);
  const userId = claimsData?.claims?.sub;
  if (claimsError || typeof userId !== "string") return json({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => null);
  const pin = typeof body?.pin === "string" ? body.pin : "";
  if (!/^\d{8}$/.test(pin)) return json({ ok: false, error: "Invalid PIN format" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("pin_hash")
    .eq("id", userId)
    .maybeSingle();

  if (profileError) {
    console.error("verify-pin profile lookup failed", profileError);
    return json({ error: "Unable to verify PIN status" }, 503);
  }
  if (!profile?.pin_hash) return json({ ok: true, hasPin: false });

  const { data: attemptData, error: attemptError } = await admin.rpc(
    "consume_pin_verification_attempt",
    { p_user_id: userId },
  );
  if (attemptError) {
    console.error("verify-pin attempt check failed", attemptError);
    return json({ error: "Unable to verify PIN" }, 503);
  }

  const attempt = Array.isArray(attemptData) ? attemptData[0] : attemptData;
  if (!attempt?.allowed) {
    const retryAfter = Math.max(1, Number(attempt?.retry_after_seconds) || 60);
    return json(
      { ok: false, error: "Too many attempts. Please wait before trying again." },
      429,
      { "Retry-After": String(retryAfter) },
    );
  }

  const storedHash = String(profile.pin_hash);
  const verification = await verifyStoredPin(pin, userId, storedHash);
  if (!verification.ok) return json({ ok: false, hasPin: true }, 401);

  if (verification.legacy) {
    const upgradedHash = await createStoredPinHash(pin);
    const { error: upgradeError } = await admin
      .from("profiles")
      .update({ pin_hash: upgradedHash })
      .eq("id", userId);
    if (upgradeError) console.error("verify-pin legacy hash upgrade failed", upgradeError);
  }

  const { error: resetError } = await admin.rpc("reset_pin_verification_attempts", {
    p_user_id: userId,
  });
  if (resetError) console.error("verify-pin attempt reset failed", resetError);

  return json({ ok: true, hasPin: true });
});
