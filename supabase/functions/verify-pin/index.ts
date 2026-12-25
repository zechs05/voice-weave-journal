import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashPin, verifyStoredPin } from "../_shared/pin.ts";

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
