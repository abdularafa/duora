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
      return new Response(JSON.stringify({ error: "Invalid JWT session" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();
    const action = String(body.action ?? "purchase");

    if (action === "restore") {
      const { data: subs, error: subErr } = await adminClient
        .from("subscriptions")
        .select("*")
        .eq("user_id", userData.user.id)
        .eq("status", "active")
        .order("created_at", { ascending: false });

      if (subErr) throw subErr;
      return new Response(JSON.stringify({ ok: true, restored: subs ?? [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const planCode = String(body.plan_code ?? "");
    const paymentToken = String(body.payment_token ?? "");
    const provider = String(body.provider ?? "web_checkout");

    if (!planCode || paymentToken.length < 8) {
      return new Response(JSON.stringify({ error: "Missing plan_code or valid payment_token" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Authoritative price lookup from DB (never trust client-supplied price)
    const { data: plan, error: planErr } = await adminClient
      .from("subscription_plans")
      .select("*")
      .eq("code", planCode)
      .eq("is_active", true)
      .single();

    if (planErr || !plan) {
      return new Response(JSON.stringify({ error: "Plan not found or inactive" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (plan.code === "spotlight") {
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      await adminClient
        .from("profiles")
        .update({ spotlight_expires_at: expiresAt })
        .eq("id", userData.user.id);

      await adminClient.from("subscriptions").insert({
        user_id: userData.user.id,
        plan: plan.code,
        status: "active",
        provider,
        provider_transaction_id: paymentToken,
        amount_cents: plan.price_cents,
        currency: plan.currency,
        expires_at: expiresAt,
      });

      await adminClient.from("notifications").insert({
        user_id: userData.user.id,
        type: "subscription_update",
        payload: { plan: plan.code, name: plan.name, expires_at: expiresAt },
      });

      await adminClient.from("audit_logs").insert({
        actor_id: userData.user.id,
        action: "purchase_spotlight",
        target_table: "subscriptions",
        target_id: userData.user.id,
        metadata: { plan: plan.code, amount_cents: plan.price_cents, provider },
      });

      return new Response(
        JSON.stringify({ ok: true, plan: plan.code, spotlight_expires_at: expiresAt, amount_cents: plan.price_cents }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const days = plan.billing_interval === "weekly" ? 7 : plan.billing_interval === "quarterly" ? 90 : 30;
    const expiresAt = plan.billing_interval === "free" ? null : new Date(Date.now() + days * 86400000).toISOString();

    // Mark previous non-free recurring plans cancelled before activating new one
    await adminClient
      .from("subscriptions")
      .update({ status: "cancelled" })
      .eq("user_id", userData.user.id)
      .eq("status", "active")
      .neq("plan", "spotlight");

    const { data: createdSub, error: createErr } = await adminClient
      .from("subscriptions")
      .insert({
        user_id: userData.user.id,
        plan: plan.code,
        status: "active",
        provider,
        provider_transaction_id: paymentToken,
        amount_cents: plan.price_cents,
        currency: plan.currency,
        expires_at: expiresAt,
      })
      .select()
      .single();

    if (createErr) throw createErr;

    await adminClient.from("notifications").insert({
      user_id: userData.user.id,
      type: "subscription_update",
      payload: { plan: plan.code, name: plan.name, expires_at: expiresAt },
    });

    await adminClient.from("audit_logs").insert({
      actor_id: userData.user.id,
      action: "verify_purchase",
      target_table: "subscriptions",
      target_id: createdSub.id,
      metadata: { plan: plan.code, amount_cents: plan.price_cents, provider },
    });

    return new Response(JSON.stringify({ ok: true, subscription: createdSub }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
