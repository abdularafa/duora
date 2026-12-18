import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  FileCheck2,
  GraduationCap,
  HeartHandshake,
  IdCard,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import {
  DEPARTMENT_OPTIONS,
  FACE_MANUAL_REVIEW_MAX_RETRIES,
  HOBBY_OPTIONS,
  LOOKING_FOR_OPTIONS,
  MGU_UNIVERSITY_FULL,
  PREFERRED_ACTIVITY_OPTIONS,
  YEAR_OPTIONS,
} from "../lib/constants";
import { isAtLeast18, isExpiredValidity, normalizeAdmissionNumber } from "../lib/domain";
import { checkImageSharpness, runMguIdOcr, type OcrExtractionResult } from "../lib/mguOcr";
import { type FaceVerificationResult, triggerEvidenceCleanup } from "../lib/faceVerification";
import { LiveSelfieVerification } from "../components/LiveSelfieVerification";
import {
  DuoraLogo,
  PrimaryActionButton,
  SecondaryButton,
} from "../components/DuoraUI";
import type {
  ExtractedMguFields,
  IdCardTemplate,
  ScreenId,
  UniversityDepartment,
} from "../types/duora";

export interface VerificationFlowDraft {
  idFrontFile: File | Blob | null;
  idFrontPreviewUrl: string | null;
  idFrontPath: string | null;
  idBackFile: File | Blob | null;
  idBackPreviewUrl: string | null;
  idBackPath: string | null;
  selfiePath: string | null;
  matchedTemplate: IdCardTemplate | null;
  ocrResult: OcrExtractionResult | null;
  faceResult: FaceVerificationResult | null;
  skippedInterests?: boolean;
}

const ShellCard: React.FC<{
  stepLabel: string;
  title: string;
  subtitle: string;
  onSignOut?: () => void;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
  children: React.ReactNode;
}> = ({ stepLabel, title, subtitle, onSignOut, isAdmin, onOpenAdmin, children }) => (
  <div className="min-h-screen bg-[#0E4F52] flex flex-col justify-between p-4 sm:p-6">
    <div className="max-w-xl w-full mx-auto space-y-4 my-auto">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <DuoraLogo variant="honey" size="sm" />
          <span className="rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-bold text-white">
            {stepLabel}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="rounded-full bg-[#E07B0F] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Super Admin
            </button>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-full border border-white/25 text-white px-3 py-1.5 text-xs font-semibold hover:bg-white/10 cursor-pointer"
            >
              Sign out
            </button>
          )}
        </div>
      </div>

      <div className="rounded-[28px] bg-[#EEF3E8] text-[#172B29] p-5 sm:p-7 shadow-xl space-y-5">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0E4F52]">
            <GraduationCap className="w-3.5 h-3.5 text-[#E07B0F]" />
            {MGU_UNIVERSITY_FULL}
          </span>
          <h1 className="font-display font-extrabold text-2xl text-[#172B29] tracking-tight">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-[#476264] leading-relaxed">{subtitle}</p>
        </div>
        {children}
      </div>
    </div>
  </div>
);

/** Step 2: Consent + MGU ID Card Front & Optional Back Upload / Camera Capture */
export const IdUploadScreen: React.FC<{
  draft: VerificationFlowDraft;
  setDraft: React.Dispatch<React.SetStateAction<VerificationFlowDraft>>;
  onNext: () => void;
  onOpenAdmin?: () => void;
}> = ({ draft, setDraft, onNext, onOpenAdmin }) => {
  const { user, profile, studentVerification, isAdmin, refreshAll, signOut } = useAuth();
  const [consentChecked, setConsentChecked] = useState(
    Boolean(profile?.biometric_consent_at || studentVerification?.consent_accepted_at),
  );
  const [frontSharpnessWarn, setFrontSharpnessWarn] = useState<string | null>(null);
  const [cameraSide, setCameraSide] = useState<"front" | "back" | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraSide(null);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const assignFile = async (side: "front" | "back", file: File | Blob) => {
    setError(null);
    const previewUrl = URL.createObjectURL(file);
    if (side === "front") {
      const sharp = await checkImageSharpness(file);
      setFrontSharpnessWarn(
        sharp.blurry
          ? `Photo may be blurry (sharpness score ${sharp.score}). We recommend retaking in bright light so OCR reads clearly.`
          : null,
      );
      setDraft((d) => ({ ...d, idFrontFile: file, idFrontPreviewUrl: previewUrl }));
    } else {
      setDraft((d) => ({ ...d, idBackFile: file, idBackPreviewUrl: previewUrl }));
    }
  };

  const openIdCamera = async (side: "front" | "back") => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 800 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraSide(side);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setError("Camera access denied. You can upload an existing MGU ID photograph instead.");
    }
  };

  const captureIdFrame = () => {
    if (!videoRef.current || !cameraSide) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth || 1280;
    canvas.height = videoRef.current.videoHeight || 800;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) void assignFile(cameraSide, blob);
        stopCamera();
      },
      "image/jpeg",
      0.92,
    );
  };

  const handleUploadAndProceed = async () => {
    if (!user) return;
    if (!consentChecked) {
      setError("Please confirm explicit consent before uploading your MGU ID card.");
      return;
    }
    if (!draft.idFrontFile) {
      setError("Please upload or capture the front of your Mahatma Gandhi University ID card.");
      return;
    }
    setUploading(true);
    setError(null);

    try {
      const ts = Date.now();
      const frontPath = `${user.id}/id-front-${ts}.jpg`;
      const { error: upFrontErr } = await supabase.storage
        .from("verification-selfies")
        .upload(frontPath, draft.idFrontFile, { contentType: "image/jpeg", upsert: true });
      if (upFrontErr) throw upFrontErr;

      let backPath: string | null = null;
      if (draft.idBackFile) {
        backPath = `${user.id}/id-back-${ts}.jpg`;
        const { error: upBackErr } = await supabase.storage
          .from("verification-selfies")
          .upload(backPath, draft.idBackFile, { contentType: "image/jpeg", upsert: true });
        if (upBackErr) throw upBackErr;
      }

      const { error: rpcErr } = await supabase.rpc("record_student_verification_step", {
        p_state: "id_uploaded",
        p_id_front_path: frontPath,
        p_id_back_path: backPath,
        p_consent_accepted: true,
      });
      if (rpcErr) throw rpcErr;

      setDraft((d) => ({ ...d, idFrontPath: frontPath, idBackPath: backPath }));
      await refreshAll();
      onNext();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload MGU ID card securely.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <ShellCard
      stepLabel="Step 2 of 7 · MGU ID Card"
      title="Upload your MGU student ID"
      subtitle="Verify you study at Mahatma Gandhi University, Kerala. Your ID images remain private and are automatically deleted once verification finishes."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      {/* Explicit Privacy & Biometric Consent */}
      <label className="flex items-start gap-3 rounded-2xl bg-white border border-[#D2DDD1] p-3.5 text-xs text-[#172B29] cursor-pointer">
        <input
          type="checkbox"
          checked={consentChecked}
          onChange={(e) => setConsentChecked(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-[#0E4F52]"
        />
        <span className="leading-relaxed">
          <strong>Explicit identity &amp; verification consent:</strong> I consent to duora
          scanning my MGU ID card via OCR and performing a one-time live selfie face check against
          my ID portrait. No reusable biometric templates are retained, and temporary ID/selfie
          images are deleted automatically once verification is decided.
        </span>
      </label>

      {/* Camera modal overlay when capturing ID */}
      {cameraSide && (
        <div className="rounded-2xl overflow-hidden border-2 border-[#0E4F52] bg-[#0A2426] p-3 space-y-2">
          <p className="text-xs font-bold text-white">
            Capturing {cameraSide === "front" ? "Front" : "Back"} of MGU ID Card
          </p>
          <video ref={videoRef} playsInline muted className="w-full rounded-xl aspect-[16/10] object-cover" />
          <div className="flex gap-2">
            <SecondaryButton onClick={stopCamera} className="!border-white !text-white">
              Cancel
            </SecondaryButton>
            <PrimaryActionButton onClick={captureIdFrame}>Capture Photo</PrimaryActionButton>
          </div>
        </div>
      )}

      {/* Front Side Card */}
      <div className="rounded-2xl bg-white border border-[#D2DDD1] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[#0E4F52] inline-flex items-center gap-1.5">
            <IdCard className="w-4 h-4 text-[#E07B0F]" />
            MGU ID Front Side (Required)
          </span>
          {draft.idFrontPreviewUrl && (
            <button
              type="button"
              onClick={() =>
                setDraft((d) => ({ ...d, idFrontFile: null, idFrontPreviewUrl: null }))
              }
              className="text-[11px] font-bold text-[#0E4F52] underline cursor-pointer"
            >
              Retake / Clear
            </button>
          )}
        </div>

        {draft.idFrontPreviewUrl ? (
          <img
            src={draft.idFrontPreviewUrl}
            alt="MGU ID card front preview"
            className="w-full max-h-56 object-contain rounded-xl bg-[#EEF3E8] border border-[#D2DDD1]"
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openIdCamera("front")}
              className="rounded-2xl border border-[#0E4F52] px-4 py-3 text-xs font-bold text-[#0E4F52] hover:bg-[#EEF3E8] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4 text-[#E07B0F]" /> Open Camera (Front)
            </button>
            <label className="rounded-2xl border border-dashed border-[#0E4F52]/40 px-4 py-3 text-xs font-bold text-[#172B29] hover:bg-[#EEF3E8] inline-flex items-center justify-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4 text-[#0E4F52]" /> Upload Front Image
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void assignFile("front", f);
                }}
              />
            </label>
          </div>
        )}

        {frontSharpnessWarn && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#E07B0F] shrink-0" />
            <span>{frontSharpnessWarn}</span>
          </div>
        )}
      </div>

      {/* Back Side Card (Optional) */}
      <div className="rounded-2xl bg-white border border-[#D2DDD1] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[#476264]">
            MGU ID Back Side (Optional — upload if DOB or validity is printed on back)
          </span>
          {draft.idBackPreviewUrl && (
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, idBackFile: null, idBackPreviewUrl: null }))}
              className="text-[11px] font-bold text-[#0E4F52] underline cursor-pointer"
            >
              Remove
            </button>
          )}
        </div>
        {draft.idBackPreviewUrl ? (
          <img
            src={draft.idBackPreviewUrl}
            alt="MGU ID card back preview"
            className="w-full max-h-40 object-contain rounded-xl bg-[#EEF3E8] border border-[#D2DDD1]"
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openIdCamera("back")}
              className="rounded-xl border border-[#0E4F52] px-3 py-1.5 text-xs font-bold text-[#0E4F52] cursor-pointer"
            >
              Capture Back
            </button>
            <label className="rounded-xl border border-[#D2DDD1] px-3 py-1.5 text-xs font-bold text-[#172B29] cursor-pointer">
              Upload Back Image
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void assignFile("back", f);
                }}
              />
            </label>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium">
          {error}
        </div>
      )}

      <PrimaryActionButton onClick={handleUploadAndProceed} disabled={uploading}>
        {uploading ? "Uploading Securely..." : "Continue to Live Face Check"}
      </PrimaryActionButton>
    </ShellCard>
  );
};

/** Step 3: Live Face & Liveness Verification */
export const LiveFaceVerificationScreen: React.FC<{
  draft: VerificationFlowDraft;
  setDraft: React.Dispatch<React.SetStateAction<VerificationFlowDraft>>;
  onNext: () => void;
  onManualReviewSubmitted: () => void;
  onBackToIdUpload: () => void;
  onOpenAdmin?: () => void;
}> = ({
  draft,
  setDraft,
  onNext,
  onManualReviewSubmitted,
  onBackToIdUpload,
  onOpenAdmin,
}) => {
  const { user, studentVerification, isAdmin, refreshAll, signOut } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const retryCount = studentVerification?.retry_count ?? 0;

  const handleFaceComplete = async (result: FaceVerificationResult) => {
    if (!user) return;
    setError(null);
    const selfiePath = `${user.id}/selfie-${Date.now()}.jpg`;
    const { error: upErr } = await supabase.storage
      .from("verification-selfies")
      .upload(selfiePath, result.selfieBlob, { contentType: "image/jpeg", upsert: true });

    if (upErr) {
      setError(upErr.message);
      return;
    }

    const nextRetries = result.faceResult === "passed" ? retryCount : retryCount + 1;
    const escalatedToManual =
      result.faceResult !== "passed" && nextRetries >= FACE_MANUAL_REVIEW_MAX_RETRIES;

    const { error: rpcErr } = await supabase.rpc("record_student_verification_step", {
      p_state: escalatedToManual
        ? "manual_review"
        : result.faceResult === "passed"
          ? "processing"
          : "face_verification_pending",
      p_selfie_path: selfiePath,
      p_face_result: escalatedToManual ? "manual_review_required" : result.faceResult,
      p_face_confidence: result.confidence,
      p_liveness_passed: result.livenessPassed,
      p_liveness_challenges: ["face_centered", "blink", "head_turn"],
      p_failure_reason: result.failureReason ?? null,
    });

    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }

    setDraft((d) => ({ ...d, selfiePath, faceResult: result }));
    await refreshAll();

    if (result.faceResult === "passed" || escalatedToManual) {
      onNext();
    }
  };

  const handleEscalate = async (reason: string) => {
    setError(null);
    await supabase.rpc("record_student_verification_step", {
      p_state: "manual_review",
      p_face_result: "manual_review_required",
      p_liveness_passed: false,
      p_failure_reason: reason,
    });
    await refreshAll();
    onManualReviewSubmitted();
  };

  return (
    <ShellCard
      stepLabel="Step 3 of 7 · Live Selfie Check"
      title="Verify you match your ID"
      subtitle="Complete a quick live selfie with active blink and head-turn liveness detection."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {draft.idFrontFile ? (
        <LiveSelfieVerification
          idFrontFile={draft.idFrontFile}
          photoBox={draft.matchedTemplate?.field_mapping?.photo_box}
          retryCount={retryCount}
          maxRetries={FACE_MANUAL_REVIEW_MAX_RETRIES}
          onComplete={handleFaceComplete}
          onEscalateManualReview={handleEscalate}
          onBackToIdUpload={onBackToIdUpload}
        />
      ) : (
        <div className="space-y-3 text-center py-4">
          <p className="text-xs text-[#476264]">
            Please select your MGU ID card image first so we can run live comparison against your ID portrait.
          </p>
          <PrimaryActionButton onClick={onBackToIdUpload}>Back to MGU ID Upload</PrimaryActionButton>
        </div>
      )}

      <div className="flex justify-between items-center pt-1">
        <button
          type="button"
          onClick={onBackToIdUpload}
          className="text-xs font-bold text-[#0E4F52] underline cursor-pointer"
        >
          Back to ID Upload
        </button>
        {draft.faceResult && draft.faceResult.faceResult !== "passed" && (
          <button
            type="button"
            onClick={onNext}
            className="text-xs font-bold text-[#E07B0F] underline cursor-pointer"
          >
            Continue to OCR &amp; Submit for Review
          </button>
        )}
      </div>
    </ShellCard>
  );
};

/** Step 4: Automatic Department-Templated OCR Extraction */
export const OcrProcessingScreen: React.FC<{
  draft: VerificationFlowDraft;
  setDraft: React.Dispatch<React.SetStateAction<VerificationFlowDraft>>;
  onNext: () => void;
  onBackToIdUpload: () => void;
  onOpenAdmin?: () => void;
}> = ({ draft, setDraft, onNext, onBackToIdUpload, onOpenAdmin }) => {
  const { isAdmin, refreshAll, signOut } = useAuth();
  const [progress, setProgress] = useState(5);
  const [statusText, setStatusText] = useState("Preparing MGU OCR templates...");
  const [error, setError] = useState<string | null>(null);
  const startedRef = useRef(false);

  const runOcrFlow = useCallback(async () => {
    if (!draft.idFrontFile) {
      setError("No MGU ID image loaded in this session.");
      return;
    }
    setError(null);
    setProgress(8);

    try {
      const [{ data: tplRows }, { data: deptRows }] = await Promise.all([
        supabase.from("id_card_templates").select("*").eq("active_status", true),
        supabase.from("university_departments").select("*").eq("is_active", true),
      ]);

      const templates = (tplRows as IdCardTemplate[]) ?? [];
      const departments = (deptRows as UniversityDepartment[]) ?? [];

      const result = await runMguIdOcr({
        frontFile: draft.idFrontFile,
        backFile: draft.idBackFile,
        templates,
        departments,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStatusText(msg);
        },
      });

      const matchedTemplate =
        templates.find((t) => t.template_id === result.templateId) ?? null;

      const { data: currentSv } = await supabase
        .from("student_verifications")
        .select("face_result, liveness_passed, face_confidence")
        .maybeSingle();

      const faceOk =
        draft.faceResult?.faceResult === "passed" ||
        (currentSv?.face_result === "passed" && currentSv?.liveness_passed === true);
      const canAutoPass =
        faceOk &&
        !result.needsManualReview &&
        result.templateMatched &&
        result.confidence >= 45;

      await supabase.rpc("record_student_verification_step", {
        p_state: canAutoPass ? "automatic_verification_passed" : "processing",
        p_template_id: result.templateId,
        p_template_matched: result.templateMatched,
        p_extracted_fields: result.fields,
        p_ocr_confidence: result.confidence,
        p_ocr_warnings: result.warnings,
      });

      setDraft((d) => ({ ...d, ocrResult: result, matchedTemplate }));
      await refreshAll();
      setProgress(100);
      setStatusText("Extraction complete!");
      window.setTimeout(() => onNext(), 450);
    } catch (err) {
      setError(err instanceof Error ? err.message : "OCR processing failed.");
    }
  }, [draft.idBackFile, draft.idFrontFile, onNext, refreshAll, setDraft]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runOcrFlow();
  }, [runOcrFlow]);

  return (
    <ShellCard
      stepLabel="Step 4 of 7 · OCR Extraction"
      title="Reading your MGU ID details"
      subtitle="Using Tesseract OCR and approved MGU department templates (no generative AI used)."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      <div className="rounded-2xl bg-white border border-[#D2DDD1] p-5 space-y-4 text-center">
        <Loader2 className="w-9 h-9 text-[#E07B0F] animate-spin mx-auto" />
        <div className="space-y-1">
          <p className="font-bold text-sm text-[#172B29]">{statusText}</p>
          <p className="text-xs text-[#476264]">{progress}% completed</p>
        </div>
        <div className="w-full h-2.5 rounded-full bg-[#EEF3E8] overflow-hidden">
          <div
            className="h-full bg-[#0E4F52] transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {error && (
        <div className="space-y-2">
          <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
          <div className="flex gap-2">
            <SecondaryButton onClick={onBackToIdUpload}>Retake ID Photo</SecondaryButton>
            <PrimaryActionButton
              onClick={() => {
                startedRef.current = false;
                void runOcrFlow();
              }}
            >
              Retry OCR
            </PrimaryActionButton>
          </div>
        </div>
      )}
    </ShellCard>
  );
};

/** Step 5: Student Review & Confirmation of OCR Fields + Duplicate Prevention */
export const ProfileConfirmationScreen: React.FC<{
  draft: VerificationFlowDraft;
  onApprovedOrSubmitted: (nextScreen: ScreenId) => void;
  onBackToIdUpload: () => void;
  onOpenAdmin?: () => void;
}> = ({ draft, onApprovedOrSubmitted, onBackToIdUpload, onOpenAdmin }) => {
  const { user, profile, studentVerification, isAdmin, refreshAll, signOut } = useAuth();
  const initialFields: Partial<ExtractedMguFields> =
    draft.ocrResult?.fields ?? studentVerification?.extracted_fields ?? {};

  const [fullName, setFullName] = useState(
    initialFields.full_name || profile?.full_name || profile?.display_name || "",
  );
  const [universityName, setUniversityName] = useState(
    initialFields.university_name || profile?.student_school || MGU_UNIVERSITY_FULL,
  );
  const [admissionNumber, setAdmissionNumber] = useState(
    initialFields.admission_number || profile?.admission_number_display || "",
  );
  const [department, setDepartment] = useState(
    initialFields.department || profile?.department || "",
  );
  const [dateOfBirth, setDateOfBirth] = useState(
    initialFields.date_of_birth || profile?.date_of_birth || "",
  );
  const [idValidityPeriod, setIdValidityPeriod] = useState(
    initialFields.id_validity_period || "",
  );
  const [yearOfStudy, setYearOfStudy] = useState(profile?.year_of_study || "2nd Year");
  const [bio, setBio] = useState(profile?.bio || "");
  const [lookingFor, setLookingFor] = useState<string[]>(
    profile?.looking_for?.length ? profile.looking_for : ["Study Buddy", "Projects"],
  );
  const [confirmedAccurate, setConfirmedAccurate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState(false);

  const ocrWarnings = draft.ocrResult?.warnings ?? studentVerification?.ocr_warnings ?? [];
  const validityCheck = isExpiredValidity(idValidityPeriod);

  const toggleLookingFor = (item: string) => {
    setLookingFor((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  };

  const handleConfirm = async () => {
    if (!user) return;
    setError(null);
    setDuplicateConflict(false);

    if (!fullName.trim() || !admissionNumber.trim() || !department.trim() || !dateOfBirth.trim()) {
      setError("Full name, MGU admission number, department, and date of birth are required.");
      return;
    }
    if (!isAtLeast18(dateOfBirth)) {
      setError("You must be at least 18 years old to join duora.");
      return;
    }
    if (normalizeAdmissionNumber(admissionNumber).length < 5) {
      setError("Enter a valid MGU admission / register number (at least 5 characters).");
      return;
    }
    if (!confirmedAccurate) {
      setError("Please tick the confirmation box verifying your corrected details match your MGU ID.");
      return;
    }

    setSaving(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc("confirm_student_profile", {
        p_full_name: fullName.trim(),
        p_university_name: universityName.trim() || MGU_UNIVERSITY_FULL,
        p_admission_number: admissionNumber.trim(),
        p_department: department.trim(),
        p_date_of_birth: dateOfBirth.trim(),
        p_id_validity_period: idValidityPeriod.trim(),
        p_year_of_study: yearOfStudy,
        p_bio: bio.trim(),
        p_looking_for: lookingFor.length > 0 ? lookingFor : ["Study Buddy"],
      });

      if (rpcErr) {
        if (
          rpcErr.message.includes("duplicate_admission_number") ||
          rpcErr.message.includes("already registered with another active duora account") ||
          rpcErr.message.includes("unique")
        ) {
          setDuplicateConflict(true);
          setError(
            "An active duora student account is already registered under this MGU admission number. Duplicate admission numbers are blocked.",
          );
          return;
        }
        throw rpcErr;
      }

      const nextState = (data as { state?: string } | null)?.state ?? "manual_review";
      if (nextState === "approved") {
        await triggerEvidenceCleanup(user.id);
      }

      await refreshAll();
      onApprovedOrSubmitted("profile_photo_setup");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save confirmed profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ShellCard
      stepLabel="Step 5 of 7 · Confirm Profile"
      title="Review & confirm your ID details"
      subtitle="Correct any OCR mistakes before saving. OCR only helps fill fields and does not certify official MGU enrollment."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      {ocrWarnings.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-1">
          <div className="font-bold flex items-center gap-1.5 text-[#C96C0B]">
            <AlertCircle className="w-4 h-4" /> Fields needing your review:
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
            {ocrWarnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {validityCheck.expired && (
        <div className="rounded-2xl bg-[#EEF3E8] border border-[#0E4F52]/30 p-3 text-xs text-[#0E4F52] flex items-start gap-2">
          <Clock className="w-4 h-4 text-[#E07B0F] shrink-0 mt-0.5" />
          <span>
            Note: Your printed ID validity date ({idValidityPeriod}) appears in the past. duora
            stores this date cleanly and will never automatically reject your application solely for
            ID expiry.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="sm:col-span-2">
          <label className="block font-bold mb-1">Full Name (as on MGU ID)</label>
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full student name"
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="block font-bold mb-1">University</label>
          <input
            type="text"
            value={universityName}
            onChange={(e) => setUniversityName(e.target.value)}
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="block font-bold mb-1">MGU Admission / Register No.</label>
          <input
            type="text"
            value={admissionNumber}
            onChange={(e) => setAdmissionNumber(e.target.value)}
            placeholder="e.g. MGU24SCS019"
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm font-mono uppercase"
          />
        </div>

        <div>
          <label className="block font-bold mb-1">Department / School</label>
          <input
            list="mgu-department-options"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="Select or type department"
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
          />
          <datalist id="mgu-department-options">
            {DEPARTMENT_OPTIONS.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="block font-bold mb-1">Date of Birth (18+)</label>
          <input
            type="date"
            value={dateOfBirth}
            onChange={(e) => setDateOfBirth(e.target.value)}
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="block font-bold mb-1">ID Validity Period</label>
          <input
            type="text"
            value={idValidityPeriod}
            onChange={(e) => setIdValidityPeriod(e.target.value)}
            placeholder="e.g. 2024-2027 or 31/05/2027"
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="block font-bold mb-1">Current Year of Study</label>
          <select
            value={yearOfStudy}
            onChange={(e) => setYearOfStudy(e.target.value)}
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
          >
            {YEAR_OPTIONS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block font-bold mb-1">Looking for on Campus</label>
          <div className="flex flex-wrap gap-1.5">
            {LOOKING_FOR_OPTIONS.map((opt) => {
              const selected = lookingFor.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleLookingFor(opt)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold border transition cursor-pointer ${
                    selected
                      ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                      : "bg-white text-[#172B29] border-[#D2DDD1]"
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>

        <div className="sm:col-span-2">
          <label className="block font-bold mb-1">Short Campus Bio</label>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="What projects, clubs, or study groups are you excited about?"
            className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3.5 py-2 text-sm resize-none"
          />
        </div>
      </div>

      <label className="flex items-start gap-2.5 text-xs text-[#172B29] cursor-pointer">
        <input
          type="checkbox"
          checked={confirmedAccurate}
          onChange={(e) => setConfirmedAccurate(e.target.checked)}
          className="mt-0.5 w-4 h-4 accent-[#0E4F52]"
        />
        <span>
          I confirm these details accurately match my physical Mahatma Gandhi University ID card.
        </span>
      </label>

      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-800 space-y-1.5">
          <p className="font-bold">{error}</p>
          {duplicateConflict && (
            <p className="text-[11px] text-red-700">
              For student privacy, existing owner details are never disclosed. If you switched Google
              accounts and need account recovery, contact central duora support with your physical
              MGU ID.
            </p>
          )}
        </div>
      )}

      <div className="flex gap-2.5">
        <SecondaryButton onClick={onBackToIdUpload}>Retake ID</SecondaryButton>
        <PrimaryActionButton onClick={handleConfirm} disabled={saving}>
          {saving ? "Confirming & Checking..." : "Confirm & Add Photo"}
        </PrimaryActionButton>
      </div>
    </ShellCard>
  );
};

/** Compulsory 1-Photo Profile Setup right after verification (simple portrait card UX) */
export const ProfilePhotoSetupScreen: React.FC<{
  onNext: () => void;
  onOpenAdmin?: () => void;
}> = ({ onNext, onOpenAdmin }) => {
  const { user, profile, photos, isAdmin, refreshAll, signOut } = useAuth();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const resizeAndUploadPortrait = async (source: File | Blob) => {
    if (!user) return;
    setError(null);
    setUploading(true);
    let tempUrl: string | null = null;
    try {
      tempUrl = URL.createObjectURL(source);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not read selected image"));
        el.src = tempUrl!;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 800;
      const ctx = canvas.getContext("2d");
      let uploadBlob: Blob = source;

      if (ctx) {
        const srcRatio = img.width / Math.max(1, img.height);
        const dstRatio = 600 / 800;
        let sw = img.width;
        let sh = img.height;
        if (srcRatio > dstRatio) {
          sw = img.height * dstRatio;
        } else {
          sh = img.width / dstRatio;
        }
        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 600, 800);
        const jpeg = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, "image/jpeg", 0.9),
        );
        if (jpeg) uploadBlob = jpeg;
      }

      const path = `${user.id}/${crypto.randomUUID()}.jpg`;
      const { error: upErr } = await supabase.storage
        .from("profile-photos")
        .upload(path, uploadBlob, { upsert: true, contentType: "image/jpeg" });
      if (upErr) throw upErr;

      const { data: urlData } = supabase.storage.from("profile-photos").getPublicUrl(path);
      const { error: rowErr } = await supabase.from("profile_photos").insert({
        user_id: user.id,
        storage_path: path,
        public_url: urlData.publicUrl,
        position: photos.length,
        is_primary: photos.length === 0,
      });
      if (rowErr) throw rowErr;

      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload profile photo.");
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      setUploading(false);
    }
  };

  const openSelfieCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setError("Camera access unavailable. Choose a photo from your device instead.");
    }
  };

  const captureCameraPhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth || 600;
    canvas.height = videoRef.current.videoHeight || 800;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        stopCamera();
        if (blob) void resizeAndUploadPortrait(blob);
      },
      "image/jpeg",
      0.92,
    );
  };

  const handleRemovePhoto = async (photoId: string, storagePath?: string) => {
    if (!user) return;
    if (photos.length <= 1) {
      setError("1 photo of yourself is required. Add another photo before replacing this one.");
      return;
    }
    setUploading(true);
    setError(null);
    if (storagePath) {
      await supabase.storage.from("profile-photos").remove([storagePath]);
    }
    await supabase.from("profile_photos").delete().eq("id", photoId).eq("user_id", user.id);
    await refreshAll();
    setUploading(false);
  };

  const primaryPhoto = photos[0] ?? null;

  return (
    <ShellCard
      stepLabel="Profile Photo · 1 Required"
      title="Add a photo of yourself"
      subtitle="1 clear portrait is compulsory for new duora members so campus classmates know who is reaching out. Your ID & verification selfie stay private."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      {cameraOpen ? (
        <div className="rounded-3xl overflow-hidden border-2 border-[#0E4F52] bg-[#0A2426] p-3 space-y-3">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full max-w-[280px] mx-auto aspect-[3/4] object-cover rounded-2xl scale-x-[-1]"
          />
          <div className="flex gap-2">
            <SecondaryButton onClick={stopCamera} className="!border-white !text-white">
              Cancel
            </SecondaryButton>
            <PrimaryActionButton onClick={captureCameraPhoto}>Capture Photo</PrimaryActionButton>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Primary Campus Card Preview */}
          <div className="max-w-[270px] mx-auto">
            {primaryPhoto ? (
              <div className="relative aspect-[3/4] rounded-3xl overflow-hidden border-2 border-[#0E4F52] bg-white shadow-md">
                <img
                  src={primaryPhoto.public_url}
                  alt={profile?.display_name ?? "Your duora portrait"}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0A2426]/90 via-[#0A2426]/45 to-transparent p-4 text-white">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-extrabold text-lg">
                      {profile?.display_name || "You"}
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-[#E07B0F]" />
                  </div>
                  <p className="text-[11px] text-white/85 truncate">
                    {[profile?.year_of_study, profile?.department].filter(Boolean).join(" · ") ||
                      MGU_UNIVERSITY_FULL}
                  </p>
                </div>
                <span className="absolute top-3 left-3 rounded-full bg-[#E07B0F] text-white px-2.5 py-0.5 text-[10px] font-bold shadow-xs">
                  Primary Photo
                </span>
              </div>
            ) : (
              <div className="aspect-[3/4] rounded-3xl border-2 border-dashed border-[#0E4F52]/40 bg-white p-5 flex flex-col items-center justify-center text-center space-y-3">
                <div className="w-14 h-14 rounded-full bg-[#EEF3E8] flex items-center justify-center">
                  <Camera className="w-7 h-7 text-[#0E4F52]" />
                </div>
                <div className="space-y-1">
                  <p className="font-display font-bold text-sm text-[#172B29]">
                    Upload your first photo
                  </p>
                  <p className="text-[11px] text-[#476264] leading-relaxed">
                    Clear face, good lighting. One photo is compulsory before discovering campus peers.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Simple 2-Button Add / Take Photo Controls */}
          {photos.length < 6 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={uploading}
                onClick={openSelfieCamera}
                className="rounded-full border border-[#0E4F52] bg-white px-4 py-2.5 text-xs font-bold text-[#0E4F52] hover:bg-[#0E4F52]/5 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-4 h-4 text-[#E07B0F]" />
                {photos.length === 0 ? "Take a Photo" : "Take Extra Photo"}
              </button>
              <label className="rounded-full border border-[#0E4F52] bg-white px-4 py-2.5 text-xs font-bold text-[#0E4F52] hover:bg-[#0E4F52]/5 inline-flex items-center justify-center gap-2 cursor-pointer">
                <Upload className="w-4 h-4 text-[#0E4F52]" />
                {uploading
                  ? "Uploading..."
                  : photos.length === 0
                    ? "Choose Photo from Device"
                    : "Add Another Photo"}
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void resizeAndUploadPortrait(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          )}

          {/* Optional Multi-Photo Strip (only shown once at least 1 photo exists) */}
          {photos.length > 0 && (
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {photos.map((ph, idx) => (
                <div
                  key={ph.id}
                  className="relative w-14 h-16 rounded-xl overflow-hidden border border-[#D2DDD1] bg-white"
                >
                  <img
                    src={ph.public_url}
                    alt={`Uploaded portrait ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  {photos.length > 1 && (
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => handleRemovePhoto(ph.id, ph.storage_path)}
                      aria-label="Remove photo"
                      className="absolute top-0.5 right-0.5 rounded-full bg-black/65 text-white p-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700 font-medium">
          {error}
        </div>
      )}

      <div className="space-y-1.5 pt-1">
        <PrimaryActionButton
          onClick={onNext}
          disabled={photos.length === 0 || uploading}
        >
          {uploading
            ? "Uploading Photo..."
            : photos.length === 0
              ? "Add 1 Photo to Continue"
              : profile?.identity_verification_state === "approved"
                ? "Save Photo & Enter duora"
                : "Save Photo & Continue"}
        </PrimaryActionButton>
        {photos.length === 0 && (
          <p className="text-[11px] text-center text-[#476264]">
            Required: 1 photo of yourself cannot be skipped.
          </p>
        )}
      </div>
    </ShellCard>
  );
};

/** Step 6: Interests, Hobbies & Preferred Activities (Skippable with Friendly Reminders Later) */
export const InterestsAndHobbiesScreen: React.FC<{
  setDraft: React.Dispatch<React.SetStateAction<VerificationFlowDraft>>;
  onNext: () => void;
  onOpenAdmin?: () => void;
}> = ({ setDraft, onNext, onOpenAdmin }) => {
  const { user, profile, allInterests, userInterests, isAdmin, refreshAll, signOut } = useAuth();
  const [selectedInterestIds, setSelectedInterestIds] = useState<string[]>(
    userInterests.map((i) => i.id),
  );
  const [hobbies, setHobbies] = useState<string[]>(profile?.hobbies ?? []);
  const [activities, setActivities] = useState<string[]>(profile?.preferred_activities ?? []);
  const [saving, setSaving] = useState(false);

  const toggleItem = (_list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, val: string) => {
    setList((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));
  };

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await supabase
        .from("profiles")
        .update({ hobbies, preferred_activities: activities })
        .eq("id", user.id);

      await supabase.from("user_interests").delete().eq("user_id", user.id);
      if (selectedInterestIds.length > 0) {
        await supabase.from("user_interests").insert(
          selectedInterestIds.map((interestId, idx) => ({
            user_id: user.id,
            interest_id: interestId,
            is_favorite: idx < 2,
          })),
        );
      }

      setDraft((d) => ({ ...d, skippedInterests: false }));
      await refreshAll();
      onNext();
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = () => {
    setDraft((d) => ({ ...d, skippedInterests: true }));
    onNext();
  };

  return (
    <ShellCard
      stepLabel="Step 6 of 7 · Campus Life"
      title="Interests, hobbies & activities"
      subtitle="Share what you enjoy outside lectures so duora suggests compatible MGU peers. You can skip this for now."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <span className="text-xs font-bold text-[#0E4F52] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#E07B0F]" /> Interests
          </span>
          <div className="flex flex-wrap gap-1.5">
            {allInterests.slice(0, 18).map((item) => {
              const active = selectedInterestIds.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(selectedInterestIds, setSelectedInterestIds, item.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                      : "bg-white text-[#172B29] border-[#D2DDD1]"
                  }`}
                >
                  {item.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-bold text-[#0E4F52]">Hobbies</span>
          <div className="flex flex-wrap gap-1.5">
            {HOBBY_OPTIONS.map((hobby) => {
              const active = hobbies.includes(hobby);
              return (
                <button
                  key={hobby}
                  type="button"
                  onClick={() => toggleItem(hobbies, setHobbies, hobby)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                      : "bg-white text-[#172B29] border-[#D2DDD1]"
                  }`}
                >
                  {hobby}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs font-bold text-[#0E4F52]">Preferred Campus Activities</span>
          <div className="flex flex-wrap gap-1.5">
            {PREFERRED_ACTIVITY_OPTIONS.map((act) => {
              const active = activities.includes(act);
              return (
                <button
                  key={act}
                  type="button"
                  onClick={() => toggleItem(activities, setActivities, act)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                      : "bg-white text-[#172B29] border-[#D2DDD1]"
                  }`}
                >
                  {act}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex gap-2.5 pt-2">
        <SecondaryButton onClick={handleSkip}>Skip for now</SecondaryButton>
        <PrimaryActionButton onClick={handleSave} disabled={saving}>
          {saving ? "Saving..." : "Save & Check Verification Status"}
        </PrimaryActionButton>
      </div>
    </ShellCard>
  );
};

/** Step 7: Strict Verification Status Gate (approved enters duora Home; all others gated cleanly) */
export const VerificationStatusScreen: React.FC<{
  onEnterApp: () => void;
  onStartOrRetryVerification: () => void;
  onOpenAdmin?: () => void;
}> = ({ onEnterApp, onStartOrRetryVerification, onOpenAdmin }) => {
  const { user, profile, studentVerification, isAdmin, refreshAll, signOut } = useAuth();
  const [appealNote, setAppealNote] = useState("");
  const [appealSent, setAppealSent] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const state =
    profile?.identity_verification_state ??
    studentVerification?.state ??
    "not_started";

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshAll();
    setRefreshing(false);
  };

  const handleAppeal = async () => {
    if (!user || !appealNote.trim()) return;
    await supabase.from("moderation_appeals").insert({
      user_id: user.id,
      reason: `MGU Verification Appeal: ${appealNote.trim()}`,
    });
    setAppealSent(true);
  };

  return (
    <ShellCard
      stepLabel="Step 7 of 7 · Verification Gate"
      title={
        state === "approved"
          ? "You are verified on duora"
          : state === "manual_review"
            ? "Pending central admin review"
            : state === "rejected"
              ? "Verification could not be approved"
              : state === "retry_required"
                ? "Please retry verification"
                : "Complete MGU student verification"
      }
      subtitle="Only approved MGU Kerala students can enter campus discovery, send connection requests, or chat."
      onSignOut={signOut}
      isAdmin={isAdmin}
      onOpenAdmin={onOpenAdmin}
    >
      {state === "approved" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#0E4F52]/25 p-4 flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-[#E07B0F] shrink-0" />
            <div className="text-xs space-y-1">
              <p className="font-bold text-sm text-[#0E4F52]">
                Verified MGU Student · {profile?.department || MGU_UNIVERSITY_FULL}
              </p>
              <p className="text-[#476264]">
                Temporary ID and selfie photographs have been automatically deleted for your privacy.
              </p>
            </div>
          </div>
          <PrimaryActionButton onClick={onEnterApp}>
            <HeartHandshake className="w-4 h-4 mr-1.5 inline" /> Enter duora Home
          </PrimaryActionButton>
        </div>
      )}

      {state === "manual_review" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#D2DDD1] p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-[#0E4F52]">
              <Clock className="w-4 h-4 text-[#E07B0F]" />
              <span>Central duora super admin review in progress</span>
            </div>
            <p className="text-[#476264] leading-relaxed">
              Your MGU ID card and live selfie are encrypted in private review storage so a central
              duora administrator can confirm them. Your images will be deleted automatically as soon
              as a final decision is made (or after 14 days maximum).
            </p>
            {studentVerification?.failure_reason && (
              <p className="text-[11px] font-medium text-[#C96C0B]">
                Review trigger: {studentVerification.failure_reason}
              </p>
            )}
          </div>
          <SecondaryButton onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw className={`w-4 h-4 mr-1.5 inline ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Checking status..." : "Check Verification Status"}
          </SecondaryButton>
        </div>
      )}

      {state === "rejected" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs text-red-900 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-red-600" /> Verification Rejected
            </div>
            <p>{studentVerification?.admin_notes || studentVerification?.failure_reason || "Your MGU student identity submission did not meet verification requirements."}</p>
            <p className="text-[11px] text-red-700">
              All temporary ID and selfie photographs have been deleted.
            </p>
          </div>

          {!appealSent ? (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#172B29]">
                Submit an appeal or recovery inquiry to central duora support
              </label>
              <textarea
                rows={2}
                value={appealNote}
                onChange={(e) => setAppealNote(e.target.value)}
                placeholder="Explain your MGU enrollment or correction details..."
                className="w-full rounded-xl border border-[#D2DDD1] bg-white px-3 py-2 text-xs"
              />
              <PrimaryActionButton onClick={handleAppeal} disabled={!appealNote.trim()}>
                Send Appeal to Super Admin
              </PrimaryActionButton>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-[#0E4F52]/30 p-3 text-xs font-semibold text-[#0E4F52]">
              Appeal submitted. Central duora administrators will review your note.
            </div>
          )}
        </div>
      )}

      {state !== "approved" && state !== "manual_review" && state !== "rejected" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#D2DDD1] p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-[#0E4F52]">
              <FileCheck2 className="w-4 h-4 text-[#E07B0F]" />
              <span>Current State: {state.replace(/_/g, " ")}</span>
            </div>
            {studentVerification?.failure_reason && (
              <p className="text-red-700">{studentVerification.failure_reason}</p>
            )}
            <p className="text-[#476264]">
              Complete MGU ID card upload, live camera liveness verification, and profile confirmation
              to unlock campus connections.
            </p>
          </div>
          <PrimaryActionButton onClick={onStartOrRetryVerification}>
            <ShieldCheck className="w-4 h-4 mr-1.5 inline" />
            {state === "retry_required" ? "Retry Verification" : "Start MGU ID Verification"}
          </PrimaryActionButton>
        </div>
      )}
    </ShellCard>
  );
};
