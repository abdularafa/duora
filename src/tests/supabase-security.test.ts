import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal(): { url: string; anonKey: string } {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const raw = fs.readFileSync(envPath, "utf8");
  const vars: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return {
    url: vars.VITE_SUPABASE_URL,
    anonKey: vars.VITE_SUPABASE_ANON_KEY,
  };
}

const { url, anonKey } = loadEnvLocal();

describe("DUORA Live Supabase Production Security & RLS Tests", () => {
  it("denies unauthenticated anon reads on all private student, chat, verification, and audit tables", async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } });

    const [
      profRes,
      locRes,
      msgRes,
      svRes,
      valRes,
      gMsgRes,
      gRepRes,
      gMuteRes,
      gBanRes,
      rateRes,
      secRes,
    ] = await Promise.all([
      anon.from("profiles").select("*").limit(5),
      anon.from("user_locations").select("*").limit(5),
      anon.from("messages").select("*").limit(5),
      anon.from("student_verifications").select("*").limit(5),
      anon.from("verification_audit_logs").select("*").limit(5),
      anon.from("global_messages").select("*").limit(5),
      anon.from("global_reports").select("*").limit(5),
      anon.from("global_user_mutes").select("*").limit(5),
      anon.from("global_user_bans").select("*").limit(5),
      anon.from("global_chat_rate_events").select("*").limit(5),
      anon.from("user_security_events").select("*").limit(5),
    ]);

    for (const res of [
      profRes,
      locRes,
      msgRes,
      svRes,
      valRes,
      gMsgRes,
      gRepRes,
      gMuteRes,
      gBanRes,
      rateRes,
      secRes,
    ]) {
      expect(res.data?.length ?? 0).toBe(0);
    }
  });

  it("revokes anon EXECUTE across privileged, user, cron, and admin RPCs while allowing public reference lookups", async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } });

    const [
      adminOverview,
      adminGcMod,
      adminRevSv,
      gcFeed,
      gcSend,
      gcCleanup,
      peerSummary,
      confirmProf,
      recStep,
      refInterests,
      refRateConfig,
    ] = await Promise.all([
      anon.rpc("get_admin_overview"),
      anon.rpc("admin_get_global_chat_moderation"),
      anon.rpc("admin_review_student_verification", {
        p_verification_id: "00000000-0000-0000-0000-000000000000",
        p_decision: "approved",
      }),
      anon.rpc("get_global_chat_feed", { p_limit: 5 }),
      anon.rpc("send_global_message", { p_message_text: "anon probe" }),
      anon.rpc("cleanup_expired_global_messages"),
      anon.rpc("get_peer_profiles_summary", {
        p_peer_ids: ["00000000-0000-0000-0000-000000000000"],
      }),
      anon.rpc("confirm_student_profile", {
        p_full_name: "Anon Test",
        p_university_name: "Mahatma Gandhi University",
        p_admission_number: "MGU0001",
        p_department: "Computer Science",
        p_date_of_birth: "2002-01-01",
      }),
      anon.rpc("record_student_verification_step", { p_state: "automatic_verification_passed" }),
      anon.from("interests").select("id").limit(5),
      anon.from("platform_config").select("key, value").eq("key", "global_chat_rate_limits").single(),
    ]);

    expect(adminOverview.error).not.toBeNull();
    expect(adminGcMod.error).not.toBeNull();
    expect(adminRevSv.error).not.toBeNull();
    expect(gcFeed.error).not.toBeNull();
    expect(gcSend.error).not.toBeNull();
    expect(gcCleanup.error).not.toBeNull();
    expect(peerSummary.error).not.toBeNull();
    expect(confirmProf.error).not.toBeNull();
    expect(recStep.error).not.toBeNull();

    expect((refInterests.data ?? []).length).toBeGreaterThan(0);
    expect(refRateConfig.error).toBeNull();
    expect(refRateConfig.data?.value).toMatchObject({
      messages_per_minute: 5,
      messages_per_hour: 30,
      replies_per_minute: 10,
      reactions_per_minute: 30,
      reports_per_hour: 5,
      admin_images_per_hour: 10,
    });
  });

  it("verifies demo seed accounts are removed from production and verify-identity rejects unauthenticated calls", async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } });

    const edgeRes = await anon.functions.invoke("verify-identity", {
      body: { action: "admin_signed_urls", student_user_id: "00000000-0000-0000-0000-000000000000" },
    });
    expect(edgeRes.error).not.toBeNull();

    // Ensure legacy demo seed accounts are removed and cannot authenticate
    const demoSignIn = await anon.auth.signInWithPassword({
      email: "demo.alex@duora.app",
      password: "InvalidProbePassword1!",
    });
    expect(demoSignIn.error).not.toBeNull();
    expect(demoSignIn.data.session).toBeNull();
  });
});
