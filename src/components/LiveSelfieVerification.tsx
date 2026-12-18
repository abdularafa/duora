import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Eye,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import {
  analyzeLiveVideoFrame,
  captureLiveSelfieAndCompare,
  ensureFaceModelsLoaded,
  extractIdCardFaceDescriptor,
  getCloudFaceSdkStatus,
  type FaceVerificationResult,
} from "../lib/faceVerification";
import { PrimaryActionButton, SecondaryButton } from "./DuoraUI";

interface LiveSelfieVerificationProps {
  idFrontFile: File | Blob | null;
  photoBox?: { x: number; y: number; w: number; h: number };
  retryCount: number;
  maxRetries: number;
  onComplete: (result: FaceVerificationResult) => Promise<void>;
  onEscalateManualReview: (reason: string) => Promise<void>;
  onBackToIdUpload: () => void;
}

export const LiveSelfieVerification: React.FC<LiveSelfieVerificationProps> = ({
  idFrontFile,
  photoBox,
  retryCount,
  maxRetries,
  onComplete,
  onEscalateManualReview,
  onBackToIdUpload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [modelsReady, setModelsReady] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [idPortraitPreview, setIdPortraitPreview] = useState<string | null>(null);
  const [idFaceMissing, setIdFaceMissing] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<{
    cloud_face_sdk_configured: boolean;
    provider: string;
  } | null>(null);

  const [faceDetected, setFaceDetected] = useState(false);
  const [multipleFaces, setMultipleFaces] = useState(false);
  const [blinkPassed, setBlinkPassed] = useState(false);
  const [turnPassed, setTurnPassed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);

  const baselineEarRef = useRef<number | null>(null);
  const baselineYawRef = useRef<number | null>(null);
  const minEarRef = useRef<number>(1);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await ensureFaceModelsLoaded();
        if (active) setModelsReady(true);
      } catch (err) {
        if (active) {
          setCameraError(err instanceof Error ? err.message : "Failed to load face verification models");
        }
      }
      const sdk = await getCloudFaceSdkStatus();
      if (active) setCloudStatus(sdk);
    })();
    return () => {
      active = false;
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!idFrontFile || !modelsReady) return;
    let active = true;
    extractIdCardFaceDescriptor(idFrontFile, photoBox).then((res) => {
      if (!active) return;
      setIdPortraitPreview(res.croppedPreviewUrl);
      setIdFaceMissing(!res.detected);
    });
    return () => {
      active = false;
    };
  }, [idFrontFile, modelsReady, photoBox]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setResultError(null);
    setBlinkPassed(false);
    setTurnPassed(false);
    baselineEarRef.current = null;
    baselineYawRef.current = null;
    minEarRef.current = 1;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 540 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        "Camera permission denied or camera unavailable. Uploaded selfies cannot be used for liveness verification.",
      );
    }
  }, []);

  useEffect(() => {
    if (!cameraActive || !modelsReady) return;
    let stopped = false;

    const timer = window.setInterval(async () => {
      if (stopped || !videoRef.current || submitting) return;
      const metrics = await analyzeLiveVideoFrame(videoRef.current);
      if (stopped) return;

      setMultipleFaces(metrics.multipleFaces);
      setFaceDetected(metrics.detected);
      if (!metrics.detected) return;

      if (baselineEarRef.current === null) {
        baselineEarRef.current = metrics.ear;
      } else if (metrics.ear > baselineEarRef.current) {
        baselineEarRef.current = baselineEarRef.current * 0.8 + metrics.ear * 0.2;
      }

      if (metrics.ear < minEarRef.current) {
        minEarRef.current = metrics.ear;
      }

      const earDrop = (baselineEarRef.current ?? metrics.ear) - metrics.ear;
      if (metrics.ear < 0.21 || earDrop >= 0.045) {
        setBlinkPassed(true);
      }

      if (baselineYawRef.current === null) {
        baselineYawRef.current = metrics.yawRatio;
      } else if (Math.abs(metrics.yawRatio - baselineYawRef.current) >= 0.13) {
        setTurnPassed(true);
      }
    }, 280);

    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [cameraActive, modelsReady, submitting]);

  const livenessReady = faceDetected && blinkPassed && turnPassed;
  const remainingAttempts = Math.max(0, maxRetries - retryCount);

  const handleCaptureAndVerify = async () => {
    if (!videoRef.current || !idFrontFile) return;
    setSubmitting(true);
    setResultError(null);
    try {
      const result = await captureLiveSelfieAndCompare({
        videoEl: videoRef.current,
        idFile: idFrontFile,
        photoBox,
        livenessPassed: blinkPassed && turnPassed,
      });

      if (result.faceResult !== "passed") {
        setResultError(
          result.failureReason ??
            "Face matching confidence was low. Please move into brighter light and try again.",
        );
      }
      stopCamera();
      await onComplete(result);
    } catch (err) {
      setResultError(err instanceof Error ? err.message : "Live selfie capture failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Privacy & Live-Only Notice */}
      <div className="rounded-2xl bg-[#EEF3E8] border border-[#0E4F52]/20 p-3.5 text-xs text-[#172B29] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-[#0E4F52] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#E07B0F]" />
            Live camera capture only
          </span>
          <span className="text-[11px] font-semibold text-[#476264]">
            Attempts left: {remainingAttempts}/{maxRetries}
          </span>
        </div>
        <p className="text-[11px] text-[#476264] leading-relaxed">
          Pre-recorded photos or uploaded selfies are blocked. Look at your camera, blink naturally,
          and turn your head slightly to verify liveness against your MGU ID photo.
        </p>
        {cloudStatus && (
          <p className="text-[11px] font-medium text-[#0E4F52]">
            Active face engine:{" "}
            {cloudStatus.cloud_face_sdk_configured
              ? "AWS Rekognition Cloud + Local Liveness"
              : "On-device neural 128-D embeddings (@vladmandic/face-api) + Admin Escalation"}
          </p>
        )}
      </div>

      {/* Extracted ID Portrait Preview */}
      <div className="flex items-center gap-3 rounded-2xl border border-[#D2DDD1] bg-white p-3">
        <div className="w-14 h-14 rounded-xl bg-[#EEF3E8] border border-[#D2DDD1] overflow-hidden shrink-0 flex items-center justify-center">
          {idPortraitPreview ? (
            <img
              src={idPortraitPreview}
              alt="MGU ID face crop"
              className="w-full h-full object-cover"
            />
          ) : (
            <UserCheck className="w-6 h-6 text-[#0E4F52]/60" />
          )}
        </div>
        <div className="flex-1 min-w-0 text-xs">
          <p className="font-bold text-[#172B29]">
            {idFaceMissing ? "ID portrait not clearly detected" : "ID portrait ready for comparison"}
          </p>
          <p className="text-[11px] text-[#476264]">
            {idFaceMissing
              ? "You can retake a sharper MGU ID photo or continue to capture a selfie for admin review."
              : "Face descriptors are computed transiently in memory and never stored."}
          </p>
        </div>
        {idFaceMissing && (
          <button
            type="button"
            onClick={onBackToIdUpload}
            className="shrink-0 text-[11px] font-bold text-[#0E4F52] underline cursor-pointer"
          >
            Retake ID
          </button>
        )}
      </div>

      {/* Live Camera Viewport */}
      <div className="relative rounded-3xl overflow-hidden border-2 border-[#0E4F52] bg-[#0A2426] aspect-[4/3] flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover scale-x-[-1] ${cameraActive ? "block" : "hidden"}`}
        />

        {cameraActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`w-48 h-60 rounded-[999px] border-2 transition-colors ${
                livenessReady
                  ? "border-[#E07B0F] shadow-[0_0_0_9999px_rgba(14,79,82,0.35)]"
                  : faceDetected
                    ? "border-white/90 shadow-[0_0_0_9999px_rgba(14,79,82,0.45)]"
                    : "border-white/40 shadow-[0_0_0_9999px_rgba(14,79,82,0.55)]"
              }`}
            />
          </div>
        )}

        {!cameraActive && (
          <div className="p-6 text-center space-y-3 text-white">
            <div className="w-12 h-12 mx-auto rounded-full bg-white/10 flex items-center justify-center">
              <Camera className="w-6 h-6 text-[#E07B0F]" />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-sm">
                {modelsReady ? "Camera ready for live selfie" : "Loading face verification models..."}
              </p>
              <p className="text-xs text-white/80 max-w-xs mx-auto">
                Center your face inside the oval frame in even lighting without sunglasses or masks.
              </p>
            </div>
            <PrimaryActionButton
              onClick={startCamera}
              disabled={!modelsReady}
              className="!w-auto !px-5 !py-2.5"
            >
              {modelsReady ? "Enable Camera & Start Liveness" : "Loading Neural Models..."}
            </PrimaryActionButton>
          </div>
        )}
      </div>

      {/* Live Challenge Progress Checklist */}
      {cameraActive && (
        <div className="grid grid-cols-3 gap-2 text-[11px]">
          {[
            { label: "Face Centered", ok: faceDetected && !multipleFaces, icon: <UserCheck className="w-3.5 h-3.5" /> },
            { label: "Natural Blink", ok: blinkPassed, icon: <Eye className="w-3.5 h-3.5" /> },
            { label: "Head Turn", ok: turnPassed, icon: <RotateCcw className="w-3.5 h-3.5" /> },
          ].map((item) => (
            <div
              key={item.label}
              className={`rounded-xl border px-2.5 py-2 flex items-center gap-1.5 font-semibold ${
                item.ok
                  ? "bg-[#0E4F52] text-white border-[#0E4F52]"
                  : "bg-white text-[#476264] border-[#D2DDD1]"
              }`}
            >
              {item.ok ? <CheckCircle2 className="w-3.5 h-3.5 text-[#E07B0F] shrink-0" /> : item.icon}
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>
      )}

      {multipleFaces && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[#E07B0F] shrink-0" />
          <span>Multiple faces detected in frame. Ensure only you appear in the camera view.</span>
        </div>
      )}

      {(cameraError || resultError) && (
        <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{cameraError || resultError}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {cameraError && (
              <SecondaryButton
                onClick={startCamera}
                className="!w-auto !py-1.5 !px-3 !text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5 mr-1 inline" /> Retry Camera Permission
              </SecondaryButton>
            )}
            <SecondaryButton
              onClick={() =>
                void onEscalateManualReview(
                  cameraError ||
                    resultError ||
                    "Requested manual review during live selfie verification",
                )
              }
              className="!w-auto !py-1.5 !px-3 !text-xs"
            >
              Submit for Central Admin Review
            </SecondaryButton>
          </div>
        </div>
      )}

      {cameraActive && (
        <div className="flex flex-col sm:flex-row gap-2.5">
          <SecondaryButton
            onClick={() => {
              stopCamera();
              void startCamera();
            }}
          >
            Restart Liveness Check
          </SecondaryButton>
          <PrimaryActionButton
            onClick={handleCaptureAndVerify}
            disabled={!livenessReady || submitting || !idFrontFile}
          >
            {submitting
              ? "Comparing Face & Saving..."
              : livenessReady
                ? "Capture Verified Live Selfie"
                : "Complete Blink & Head Turn First"}
          </PrimaryActionButton>
        </div>
      )}
    </div>
  );
};
