import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Allow": "GET, POST, OPTIONS" },
    });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    const bearerMatch = authHeader?.match(/^Bearer\s+(\S+)$/i);
    if (!bearerMatch) {
      return new Response(JSON.stringify({ error: "No auth" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      console.error("Admin users function is missing required Supabase configuration.");
      return new Response(JSON.stringify({ error: "Service temporarily unavailable" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify the caller is admin using their JWT
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${bearerMatch[1]}` } },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    const user = userData?.user;
    if (userError) console.warn("Admin users authentication failed:", userError.message);
    if (!user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check admin role
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: roleData, error: roleError } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();

    if (roleError) {
      console.error("Admin role lookup failed:", roleError.message);
      return new Response(JSON.stringify({ error: "Unable to verify administrator access" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!roleData) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const url = new URL(req.url);
    const action = url.searchParams.get("action");

    if (req.method === "GET" && action === "list-users") {
      const authUsers: any[] = [];
      for (let page = 1; page <= 100; page += 1) {
        const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 100 });
        if (error) {
          console.error("Admin user listing failed:", error.message);
          return new Response(JSON.stringify({ error: "Unable to list users" }), {
            status: 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        authUsers.push(...(data?.users || []));
        if (!data?.users || data.users.length < 100) break;
      }
      const { data: profiles, error: profilesError } = await adminClient
        .from("profiles").select("id,display_name");
      const { data: subscriptions, error: subscriptionsError } = await adminClient
        .from("subscriptions").select("*");
      if (profilesError || subscriptionsError) {
        console.error("Admin user metadata lookup failed:", profilesError?.message, subscriptionsError?.message);
        return new Response(JSON.stringify({ error: "Unable to load user details" }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const users = authUsers.map((u: any) => {
        const profile = profiles?.find((p: any) => p.id === u.id);
        const sub = subscriptions?.find((s: any) => s.user_id === u.id);
        return {
          id: u.id,
          email: u.email,
          display_name: profile?.display_name || null,
          created_at: u.created_at,
          last_sign_in_at: u.last_sign_in_at,
          subscription: sub || null,
        };
      });

      return new Response(JSON.stringify({ users }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (req.method === "POST" && action === "grant-access") {
      const body = await req.json().catch(() => null);
      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return new Response(JSON.stringify({ error: "A valid email is required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      let targetUser: any = null;
      for (let page = 1; page <= 100 && !targetUser; page += 1) {
        const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 100 });
        if (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          console.error("Admin user lookup failed:", errorMessage);
          return new Response(JSON.stringify({ error: "Unable to look up user" }), {
            status: 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        targetUser = data?.users?.find((u: any) => u.email?.toLowerCase() === email) || null;
        if (!data?.users || data.users.length < 100) break;
      }
      if (!targetUser) {
        return new Response(JSON.stringify({ error: "User not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Upsert subscription with manual grant
      const { data: existing, error: existingError } = await adminClient
        .from("subscriptions")
        .select("id")
        .eq("user_id", targetUser.id)
        .maybeSingle();
      if (existingError) {
        console.error("Subscription lookup failed:", existingError.message);
        return new Response(JSON.stringify({ error: "Unable to update access" }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const writeResult = existing
        ? await adminClient.from("subscriptions")
            .update({ status: "active", is_manual_grant: true, plan_type: "manual" })
            .eq("id", existing.id)
        : await adminClient.from("subscriptions").insert({
            user_id: targetUser.id,
            status: "active",
            is_manual_grant: true,
            plan_type: "manual",
          });
      if (writeResult.error) {
        console.error("Subscription grant failed:", writeResult.error.message);
        return new Response(JSON.stringify({ error: "Unable to grant access" }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (req.method === "POST" && action === "revoke-access") {
      const body = await req.json().catch(() => null);
      const userId = typeof body?.userId === "string" ? body.userId : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
        return new Response(JSON.stringify({ error: "A valid user ID is required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error: revokeError } = await adminClient
        .from("subscriptions")
        .update({ status: "inactive", is_manual_grant: false })
        .eq("user_id", userId);
      if (revokeError) {
        console.error("Subscription revocation failed:", revokeError.message);
        return new Response(JSON.stringify({ error: "Unable to revoke access" }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Admin users request failed:", error);
    return new Response(JSON.stringify({ error: "Service temporarily unavailable" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
