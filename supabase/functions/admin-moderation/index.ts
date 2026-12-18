import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: roleRow } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    const jwtRole = (userData.user.app_metadata as Record<string, unknown> | undefined)?.role;
    const isAdmin =
      roleRow?.role === "admin" ||
      roleRow?.role === "moderator" ||
      jwtRole === "admin" ||
      jwtRole === "moderator";

    if (!isAdmin) {
      return new Response(JSON.stringify({ error: "Forbidden: admin role required" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const action = String(body.action ?? "");

    if (action === "update_config") {
      const key = String(body.key ?? "");
      if (!["conversation_rules", "ranking_weights"].includes(key)) {
        return new Response(JSON.stringify({ error: "Unsupported config key" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error } = await adminClient
        .from("platform_config")
        .update({ value: body.value, updated_at: new Date().toISOString() })
        .eq("key", key);
      if (error) throw error;

      await adminClient.from("audit_logs").insert({
        actor_id: userData.user.id,
        action: "update_platform_config",
        target_table: "platform_config",
        target_id: key,
        metadata: { value: body.value },
      });
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "update_plan_price") {
      const code = String(body.code ?? "");
      const priceCents = Number(body.price_cents ?? 0);
      if (!code || !Number.isInteger(priceCents) || priceCents < 0) {
        return new Response(JSON.stringify({ error: "Invalid plan price" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error } = await adminClient
        .from("subscription_plans")
        .update({ price_cents: priceCents, updated_at: new Date().toISOString() })
        .eq("code", code);
      if (error) throw error;

      await adminClient.from("audit_logs").insert({
        actor_id: userData.user.id,
        action: "update_plan_price",
        target_table: "subscription_plans",
        target_id: code,
        metadata: { price_cents: priceCents },
      });
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "moderate_photo") {
      const photoId = String(body.photo_id ?? "");
      const status = String(body.moderation_status ?? "");
      if (!photoId || !["approved", "rejected", "pending"].includes(status)) {
        return new Response(JSON.stringify({ error: "Invalid photo moderation request" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error } = await adminClient
        .from("profile_photos")
        .update({ moderation_status: status })
        .eq("id", photoId);
      if (error) throw error;

      await adminClient.from("audit_logs").insert({
        actor_id: userData.user.id,
        action: "moderate_photo",
        target_table: "profile_photos",
        target_id: photoId,
        metadata: { moderation_status: status },
      });
      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
