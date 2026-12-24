import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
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
    { name: "PBKDF2", hash: "SHA-256", salt: saltBuffer, iterations: 310_000 },
    key,
    256,
  );
  return `pbkdf2-sha256$310000$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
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
  const pin = body?.pin;
  if (pin !== null && (typeof pin !== "string" || !/^\d{8}$/.test(pin))) {
    return json({ error: "PIN must contain exactly 8 digits" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const pinHash = pin === null ? null : await hashPin(pin);
  const { error } = await admin.from("profiles").update({ pin_hash: pinHash }).eq("id", userId);
  if (error) {
    console.error("set-pin profile update failed", error);
    return json({ error: "Unable to update PIN" }, 503);
  }

  await admin.rpc("reset_pin_verification_attempts", { p_user_id: userId });
  return json({ ok: true, hasPin: pinHash !== null });
});
