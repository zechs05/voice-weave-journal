import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { hashPin } from "../_shared/pin.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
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
      console.error("manage-pin is missing Supabase environment configuration");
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
    if (body?.action === "set") {
      if (typeof body.pin !== "string" || !/^\d{8}$/.test(body.pin)) {
        return json({ error: "PIN must contain exactly 8 digits" }, 400);
      }
      const pinHash = await hashPin(body.pin);
      const admin = createClient(supabaseUrl, serviceKey);
      const { error } = await admin.from("profiles").update({ pin_hash: pinHash }).eq("id", userId);
      if (error) {
        console.error("manage-pin failed to save PIN", error);
        return json({ error: "Unable to save PIN" }, 503);
      }
      await admin.rpc("reset_pin_verification_attempts", { p_user_id: userId });
      return json({ ok: true });
    }

    if (body?.action === "disable") {
      const admin = createClient(supabaseUrl, serviceKey);
      const { error } = await admin.from("profiles").update({ pin_hash: null }).eq("id", userId);
      if (error) {
        console.error("manage-pin failed to disable PIN", error);
        return json({ error: "Unable to disable PIN" }, 503);
      }
      await admin.rpc("reset_pin_verification_attempts", { p_user_id: userId });
      return json({ ok: true });
    }

    return json({ error: "Invalid action" }, 400);
  } catch (error) {
    console.error("manage-pin error", error);
    return json({ error: "Server error" }, 500);
  }
});
