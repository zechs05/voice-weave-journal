import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, "Content-Type": "application/json" },
  });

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

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return toHex(new Uint8Array(digest));
}

async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 310_000, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2-sha256$310000$${toHex(salt)}$${toHex(new Uint8Array(derived))}`;
}

async function verifyStoredPin(pin: string, userId: string, storedHash: string) {
  if (storedHash.startsWith("pbkdf2-sha256$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return { ok: false, legacy: false };
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) {
      return { ok: false, legacy: false };
    }
    const salt = fromHex(parts[2]);
    const expected = fromHex(parts[3]);
    if (salt.length !== 16 || expected.length !== 32) return { ok: false, legacy: false };
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
    const derived = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      key,
      256,
    );
    return { ok: constantTimeEqual(new Uint8Array(derived), expected), legacy: false };
  }

  // Legacy SHA-256 hashes are upgraded to PBKDF2 immediately after a successful unlock.
  const candidate = fromHex(await sha256Hex(pin + userId));
  let expected: Uint8Array;
  try {
    expected = fromHex(storedHash);
  } catch {
    return { ok: false, legacy: false };
  }
  return { ok: constantTimeEqual(candidate, expected), legacy: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceKey) {
      console.error("verify-pin is missing Supabase environment configuration");
      return json({ error: "PIN service unavailable" }, 503);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const token = authorization.slice("Bearer ".length);
    const { data: claimsData, error: claimsError } = await userClient.auth.getClaims(token);
    const userId = claimsData?.claims?.sub;
    if (claimsError || typeof userId !== "string") return json({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => null);
    const pin = typeof body?.pin === "string" ? body.pin : "";
    if (!/^\d{8}$/.test(pin)) return json({ ok: false, error: "Invalid PIN format" }, 400);

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: gateData, error: gateError } = await admin.rpc("check_pin_verification_allowed", {
      p_user_id: userId,
    });
    if (gateError) {
      console.error("verify-pin rate-limit lookup failed", gateError);
      return json({ error: "PIN verification temporarily unavailable" }, 503);
    }
    const gate = Array.isArray(gateData) ? gateData[0] : gateData;
    if (!gate?.allowed) {
      const retryAfter = Math.max(1, Number(gate?.retry_after_seconds) || 1);
      return json({ ok: false, error: "Please wait before trying again" }, 429, {
        "Retry-After": String(retryAfter),
      });
    }

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .select("pin_hash")
      .eq("id", userId)
      .single();

    if (profileError) {
      console.error("verify-pin profile lookup failed", profileError);
      return json({ error: "Unable to verify PIN status" }, 503);
    }

    if (!profile?.pin_hash) return json({ ok: true, hasPin: false });

    const result = await verifyStoredPin(pin, userId, profile.pin_hash as string);
    if (!result.ok) {
      const { error } = await admin.rpc("record_pin_verification_failure", { p_user_id: userId });
      if (error) console.error("verify-pin failed to record attempt", error);
      return json({ ok: false, hasPin: true }, 401);
    }

    if (result.legacy) {
      const upgradedHash = await hashPin(pin);
      const { error } = await admin.from("profiles").update({ pin_hash: upgradedHash }).eq("id", userId);
      if (error) {
        console.error("verify-pin legacy hash upgrade failed", error);
        return json({ error: "PIN verification temporarily unavailable" }, 503);
      }
    }

    const { error: resetError } = await admin.rpc("reset_pin_verification_attempts", { p_user_id: userId });
    if (resetError) console.error("verify-pin failed to reset attempt counter", resetError);

    return json({ ok: true, hasPin: true });
  } catch (error) {
    console.error("verify-pin error", error);
    return json({ error: "Server error" }, 500);
  }
});
