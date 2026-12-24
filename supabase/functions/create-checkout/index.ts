import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { resolveStripeCustomer } from "../_shared/stripe-customer.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const logStep = (step: string, details?: any) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[CREATE-CHECKOUT] ${step}${detailsStr}`);
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json", Allow: "POST, OPTIONS" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Service temporarily unavailable" }), {
      status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    logStep("Function started");

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY is not set");

    const authHeader = req.headers.get("Authorization");
    const bearerMatch = authHeader?.match(/^Bearer\\s+(\\S+)$/i);
    if (!bearerMatch) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { data, error: authError } = await supabaseClient.auth.getUser(bearerMatch[1]);
    const user = data?.user;
    if (authError || !user?.email) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const configuredAppUrl = Deno.env.get("APP_URL");
    let appOrigin: string;
    try {
      if (!configuredAppUrl) throw new Error("APP_URL is required");
      const parsedAppUrl = new URL(configuredAppUrl);
      if (parsedAppUrl.protocol !== "https:" && parsedAppUrl.hostname !== "localhost") {
        throw new Error("APP_URL must use HTTPS");
      }
      appOrigin = parsedAppUrl.origin;
    } catch {
      console.error("Checkout redirect origin is not configured safely.");
      return new Response(JSON.stringify({ error: "Billing is not configured" }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const requestOrigin = req.headers.get("origin");
    if (requestOrigin) {
      try {
        if (new URL(requestOrigin).origin !== appOrigin) throw new Error("Origin mismatch");
      } catch {
        return new Response(JSON.stringify({ error: "Origin not allowed" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }
    logStep("User authenticated", { userId: user.id });

    const { lookupKey } = await req.json();
    const plans = {
      soul_journal_premium_monthly: { interval: "month", unitAmount: 999 },
      soul_journal_premium_yearly: { interval: "year", unitAmount: 6999 },
    } as const;
    if (typeof lookupKey !== "string" || !Object.prototype.hasOwnProperty.call(plans, lookupKey)) {
      return new Response(JSON.stringify({ error: "Invalid subscription plan" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
    const plan = plans[lookupKey as keyof typeof plans];
    const matchingPrices = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
    const selectedPrice = matchingPrices.data[0];
    if (!selectedPrice || selectedPrice.currency !== "usd" || selectedPrice.unit_amount !== plan.unitAmount || selectedPrice.recurring?.interval !== plan.interval) {
      throw new Error("The selected subscription price is not configured correctly for this Stripe environment");
    }
    logStep("Stripe price resolved", { lookupKey, priceId: selectedPrice.id });
    const customer = await resolveStripeCustomer(stripe, adminClient, user, true);
    if (!customer) throw new Error("Unable to establish a billing customer for this account");
    logStep("Customer linked", { customerId: customer.id });

    const session = await stripe.checkout.sessions.create({
      customer: customer.id,
      line_items: [{ price: selectedPrice.id, quantity: 1 }],
      mode: "subscription",
      success_url: `${appOrigin}/settings?checkout=success`,
      cancel_url: `${appOrigin}/pricing?checkout=cancelled`,
    });

    logStep("Checkout session created", { sessionId: session.id });

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR", { message: errorMessage });
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
