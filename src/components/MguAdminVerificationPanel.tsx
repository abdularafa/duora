import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  Clock,
  Eye,
  FileCode2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { DEPARTMENT_OPTIONS } from "../lib/constants";
import { EmptyState, PrimaryActionButton, SecondaryButton } from "./DuoraUI";
import { triggerEvidenceCleanup } from "../lib/faceVerification";
import type {
  IdCardTemplate,
  StudentVerification,
  VerificationAuditLog,
} from "../types/duora";

interface JoinedStudentVerification extends StudentVerification {
  profile?: {
    display_name: string | null;
    full_name: string | null;
    department: string | null;
    admission_number_display: string | null;
    identity_verification_state: string | null;
  } | null;
}

interface SignedEvidenceUrls {
  id_front_url: string | null;
  id_back_url: string | null;
  selfie_url: string | null;
  deleted: boolean;
  expires_in_seconds: number;
}

export const MguAdminVerificationPanel: React.FC<{
  mode: "queue" | "templates" | "audit";
  onStatus?: (msg: string) => void;
  onError?: (msg: string) => void;
}> = ({ mode, onStatus, onError }) => {
  const [verifications, setVerifications] = useState<JoinedStudentVerification[]>([]);
  const [templates, setTemplates] = useState<IdCardTemplate[]>([]);
  const [auditLogs, setAuditLogs] = useState<VerificationAuditLog[]>([]);
  const [cloudSdkStatus, setCloudSdkStatus] = useState<{
    cloud_face_sdk_configured: boolean;
    provider: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"needs_review" | "all">("needs_review");
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [signedUrlsById, setSignedUrlsById] = useState<Record<string, SignedEvidenceUrls>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Template editor state
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [tplDept, setTplDept] = useState<string>("School of Computer Sciences");
  const [tplKeywords, setTplKeywords] = useState<string>("Computer Sciences, SCS, MCA, M.Sc");
  const [tplAdmLabels, setTplAdmLabels] = useState<string>("Admission No, Adm No, Reg No, ID No");
  const [tplAdmRegex, setTplAdmRegex] = useState<string>(
    "([A-Z]{2,6}[-/ ]?[0-9]{2,4}[-/ ]?[A-Z0-9]{2,8}|[0-9]{6,12})",
  );
  const [tplActive, setTplActive] = useState(true);
  const [savingTpl, setSavingTpl] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [svRes, profRes, tplRes, logRes, sdkRes] = await Promise.all([
        supabase
          .from("student_verifications")
          .select("*")
          .order("updated_at", { ascending: false })
          .limit(60),
        supabase
          .from("profiles")
          .select("id, display_name, full_name, department, admission_number_display, identity_verification_state"),
        supabase
          .from("id_card_templates")
          .select("*")
          .order("department_name", { ascending: true })
          .order("template_version", { ascending: false }),
        supabase
          .from("verification_audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(60),
        supabase.functions.invoke("verify-identity", { body: { action: "status" } }),
      ]);

      const profMap = new Map(
        ((profRes.data as Array<{
          id: string;
          display_name: string | null;
          full_name: string | null;
          department: string | null;
          admission_number_display: string | null;
          identity_verification_state: string | null;
        }>) ?? []).map((p) => [p.id, p]),
      );

      const joined = ((svRes.data as StudentVerification[]) ?? []).map((sv) => ({
        ...sv,
        profile: profMap.get(sv.user_id) ?? null,
      }));

      setVerifications(joined);
      setTemplates((tplRes.data as IdCardTemplate[]) ?? []);
      setAuditLogs((logRes.data as VerificationAuditLog[]) ?? []);
      if (sdkRes.data) {
        setCloudSdkStatus(sdkRes.data as { cloud_face_sdk_configured: boolean; provider: string });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLoadEvidence = async (verificationId: string) => {
    setBusyId(verificationId);
    const { data, error } = await supabase.functions.invoke("verify-identity", {
      body: { action: "admin_signed_urls", verification_id: verificationId },
    });
    setBusyId(null);
    if (error || !data) {
      onError?.(error?.message || "Could not sign temporary verification evidence URLs");
      return;
    }
    setSignedUrlsById((prev) => ({
      ...prev,
      [verificationId]: data as SignedEvidenceUrls,
    }));
  };

  const handleDecision = async (
    sv: JoinedStudentVerification,
    decision: "approved" | "rejected" | "retry_required",
  ) => {
    setBusyId(sv.id);
    const notes = notesById[sv.id] ?? "";
    const { error } = await supabase.rpc("admin_review_student_verification", {
      p_verification_id: sv.id,
      p_decision: decision,
      p_notes: notes,
    });
    if (error) {
      setBusyId(null);
      onError?.(error.message);
      return;
    }

    if (decision === "approved" || decision === "rejected") {
      await triggerEvidenceCleanup(sv.user_id);
      setSignedUrlsById((prev) => {
        const next = { ...prev };
        delete next[sv.id];
        return next;
      });
    }

    setBusyId(null);
    onStatus?.(
      decision === "approved"
        ? "Student MGU verification approved & temporary evidence deleted."
        : decision === "rejected"
          ? "Student MGU verification rejected & temporary evidence deleted."
          : "Student marked for verification retry.",
    );
    await loadData();
  };

  const handlePurgeExpired = async () => {
    const { data, error } = await supabase.functions.invoke("verify-identity", {
      body: { action: "purge_expired" },
    });
    if (error) {
      onError?.(error.message);
      return;
    }
    onStatus?.(`Purged ${(data as { purged_cases?: number } | null)?.purged_cases ?? 0} expired/decided evidence sets.`);
    await loadData();
  };

  const handleSaveTemplate = async () => {
    if (!tplDept.trim()) return;
    setSavingTpl(true);
    const fieldMapping = {
      photo_box: { x: 0.04, y: 0.22, w: 0.28, h: 0.48 },
      university_keywords: ["Mahatma Gandhi University", "M.G. University", "MGU", "Priyadarsini Hills", "Kottayam"],
      department_keywords: tplKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      fields: {
        full_name: { labels: ["Name", "Student Name"], region: { x: 0.3, y: 0.22, w: 0.68, h: 0.18 } },
        admission_number: {
          labels: tplAdmLabels
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          regex: tplAdmRegex.trim(),
        },
        department: { labels: ["Department", "School", "Course", "Programme", "Branch"] },
        date_of_birth: { labels: ["DOB", "Date of Birth", "D.O.B"] },
        id_validity_period: { labels: ["Valid Upto", "Validity", "Valid From", "Period", "Batch", "Academic Year"] },
      },
    };

    const { error } = await supabase.rpc("admin_manage_ocr_template", {
      p_template_id: editingTemplateId,
      p_department_name: tplDept.trim(),
      p_field_mapping: fieldMapping,
      p_active_status: tplActive,
    });
    setSavingTpl(false);
    if (error) {
      onError?.(error.message);
      return;
    }
    setEditingTemplateId(null);
    onStatus?.(`Saved MGU OCR template for ${tplDept.trim()}.`);
    await loadData();
  };

  const toggleTemplateActive = async (tpl: IdCardTemplate) => {
    const { error } = await supabase.rpc("admin_manage_ocr_template", {
      p_template_id: tpl.template_id,
      p_department_name: tpl.department_name,
      p_field_mapping: tpl.field_mapping,
      p_active_status: !tpl.active_status,
    });
    if (error) onError?.(error.message);
    else {
      onStatus?.(`${tpl.department_name} template ${!tpl.active_status ? "activated" : "deactivated"}.`);
      await loadData();
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[#D2DDD1] bg-white p-6 text-center text-xs text-[#476264]">
        Loading MGU verification records...
      </div>
    );
  }

  if (mode === "queue") {
    const visible =
      filter === "needs_review"
        ? verifications.filter((v) =>
            ["manual_review", "retry_required", "processing", "face_verification_pending", "id_uploaded"].includes(
              v.state,
            ),
          )
        : verifications;

    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#0E4F52]/20 bg-[#EEF3E8] p-3.5 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="text-[#0E4F52]">Central duora Super Admin Verification Queue</strong>
              <p className="text-[11px] text-[#476264]">
                Cloud Face SDK status:{" "}
                {cloudSdkStatus?.cloud_face_sdk_configured
                  ? "AWS Rekognition active"
                  : "AWS Rekognition secrets not set (using local @vladmandic/face-api 128-D + human review)"}
              </p>
            </div>
            <div className="flex gap-2">
              <SecondaryButton onClick={handlePurgeExpired} className="!w-auto !py-1.5 !px-3 !text-xs">
                <Trash2 className="w-3.5 h-3.5 mr-1 inline" /> Purge Expired Evidence
              </SecondaryButton>
              <button
                type="button"
                onClick={() => void loadData()}
                className="rounded-full border border-[#D2DDD1] bg-white px-3 py-1.5 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>
          </div>

          <div className="flex gap-1.5">
            {(["needs_review", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold cursor-pointer ${
                  filter === f ? "bg-[#0E4F52] text-white" : "bg-white text-[#476264] border border-[#D2DDD1]"
                }`}
              >
                {f === "needs_review" ? "Pending & Manual Review" : `All MGU Records (${verifications.length})`}
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-7 h-7 text-[#0E4F52]" />}
            title="No MGU submissions in queue"
            description="All manual reviews and uncertain verifications are cleared."
          />
        ) : (
          <div className="space-y-3">
            {visible.map((sv) => {
              const signed = signedUrlsById[sv.id];
              const confirmed = sv.confirmed_fields ?? {};
              const extracted = sv.extracted_fields ?? {};
              return (
                <div
                  key={sv.id}
                  className="rounded-2xl border border-[#D2DDD1] bg-white p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="text-sm text-[#172B29]">
                        {confirmed.full_name || sv.profile?.full_name || sv.profile?.display_name || "Unnamed Student"}
                      </strong>
                      <p className="text-[11px] text-[#476264]">
                        Adm No:{" "}
                        <span className="font-mono font-bold text-[#0E4F52]">
                          {confirmed.admission_number || sv.profile?.admission_number_display || "Unconfirmed"}
                        </span>{" "}
                        · {confirmed.department || sv.profile?.department || "No department"}
                      </p>
                    </div>
                    <span className="rounded-full bg-[#EEF3E8] border border-[#0E4F52]/20 px-2.5 py-0.5 font-bold text-[#0E4F52]">
                      {sv.state}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl bg-[#EEF3E8] p-2.5 text-[11px]">
                    <div>
                      <span className="text-[#476264] block">OCR Confidence</span>
                      <strong>{sv.ocr_confidence ?? "N/A"}%</strong>
                    </div>
                    <div>
                      <span className="text-[#476264] block">Face Result</span>
                      <strong>{sv.face_result}</strong>
                    </div>
                    <div>
                      <span className="text-[#476264] block">Face Match</span>
                      <strong>
                        {typeof sv.face_confidence === "number"
                          ? `${Math.round(sv.face_confidence * 100)}%`
                          : "N/A"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#476264] block">Liveness / Retries</span>
                      <strong>
                        {sv.liveness_passed ? "Passed" : "No"} · {sv.retry_count}
                      </strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl border border-[#D2DDD1] p-2.5">
                      <strong className="block text-[#0E4F52] mb-1">Extracted (OCR)</strong>
                      <p>Name: {extracted.full_name || "—"}</p>
                      <p>Adm No: {extracted.admission_number || "—"}</p>
                      <p>Dept: {extracted.department || "—"}</p>
                      <p>DOB: {extracted.date_of_birth || "—"} · Valid: {extracted.id_validity_period || "—"}</p>
                    </div>
                    <div className="rounded-xl border border-[#D2DDD1] p-2.5">
                      <strong className="block text-[#0E4F52] mb-1">Student Confirmed</strong>
                      <p>Name: {confirmed.full_name || "—"}</p>
                      <p>Adm No: {confirmed.admission_number || "—"}</p>
                      <p>Dept: {confirmed.department || "—"}</p>
                      <p>DOB: {confirmed.date_of_birth || "—"} · Valid: {confirmed.id_validity_period || "—"}</p>
                    </div>
                  </div>

                  {sv.failure_reason && (
                    <p className="text-[11px] font-medium text-[#C96C0B]">
                      Reason / Trigger: {sv.failure_reason}
                    </p>
                  )}

                  {sv.evidence_deleted_at ? (
                    <p className="text-[11px] text-[#476264] inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Temporary ID &amp; selfie deleted at{" "}
                      {new Date(sv.evidence_deleted_at).toLocaleString()}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {!signed ? (
                        <button
                          type="button"
                          onClick={() => handleLoadEvidence(sv.id)}
                          disabled={busyId === sv.id}
                          className="rounded-full border border-[#0E4F52] px-3 py-1.5 text-xs font-bold text-[#0E4F52] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {busyId === sv.id ? "Signing..." : "Inspect Temporary ID & Selfie (120s URL)"}
                        </button>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {signed.id_front_url && (
                            <div className="rounded-xl border border-[#D2DDD1] p-1.5">
                              <span className="block text-[10px] font-bold text-[#476264] mb-1">MGU ID Front</span>
                              <img src={signed.id_front_url} alt="ID front" className="w-full h-28 object-contain rounded" />
                            </div>
                          )}
                          {signed.id_back_url && (
                            <div className="rounded-xl border border-[#D2DDD1] p-1.5">
                              <span className="block text-[10px] font-bold text-[#476264] mb-1">MGU ID Back</span>
                              <img src={signed.id_back_url} alt="ID back" className="w-full h-28 object-contain rounded" />
                            </div>
                          )}
                          {signed.selfie_url && (
                            <div className="rounded-xl border border-[#D2DDD1] p-1.5">
                              <span className="block text-[10px] font-bold text-[#476264] mb-1">Live Selfie</span>
                              <img src={signed.selfie_url} alt="Live selfie" className="w-full h-28 object-cover rounded" />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      value={notesById[sv.id] ?? ""}
                      onChange={(e) => setNotesById((n) => ({ ...n, [sv.id]: e.target.value }))}
                      placeholder="Central admin review notes (optional or rejection explanation)..."
                      className="flex-1 rounded-xl border border-[#D2DDD1] px-3 py-1.5 text-xs"
                    />
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === sv.id}
                        onClick={() => handleDecision(sv, "retry_required")}
                        className="rounded-full border border-[#D2DDD1] px-3 py-1.5 font-bold text-[#476264] cursor-pointer"
                      >
                        Request Retry
                      </button>
                      <button
                        type="button"
                        disabled={busyId === sv.id}
                        onClick={() => handleDecision(sv, "rejected")}
                        className="rounded-full border border-red-200 px-3 py-1.5 font-bold text-red-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                      <button
                        type="button"
                        disabled={busyId === sv.id}
                        onClick={() => handleDecision(sv, "approved")}
                        className="rounded-full bg-[#E07B0F] text-white px-3.5 py-1.5 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (mode === "templates") {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-[#D2DDD1] bg-white p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-[#0E4F52] inline-flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4 text-[#E07B0F]" />
              {editingTemplateId ? "Edit MGU Department OCR Template" : "Create MGU Department OCR Template"}
            </span>
            {editingTemplateId && (
              <button
                type="button"
                onClick={() => setEditingTemplateId(null)}
                className="text-xs font-bold text-[#476264] underline cursor-pointer"
              >
                New Template
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">MGU Department / School</label>
              <input
                list="admin-mgu-depts"
                value={tplDept}
                onChange={(e) => setTplDept(e.target.value)}
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2"
              />
              <datalist id="admin-mgu-depts">
                {DEPARTMENT_OPTIONS.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block font-bold mb-1">Department Match Keywords (comma-separated)</label>
              <input
                type="text"
                value={tplKeywords}
                onChange={(e) => setTplKeywords(e.target.value)}
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Admission No. OCR Labels</label>
              <input
                type="text"
                value={tplAdmLabels}
                onChange={(e) => setTplAdmLabels(e.target.value)}
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Admission No. Regex</label>
              <input
                type="text"
                value={tplAdmRegex}
                onChange={(e) => setTplAdmRegex(e.target.value)}
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2 font-mono text-[11px]"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={tplActive}
              onChange={(e) => setTplActive(e.target.checked)}
              className="accent-[#0E4F52]"
            />
            Activate template immediately for future students
          </label>

          <PrimaryActionButton onClick={handleSaveTemplate} disabled={savingTpl}>
            <Plus className="w-4 h-4 mr-1 inline" />
            {savingTpl ? "Saving Template..." : editingTemplateId ? "Update Department Template" : "Create & Approve Template"}
          </PrimaryActionButton>
        </div>

        <div className="space-y-2">
          {templates.map((tpl) => (
            <div
              key={tpl.template_id}
              className="rounded-2xl border border-[#D2DDD1] bg-white px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <strong className="text-[#172B29]">
                  {tpl.department_name} · v{tpl.template_version}
                </strong>
                <p className="text-[11px] text-[#476264]">
                  Keywords: {(tpl.field_mapping?.department_keywords ?? []).join(", ") || "General"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingTemplateId(tpl.template_id);
                    setTplDept(tpl.department_name);
                    setTplKeywords((tpl.field_mapping?.department_keywords ?? []).join(", "));
                    setTplAdmLabels((tpl.field_mapping?.fields?.admission_number?.labels ?? []).join(", "));
                    setTplAdmRegex(tpl.field_mapping?.fields?.admission_number?.regex ?? "");
                    setTplActive(tpl.active_status);
                  }}
                  className="rounded-full border border-[#D2DDD1] px-3 py-1 font-bold text-[#0E4F52] cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => toggleTemplateActive(tpl)}
                  className={`rounded-full px-3 py-1 font-bold cursor-pointer ${
                    tpl.active_status
                      ? "bg-[#0E4F52] text-white"
                      : "bg-[#EEF3E8] text-[#476264] border border-[#D2DDD1]"
                  }`}
                >
                  {tpl.active_status ? "Active" : "Inactive"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Audit Mode
  return (
    <div className="space-y-2">
      <h3 className="font-display font-bold text-sm text-[#0E4F52]">
        MGU Identity Verification Audit Logs
      </h3>
      {auditLogs.length === 0 ? (
        <p className="text-xs text-[#476264]">No verification audit entries recorded yet.</p>
      ) : (
        auditLogs.map((log) => (
          <div
            key={log.id}
            className="rounded-2xl border border-[#D2DDD1] bg-white px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
          >
            <div>
              <strong className="text-[#172B29]">{log.event_type}</strong>
              {log.previous_state || log.next_state ? (
                <span className="text-[#476264]">
                  {" "}
                  · {log.previous_state ?? "none"} → {log.next_state ?? "none"}
                </span>
              ) : null}
              <p className="font-mono text-[10px] text-[#476264]">
                Student: {log.student_user_id}
              </p>
            </div>
            <span className="text-[#476264]">{new Date(log.created_at).toLocaleString()}</span>
          </div>
        ))
      )}
    </div>
  );
};
