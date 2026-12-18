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
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "expire_overdue");

    if (action === "delete_my_account") {
      // Soft-mark and delete auth user cleanly after recording reason
      const reason = String(body.reason ?? "user_requested");
      await adminClient.from("audit_logs").insert({
        actor_id: userData.user.id,
        action: "account_deleted",
        target_table: "auth.users",
        target_id: userData.user.id,
        metadata: { reason },
      });
      await adminClient.from("profiles").delete().eq("id", userData.user.id);
      const { error: delErr } = await adminClient.auth.admin.deleteUser(userData.user.id);
      if (delErr) throw delErr;
      return new Response(JSON.stringify({ ok: true, deleted: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Expire overdue matches for current user (or all if admin)
    const nowIso = new Date().toISOString();
    const { data: overdue } = await adminClient
      .from("matches")
      .select("id, user1_id, user2_id")
      .in("status", ["awaiting_first_move", "awaiting_reply"])
      .lt("expires_at", nowIso);

    let expiredCount = 0;
    for (const m of overdue ?? []) {
      await adminClient.from("matches").update({ status: "expired" }).eq("id", m.id);
      await adminClient.from("conversations").update({ status: "expired" }).eq("match_id", m.id);
      await adminClient.from("notifications").insert([
        { user_id: m.user1_id, type: "match_expired", payload: { match_id: m.id } },
        { user_id: m.user2_id, type: "match_expired", payload: { match_id: m.id } },
      ]);
      expiredCount++;
    }

    return new Response(JSON.stringify({ ok: true, expired_count: expiredCount }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
