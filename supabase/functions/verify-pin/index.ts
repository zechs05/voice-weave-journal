import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createStoredPinHash, verifyStoredPin } from "../_shared/pin.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: Record<string, unknown>, status = 200, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...extraHeaders, "Content-Type": "application/json" },
  });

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
