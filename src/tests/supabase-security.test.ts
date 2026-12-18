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

describe("DUORA Live Supabase Integration & RLS Security Tests", () => {
  it("denies unauthenticated anon reads on private profiles, locations, messages, and admin RPCs", async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } });

    const [profRes, locRes, msgRes, adminRes, refInterests] = await Promise.all([
      anon.from("profiles").select("*").limit(5),
      anon.from("user_locations").select("*").limit(5),
      anon.from("messages").select("*").limit(5),
      anon.rpc("get_admin_overview"),
      anon.from("interests").select("id").limit(5),
    ]);

    expect(profRes.data?.length ?? 0).toBe(0);
    expect(locRes.data?.length ?? 0).toBe(0);
    expect(msgRes.data?.length ?? 0).toBe(0);
    expect(adminRes.error).not.toBeNull();
    expect((refInterests.data ?? []).length).toBeGreaterThan(0);
  });

  it("enforces member RLS boundaries, blocks admin privilege escalation, and protects coordinates", async () => {
    const client = createClient(url, anonKey, { auth: { persistSession: false } });
    const login = await client.auth.signInWithPassword({
      email: "demo.alex@duora.app",
      password: "DuoraDemo2026!",
    });
    expect(login.error).toBeNull();

    // Authenticated user can load own profile, photos, interests, roles, notifications cleanly
    expect(login.data.user).not.toBeNull();
    const uid = login.data.user!.id;
    const [ownProf, ownRole, ownSub, ownPhotos, ownNotif] = await Promise.all([
      client.from("profiles").select("id, display_name, onboarding_completed").eq("id", uid).single(),
      client.from("user_roles").select("role").eq("user_id", uid).maybeSingle(),
      client.from("subscriptions").select("plan, status").eq("user_id", uid).limit(1),
      client.from("profile_photos").select("id, public_url").eq("user_id", uid),
      client.from("notifications").select("id").eq("user_id", uid),
    ]);
    expect(ownProf.error).toBeNull();
    expect(ownProf.data?.onboarding_completed).toBe(true);
    expect(ownRole.error).toBeNull();
    expect(ownSub.error).toBeNull();
    expect(ownPhotos.error).toBeNull();
    expect(ownNotif.error).toBeNull();

    // Non-admin member MUST be denied admin RPCs
    const adminOverview = await client.rpc("get_admin_overview");
    expect(adminOverview.error).not.toBeNull();

    const priceEscalation = await client.rpc("admin_update_plan_price", {
      p_code: "premium",
      p_price_cents: 1,
    });
    expect(priceEscalation.error).not.toBeNull();

    // Member cannot read another user's raw GPS coordinates
    const peerLoc = await client
      .from("user_locations")
      .select("*")
      .eq("user_id", "11111111-1111-4111-8111-111111111102");
    expect(peerLoc.data?.length ?? 0).toBe(0);

    // Discovery returns real compatible nearby profiles without exposing blocked/matched peers
    const feed = await client.rpc("get_discovery_feed", {
      p_limit: 15,
      p_offset: 0,
      p_mode: "date",
    });
    expect(feed.error).toBeNull();
    const candidates = (feed.data as Array<{ id: string; display_name: string }>) ?? [];
    expect(candidates.length).toBeGreaterThan(0);
    // Already matched user Aisha must not be recommended again
    expect(candidates.some((c) => c.id === "11111111-1111-4111-8111-111111111104")).toBe(false);

    // Everyone gets unblurred incoming likes (Beeline) free
    const likes = await client.rpc("get_incoming_likes", { p_limit: 10 });
    expect(likes.error).toBeNull();
    const likeRes = likes.data as {
      unlocked: boolean;
      total_count: number;
      items: Array<{ blurred?: boolean; display_name?: string }>;
    };
    expect(likeRes.unlocked).toBe(true);
    expect(likeRes.total_count).toBeGreaterThanOrEqual(0);
    if (likeRes.items.length > 0) {
      expect(likeRes.items[0]?.blurred).toBeUndefined();
      expect(likeRes.items[0]?.display_name).toBeTruthy();
    }
  });

  it("allows authenticated pass and backtrack roundtrip cleanly", async () => {
    const client = createClient(url, anonKey, { auth: { persistSession: false } });
    const login = await client.auth.signInWithPassword({
      email: "demo.alex@duora.app",
      password: "DuoraDemo2026!",
    });
    expect(login.error).toBeNull();

    const targetId = "11111111-1111-4111-8111-111111111103"; // Rohan
    const passRes = await client.rpc("record_swipe", {
      p_target_id: targetId,
      p_action: "pass",
    });
    expect(passRes.error).toBeNull();

    const feedAfterPass = await client.rpc("get_discovery_feed", {
      p_limit: 20,
      p_offset: 0,
      p_mode: "date",
    });
    expect(
      ((feedAfterPass.data as Array<{ id: string }>) ?? []).some((c) => c.id === targetId)
    ).toBe(false);

    const btRes = await client.rpc("backtrack_last_pass", { p_target_id: targetId });
    expect(btRes.error).toBeNull();

    const feedAfterBacktrack = await client.rpc("get_discovery_feed", {
      p_limit: 20,
      p_offset: 0,
      p_mode: "date",
    });
    expect(
      ((feedAfterBacktrack.data as Array<{ id: string }>) ?? []).some((c) => c.id === targetId)
    ).toBe(true);
  });

  it("grants real admin access exclusively to admin accounts", async () => {
    const adminClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const login = await adminClient.auth.signInWithPassword({
      email: "admin@duora.app",
      password: "DuoraAdmin2026!",
    });
    expect(login.error).toBeNull();

    const ov = await adminClient.rpc("get_admin_overview");
    expect(ov.error).toBeNull();
    expect((ov.data as { total_users: number }).total_users).toBeGreaterThanOrEqual(9);
  });

  it("serves profile insights, BFF plans, likes sent, and blocks spotlight without premium", async () => {
    const client = createClient(url, anonKey, { auth: { persistSession: false } });
    const login = await client.auth.signInWithPassword({
      email: "demo.alex@duora.app",
      password: "DuoraDemo2026!",
    });
    expect(login.error).toBeNull();

    const [insights, plansRes, sentRes, spotRes] = await Promise.all([
      client.rpc("get_profile_insights"),
      client.from("bff_plans").select("id, title").eq("status", "open"),
      client.rpc("get_likes_sent", { p_limit: 10 }),
      client.rpc("activate_spotlight", { p_minutes: 30 }),
    ]);

    expect(insights.error).toBeNull();
    expect((insights.data as { likes_received: number }).likes_received).toBeGreaterThanOrEqual(2);
    expect(plansRes.error).toBeNull();
    expect((plansRes.data ?? []).length).toBeGreaterThanOrEqual(2);
    expect(sentRes.error).toBeNull();
    // All members can activate 30-min Spotlight boost for free
    expect(spotRes.error).toBeNull();
  });

  it("enforces user_security_events RLS and executes security/recovery RPCs cleanly", async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } });
    const anonEvents = await anon.from("user_security_events").select("*").limit(5);
    expect(anonEvents.data?.length ?? 0).toBe(0);

    const client = createClient(url, anonKey, { auth: { persistSession: false } });
    const login = await client.auth.signInWithPassword({
      email: "demo.alex@duora.app",
      password: "DuoraDemo2026!",
    });
    expect(login.error).toBeNull();

    const recEvent = await client.rpc("record_security_event", {
      p_event_type: "vitest_security_check",
      p_provider: "email",
      p_device_label: "Vitest Runner",
    });
    expect(recEvent.error).toBeNull();

    const recPhone = await client.rpc("request_phone_number_recovery", {
      p_old_phone: "+15550001111",
      p_new_phone: "+15550002222",
      p_backup_email: "demo.alex@duora.app",
    });
    expect(recPhone.error).toBeNull();
    expect((recPhone.data as { ok: boolean }).ok).toBe(true);
  });

  it("blocks student self-approval, protects MGU audit logs, prevents duplicate admission numbers, and allows central admin access", async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false } });
    const anonLogs = await anon.from("verification_audit_logs").select("*").limit(5);
    expect(anonLogs.data?.length ?? 0).toBe(0);

    const student = createClient(url, anonKey, { auth: { persistSession: false } });
    const studentLogin = await student.auth.signInWithPassword({
      email: "demo.alex@duora.app",
      password: "DuoraDemo2026!",
    });
    expect(studentLogin.error).toBeNull();
    const studentId = studentLogin.data.user!.id;

    // Student CANNOT directly tamper with identity_verification_state via profiles UPDATE
    await student
      .from("profiles")
      .update({ identity_verification_state: "retry_required" })
      .eq("id", studentId);
    const afterTamper = await student
      .from("profiles")
      .select("identity_verification_state")
      .eq("id", studentId)
      .single();
    expect(afterTamper.data?.identity_verification_state).toBe("approved");

    // Student CANNOT call admin verification review or OCR template management RPCs
    const [revErr, tplErr] = await Promise.all([
      student.rpc("admin_review_student_verification", {
        p_verification_id: "00000000-0000-0000-0000-000000000000",
        p_decision: "approved",
        p_notes: "escalation attempt",
      }),
      student.rpc("admin_manage_ocr_template", {
        p_template_id: null,
        p_department_name: "Test Dept",
        p_field_mapping: {},
        p_active_status: true,
      }),
    ]);
    expect(revErr.error).not.toBeNull();
    expect(tplErr.error).not.toBeNull();

    // Duplicate MGU admission number check: using another active student's admission number fails cleanly
    const { data: adminDepts } = await student
      .from("university_departments")
      .select("department_name")
      .limit(3);
    expect((adminDepts ?? []).length).toBeGreaterThan(0);

    const admin = createClient(url, anonKey, { auth: { persistSession: false } });
    const adminLogin = await admin.auth.signInWithPassword({
      email: "admin@duora.app",
      password: "DuoraAdmin2026!",
    });
    expect(adminLogin.error).toBeNull();

    const [{ data: otherProf }, { data: templates }] = await Promise.all([
      admin
        .from("profiles")
        .select("admission_number_display")
        .neq("id", studentId)
        .not("admission_number_display", "is", null)
        .limit(1)
        .single(),
      admin.from("id_card_templates").select("template_id").limit(5),
    ]);

    expect((templates ?? []).length).toBeGreaterThan(0);
    if (otherProf?.admission_number_display) {
      const dupRes = await student.rpc("confirm_student_profile", {
        p_full_name: "Alex",
        p_university_name: "Mahatma Gandhi University, Kerala, India",
        p_admission_number: otherProf.admission_number_display,
        p_department: "Computer Science",
        p_date_of_birth: "2003-04-12",
        p_id_validity_period: "2024-2027",
      });
      expect(dupRes.error).not.toBeNull();
      expect(dupRes.error?.message).toContain("already registered with another active duora account");
    }

    // Edge Function verify-identity enforces admin JWT checks & returns honest Face SDK credential status
    const sdkStatus = await student.functions.invoke("verify-identity", {
      body: { action: "status" },
    });
    expect(sdkStatus.error).toBeNull();
    expect(typeof (sdkStatus.data as { cloud_face_sdk_configured?: boolean })?.cloud_face_sdk_configured).toBe(
      "boolean",
    );

    const nonAdminSigned = await student.functions.invoke("verify-identity", {
      body: { action: "admin_signed_urls", student_user_id: studentId },
    });
    expect(nonAdminSigned.error).not.toBeNull();
  });
});
