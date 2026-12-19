import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Ban,
  Check,
  DollarSign,
  Flag,
  Image,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import { DEFAULT_RANKING_WEIGHTS, formatPrice } from "../lib/domain";
import { MguAdminVerificationPanel } from "../components/MguAdminVerificationPanel";
import { GlobalChatAdminPanel } from "../components/GlobalChatAdminPanel";
import {
  EmptyState,
  LoadingState,
  PrimaryActionButton,
  ScreenHeader,
  SecondaryButton,
} from "../components/DuoraUI";

interface AdminMetrics {
  total_users: number;
  active_users: number;
  suspended_users: number;
  pending_reports: number;
  pending_verifications: number;
  pending_appeals: number;
  active_matches: number;
  total_messages: number;
  paid_subscriptions: number;
}

interface AdminReportRow {
  id: string;
  reporter_id: string;
  reported_id: string;
  reason: string;
  details: string;
  status: string;
  created_at: string;
}

interface AdminVerificationRow {
  id: string;
  user_id: string;
  verification_type: string;
  pose_prompt: string;
  storage_path: string;
  status: string;
  created_at: string;
}

interface AdminAppealRow {
  id: string;
  user_id: string;
  reason: string;
  status: string;
  created_at: string;
}

interface AuditLogRow {
  id: string;
  actor_id: string | null;
  action: string;
  target_table: string;
  target_id: string | null;
  created_at: string;
}

export const AdminDashboardScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { isAdmin, plans, refreshAll } = useAuth();
  const [tab, setTab] = useState<
    | "overview"
    | "users"
    | "reports"
    | "verifications"
    | "global_chat"
    | "photos"
    | "config"
    | "audit"
  >("overview");
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [reports, setReports] = useState<AdminReportRow[]>([]);
  const [verifications, setVerifications] = useState<AdminVerificationRow[]>([]);
  const [appeals, setAppeals] = useState<AdminAppealRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [usersList, setUsersList] = useState<
    Array<{
      id: string;
      display_name: string;
      city_display: string;
      account_status: string;
      verification_status: string;
      created_at: string;
    }>
  >([]);
  const [pendingPhotos, setPendingPhotos] = useState<
    Array<{ id: string; user_id: string; public_url: string; moderation_status: string }>
  >([]);
  const [convRules, setConvRules] = useState({
    mode: "first_mover_or_opening_move",
    expiration_hours: 24,
    allow_free_extend: true,
    require_mutual_match: true,
  });
  const [weights, setWeights] = useState(DEFAULT_RANKING_WEIGHTS);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const [
      { data: ov, error: ovErr },
      { data: repRows },
      { data: verRows },
      { data: appRows },
      { data: logRows },
      { data: configs },
      { data: phRows },
      { data: uRows },
    ] = await Promise.all([
      supabase.rpc("get_admin_overview"),
      supabase.from("reports").select("*").order("created_at", { ascending: false }).limit(40),
      supabase
        .from("verifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("moderation_appeals")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(40),
      supabase.from("platform_config").select("key, value"),
      supabase
        .from("profile_photos")
        .select("id, user_id, public_url, moderation_status")
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("profiles")
        .select("id, display_name, city_display, account_status, verification_status, created_at")
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

    if (ovErr) {
      setError(ovErr.message);
      setLoading(false);
      return;
    }

    setMetrics(ov as AdminMetrics);
    setReports((repRows as AdminReportRow[]) ?? []);
    setVerifications((verRows as AdminVerificationRow[]) ?? []);
    setAppeals((appRows as AdminAppealRow[]) ?? []);
    setAuditLogs((logRows as AuditLogRow[]) ?? []);
    setPendingPhotos(
      (phRows as Array<{
        id: string;
        user_id: string;
        public_url: string;
        moderation_status: string;
      }>) ?? []
    );
    setUsersList(
      (uRows as Array<{
        id: string;
        display_name: string;
        city_display: string;
        account_status: string;
        verification_status: string;
        created_at: string;
      }>) ?? []
    );

    for (const cfg of configs ?? []) {
      if (cfg.key === "conversation_rules" && cfg.value) {
        setConvRules(cfg.value as typeof convRules);
      }
      if (cfg.key === "ranking_weights" && cfg.value) {
        setWeights(cfg.value as typeof weights);
      }
    }

    const drafts: Record<string, string> = {};
    for (const p of plans) drafts[p.code] = String(p.price_cents);
    setPriceDrafts(drafts);
    setLoading(false);
  }, [isAdmin, plans]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  if (!isAdmin) {
    return (
      <div className="min-h-full bg-white text-[#0A2426]">
        <ScreenHeader title="Admin Dashboard" onBack={onBack} />
        <main className="p-6">
          <EmptyState
            icon={<Ban className="w-8 h-8 text-[#0A2426]" />}
            title="Moderator Access Required"
            description="Your account does not hold an administrator or moderator role in duora."
            action={<PrimaryActionButton onClick={onBack}>Return to Profile</PrimaryActionButton>}
          />
        </main>
      </div>
    );
  }

  const handleResolveReport = async (
    reportId: string,
    status: "resolved_action_taken" | "dismissed",
    suspendUser: boolean
  ) => {
    setError(null);
    const { error: err } = await supabase.rpc("admin_resolve_report", {
      p_report_id: reportId,
      p_status: status,
      p_notes: suspendUser ? "Suspended via admin moderation queue" : "Reviewed by moderator",
      p_suspend_user: suspendUser,
    });
    if (err) setError(err.message);
    else {
      setStatusMessage("Report decision recorded and audited.");
      await loadAdminData();
    }
  };

  const handleReviewVerification = async (verificationId: string, approved: boolean) => {
    setError(null);
    const { error: err } = await supabase.rpc("admin_review_verification", {
      p_verification_id: verificationId,
      p_approved: approved,
      p_rejection_reason: approved ? "" : "Pose unclear or face obstructed",
    });
    if (err) setError(err.message);
    else {
      setStatusMessage(approved ? "User marked Photo Verified." : "Verification rejected.");
      await loadAdminData();
    }
  };

  const handleUserAccountStatus = async (
    userId: string,
    accountStatus: "active" | "suspended",
    appealId?: string
  ) => {
    const { error: err } = await supabase.rpc("admin_set_account_status", {
      p_target_user_id: userId,
      p_account_status: accountStatus,
      p_appeal_id: appealId ?? null,
      p_notes: `Admin set status to ${accountStatus}`,
    });
    if (err) setError(err.message);
    else {
      setStatusMessage(`Account updated to ${accountStatus}.`);
      await loadAdminData();
    }
  };

  const handlePhotoModeration = async (photoId: string, status: "approved" | "rejected") => {
    const { error: err } = await supabase.rpc("admin_moderate_photo", {
      p_photo_id: photoId,
      p_status: status,
    });
    if (err) setError(err.message);
    else {
      setStatusMessage(`Photo ${status}.`);
      await loadAdminData();
    }
  };

  const handleSaveConfig = async () => {
    setError(null);
    await Promise.all([
      supabase.rpc("admin_update_config", { p_key: "conversation_rules", p_value: convRules }),
      supabase.rpc("admin_update_config", { p_key: "ranking_weights", p_value: weights }),
    ]);
    setStatusMessage("Platform conversation rules and ranking weights updated.");
    await loadAdminData();
  };

  const handleUpdatePlanPrice = async (code: string) => {
    const cents = Number(priceDrafts[code]);
    if (Number.isNaN(cents) || cents < 0) return;
    const { error: err } = await supabase.rpc("admin_update_plan_price", {
      p_code: code,
      p_price_cents: cents,
    });
    if (err) setError(err.message);
    else {
      await refreshAll();
      setStatusMessage(`Updated pricing for ${code}.`);
    }
  };

  const filteredUsers = usersList.filter((u) =>
    `${u.display_name} ${u.city_display} ${u.id}`.toLowerCase().includes(userSearch.toLowerCase())
  );

  return (
    <div className="min-h-full bg-white text-[#0A2426] pb-6">
      <ScreenHeader
        title="Admin & Moderation"
        subtitle="Role-guarded governance console"
        onBack={onBack}
        rightAction={
          <button
            type="button"
            onClick={loadAdminData}
            className="p-2 rounded-full hover:bg-neutral-100 cursor-pointer"
            aria-label="Refresh admin data"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
      />

      <div className="max-w-5xl mx-auto p-4 space-y-5">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ["overview", "Analytics"],
              ["users", "Users"],
              ["reports", `Reports (${metrics?.pending_reports ?? 0})`],
              ["verifications", `Verifications (${metrics?.pending_verifications ?? 0})`],
              ["global_chat", "Global Chat"],
              ["photos", "Photos"],
              ["config", "Rules & Pricing"],
              ["audit", "Audit Logs"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 px-4 py-2 rounded-full text-xs font-bold border transition cursor-pointer ${
                tab === id
                  ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                  : "bg-white border-neutral-200 text-[#0A2426]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
            {statusMessage}
          </div>
        )}

        {loading ? (
          <LoadingState label="Loading admin console..." />
        ) : (
          <>
            {tab === "overview" && metrics && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: "Total Users", val: metrics.total_users, icon: Users },
                    { label: "Active Users", val: metrics.active_users, icon: Users },
                    { label: "Active Matches", val: metrics.active_matches, icon: Activity },
                    { label: "Pending Reports", val: metrics.pending_reports, icon: Flag },
                    { label: "Total Messages", val: metrics.total_messages, icon: Activity },
                    {
                      label: "Pending Verifications",
                      val: metrics.pending_verifications,
                      icon: ShieldCheck,
                    },
                    { label: "Pending Appeals", val: metrics.pending_appeals, icon: Flag },
                    { label: "Paid Plans", val: metrics.paid_subscriptions, icon: DollarSign },
                  ].map((m) => (
                    <div
                      key={m.label}
                      className="rounded-2xl border border-neutral-200 p-4 bg-white space-y-1"
                    >
                      <span className="text-[11px] font-semibold text-[#476264]">{m.label}</span>
                      <div className="font-display font-extrabold text-2xl text-[#0A2426]">
                        {m.val}
                      </div>
                    </div>
                  ))}
                </div>

                {appeals.length > 0 && (
                  <div className="rounded-3xl border border-neutral-200 p-5 space-y-3">
                    <h3 className="font-display font-bold text-sm">Moderation Appeals</h3>
                    {appeals.map((a) => (
                      <div
                        key={a.id}
                        className="rounded-2xl bg-neutral-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-mono text-[#476264]">{a.user_id.slice(0, 8)}</span>:{" "}
                          {a.reason} ({a.status})
                        </div>
                        <div className="flex gap-2">
                          <SecondaryButton
                            onClick={() => handleUserAccountStatus(a.user_id, "active", a.id)}
                            className="!w-auto !py-1 !px-3 !text-xs"
                          >
                            Reinstate
                          </SecondaryButton>
                          <SecondaryButton
                            onClick={() => handleUserAccountStatus(a.user_id, "suspended", a.id)}
                            className="!w-auto !py-1 !px-3 !text-xs !text-red-600"
                          >
                            Uphold Suspension
                          </SecondaryButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "users" && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#476264] absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search user name, city, or UUID..."
                    className="w-full rounded-2xl border border-neutral-200 pl-10 pr-4 py-2.5 text-sm"
                  />
                </div>
                <div className="space-y-2">
                  {filteredUsers.map((u) => (
                    <div
                      key={u.id}
                      className="rounded-2xl border border-neutral-200 p-3.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <span className="font-display font-bold text-sm">{u.display_name}</span>{" "}
                        <span className="text-[#476264]">({u.city_display || "No city"})</span>
                        <div className="text-[#476264] mt-0.5">
                          Status: <strong>{u.account_status}</strong> · Verification:{" "}
                          <strong>{u.verification_status}</strong>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {u.account_status !== "suspended" ? (
                          <button
                            type="button"
                            onClick={() => handleUserAccountStatus(u.id, "suspended")}
                            className="rounded-full bg-red-50 text-red-700 px-3 py-1 font-bold cursor-pointer"
                          >
                            Suspend
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUserAccountStatus(u.id, "active")}
                            className="rounded-full bg-[#E07B0F] text-white px-3 py-1 font-bold cursor-pointer"
                          >
                            Activate
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "reports" && (
              <div className="space-y-3">
                {reports.length === 0 ? (
                  <EmptyState
                    icon={<Flag className="w-8 h-8 text-[#0A2426]" />}
                    title="No reports in queue"
                    description="All safety reports have been processed."
                  />
                ) : (
                  reports.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-2xl border border-neutral-200 p-4 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold uppercase text-[#0A2426]">{r.reason}</span>
                        <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-semibold">
                          {r.status}
                        </span>
                      </div>
                      <p className="text-[#0A2426]">{r.details || "No additional commentary."}</p>
                      <p className="font-mono text-[11px] text-[#476264]">Target: {r.reported_id}</p>
                      {(r.status === "pending" || r.status === "under_review") && (
                        <div className="flex gap-2 pt-1">
                          <SecondaryButton
                            onClick={() => handleResolveReport(r.id, "dismissed", false)}
                            className="!w-auto !py-1.5 !px-3 !text-xs"
                          >
                            Dismiss
                          </SecondaryButton>
                          <PrimaryActionButton
                            onClick={() =>
                              handleResolveReport(r.id, "resolved_action_taken", true)
                            }
                            className="!w-auto !py-1.5 !px-4 !text-xs"
                          >
                            Suspend Account
                          </PrimaryActionButton>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === "verifications" && (
              <div className="space-y-6">
                <MguAdminVerificationPanel
                  mode="queue"
                  onStatus={(msg) => setStatusMessage(msg)}
                  onError={(msg) => setError(msg)}
                />
                {verifications.length > 0 && (
                  <div className="space-y-3 pt-4 border-t border-neutral-200">
                    <h3 className="font-display font-bold text-sm text-[#0E4F52]">
                      Legacy Pose Verification Checks
                    </h3>
                    {verifications.map((v) => (
                      <div
                        key={v.id}
                        className="rounded-2xl border border-neutral-200 p-4 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold">{v.verification_type}</span>
                          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-semibold">
                            {v.status}
                          </span>
                        </div>
                        <p>Pose: {v.pose_prompt}</p>
                        <p className="font-mono text-[11px] text-[#476264]">{v.storage_path}</p>
                        {v.status === "pending" && (
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleReviewVerification(v.id, false)}
                              className="rounded-full border border-neutral-200 px-3 py-1.5 font-bold text-red-600 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" /> Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewVerification(v.id, true)}
                              className="rounded-full bg-[#E07B0F] text-white px-3 py-1.5 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" /> Approve
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "photos" && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {pendingPhotos.map((ph) => (
                  <div
                    key={ph.id}
                    className="rounded-2xl border border-neutral-200 overflow-hidden bg-white"
                  >
                    <div className="aspect-square bg-neutral-100">
                      <img
                        src={ph.public_url}
                        alt="Moderation preview"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-2 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Image className="w-3 h-3" /> {ph.moderation_status}
                        </span>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => handlePhotoModeration(ph.id, "approved")}
                          className="flex-1 rounded-lg bg-[#E07B0F] text-white py-1 font-bold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePhotoModeration(ph.id, "rejected")}
                          className="flex-1 rounded-lg bg-red-50 text-red-700 py-1 font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === "config" && (
              <div className="space-y-5">
                <div className="rounded-3xl border border-neutral-200 p-5 space-y-4">
                  <div className="flex items-center gap-2 font-display font-bold text-base">
                    <Settings2 className="w-4 h-4 text-[#0A2426]" />
                    Conversation Rules & Ranking Weights
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold mb-1">First-Message Policy Mode</label>
                      <select
                        value={convRules.mode}
                        onChange={(e) => setConvRules((c) => ({ ...c, mode: e.target.value }))}
                        className="w-full rounded-xl border border-neutral-200 px-3 py-2 bg-white"
                      >
                        <option value="first_mover_or_opening_move">
                          First mover or Opening Move
                        </option>
                        <option value="anyone">Anyone can message first</option>
                        <option value="designated_first_mover">Designated first mover only</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Match Timer (Hours)</label>
                      <input
                        type="number"
                        min={1}
                        max={168}
                        value={convRules.expiration_hours}
                        onChange={(e) =>
                          setConvRules((c) => ({ ...c, expiration_hours: Number(e.target.value) }))
                        }
                        className="w-full rounded-xl border border-neutral-200 px-3 py-2"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    {(Object.keys(weights) as Array<keyof typeof weights>).map((k) => (
                      <div key={k}>
                        <label className="block font-semibold mb-1">{k}</label>
                        <input
                          type="number"
                          value={weights[k]}
                          onChange={(e) =>
                            setWeights((w) => ({ ...w, [k]: Number(e.target.value) }))
                          }
                          className="w-full rounded-xl border border-neutral-200 px-3 py-1.5"
                        />
                      </div>
                    ))}
                  </div>

                  <PrimaryActionButton onClick={handleSaveConfig}>
                    Save Platform Configuration
                  </PrimaryActionButton>
                </div>

                <MguAdminVerificationPanel
                  mode="templates"
                  onStatus={(msg) => setStatusMessage(msg)}
                  onError={(msg) => setError(msg)}
                />

                <div className="rounded-3xl border border-neutral-200 p-5 space-y-3">
                  <h3 className="font-display font-bold text-sm">
                    Dynamic Subscription Pricing (Cents)
                  </h3>
                  {plans.map((p) => (
                    <div key={p.code} className="flex items-center justify-between gap-3 text-xs">
                      <div>
                        <strong>{p.name}</strong> ({formatPrice(p.price_cents, p.currency)})
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          value={priceDrafts[p.code] ?? String(p.price_cents)}
                          onChange={(e) =>
                            setPriceDrafts((d) => ({ ...d, [p.code]: e.target.value }))
                          }
                          className="w-24 rounded-xl border border-neutral-200 px-2.5 py-1.5"
                        />
                        <SecondaryButton
                          onClick={() => handleUpdatePlanPrice(p.code)}
                          className="!w-auto !py-1.5 !px-3 !text-xs"
                        >
                          Update
                        </SecondaryButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "global_chat" && (
              <GlobalChatAdminPanel
                onStatus={(msg) => setStatusMessage(msg)}
                onError={(msg) => setError(msg)}
              />
            )}

            {tab === "audit" && (
              <div className="space-y-5">
                <MguAdminVerificationPanel
                  mode="audit"
                  onStatus={(msg) => setStatusMessage(msg)}
                  onError={(msg) => setError(msg)}
                />
                <div className="space-y-2 pt-4 border-t border-neutral-200">
                  <h3 className="font-display font-bold text-sm text-[#0E4F52]">
                    General Platform Audit Logs
                  </h3>
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-2xl border border-neutral-200 px-4 py-2.5 text-xs flex items-center justify-between"
                    >
                      <div>
                        <strong>{log.action}</strong> · {log.target_table}
                      </div>
                      <span className="text-[#476264]">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
