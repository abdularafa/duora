import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Camera,
  Check,
  Copy,
  Download,
  GraduationCap,
  Handshake,
  QrCode,
  ScanLine,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { CAMPUS_NAME } from "../lib/constants";
import { PrimaryActionButton, SecondaryButton, VerificationBadge } from "./DuoraUI";
import type { DiscoveryCandidate } from "../types/duora";

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function extractStudentIdFromQrInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const url = new URL(trimmed);
      const param = url.searchParams.get("connect");
      if (param && UUID_REGEX.test(param)) return param.match(UUID_REGEX)![0];
    }
  } catch {
    // Fall back to direct regex match
  }
  const match = trimmed.match(UUID_REGEX);
  return match ? match[0] : null;
}

interface QrLookupCandidate extends DiscoveryCandidate {
  already_connected?: boolean;
  request_pending?: boolean;
}

interface CampusQrPanelProps {
  userId: string;
  displayName: string;
  yearOfStudy?: string;
  department?: string;
  studentSchool?: string;
  onClose: () => void;
  onOpenStudentProfile?: (candidate: DiscoveryCandidate) => void;
  onConnectionChanged?: () => void;
}

export const CampusQrPanel: React.FC<CampusQrPanelProps> = ({
  userId,
  displayName,
  yearOfStudy,
  department,
  studentSchool,
  onClose,
  onOpenStudentProfile,
  onConnectionChanged,
}) => {
  const [tab, setTab] = useState<"my_qr" | "scan">("my_qr");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const [codeInput, setCodeInput] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [foundStudent, setFoundStudent] = useState<QrLookupCandidate | null>(null);
  const [requestStatusMsg, setRequestStatusMsg] = useState<string | null>(null);
  const [sendingReq, setSendingReq] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | null>(null);

  const connectUrl = `${window.location.origin}/?connect=${userId}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(connectUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0E4F52",
        light: "#FFFFFF",
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [connectUrl]);

  const stopCamera = () => {
    if (scanRafRef.current) {
      window.cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const lookupStudent = async (rawInput: string) => {
    const targetId = extractStudentIdFromQrInput(rawInput);
    if (!targetId) {
      setLookupError("Enter a valid duora Campus QR link or student code.");
      return;
    }
    setLookingUp(true);
    setLookupError(null);
    setFoundStudent(null);
    setRequestStatusMsg(null);
    const { data, error } = await supabase.rpc("get_student_by_qr", {
      p_target_id: targetId,
    });
    setLookingUp(false);
    if (error) {
      setLookupError(error.message);
      return;
    }
    setFoundStudent(data as QrLookupCandidate);
  };

  const handleStartCameraScan = async () => {
    setLookupError(null);
    const BarcodeDetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => {
          detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;

    if (!navigator.mediaDevices?.getUserMedia || !BarcodeDetectorCtor) {
      setLookupError(
        "Live camera QR scanning is unavailable in this browser. Point your phone camera at your classmate's QR code or paste their connect link below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new BarcodeDetectorCtor({ formats: ["qr_code"] });
      const tick = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const hit = codes.find((c) => c.rawValue)?.rawValue;
          if (hit) {
            stopCamera();
            setCodeInput(hit);
            await lookupStudent(hit);
            return;
          }
        } catch {
          // Continue scanning frame
        }
        scanRafRef.current = window.requestAnimationFrame(() => {
          void tick();
        });
      };
      void tick();
    } catch {
      stopCamera();
      setLookupError("Camera access was denied. Paste the classmate's connect link below instead.");
    }
  };

  const handleSendQrRequest = async () => {
    if (!foundStudent || sendingReq) return;
    setSendingReq(true);
    setLookupError(null);
    const { data, error } = await supabase.rpc("record_swipe", {
      p_target_id: foundStudent.id,
      p_action: "like",
    });
    setSendingReq(false);
    if (error) {
      setLookupError(error.message);
      return;
    }
    const res = data as { matched?: boolean } | null;
    if (res?.matched) {
      setFoundStudent((prev) => (prev ? { ...prev, already_connected: true } : prev));
      setRequestStatusMsg(`Connected with ${foundStudent.display_name}! Chat is now unlocked.`);
      onConnectionChanged?.();
    } else {
      setFoundStudent((prev) => (prev ? { ...prev, request_pending: true } : prev));
      setRequestStatusMsg(
        `Connection request sent to ${foundStudent.display_name} (Pending until they accept).`
      );
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(connectUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in non-HTTPS test context
    }
  };

  return (
    <div className="rounded-3xl bg-[#0E4F52] text-white p-5 space-y-4 shadow-lg animate-duora-pop">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="w-5 h-5 text-[#E07B0F]" />
          <h3 className="font-display font-bold text-base text-white">Campus QR Connect</h3>
        </div>
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          aria-label="Close Campus QR"
          className="p-1 rounded-full hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4 text-white" />
        </button>
      </div>

      {/* Sub-tabs: My QR vs Scan / Enter */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-black/20">
        <button
          type="button"
          onClick={() => {
            stopCamera();
            setTab("my_qr");
          }}
          className={`py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
            tab === "my_qr" ? "bg-[#E07B0F] text-white" : "text-white/80 hover:text-white"
          }`}
        >
          My QR Code
        </button>
        <button
          type="button"
          onClick={() => setTab("scan")}
          className={`py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
            tab === "scan" ? "bg-[#E07B0F] text-white" : "text-white/80 hover:text-white"
          }`}
        >
          Scan or Enter Code
        </button>
      </div>

      {tab === "my_qr" ? (
        <div className="bg-[#EEF3E8] text-[#0A2426] rounded-2xl p-5 flex flex-col items-center text-center space-y-3">
          {qrDataUrl ? (
            <div className="bg-white p-3 rounded-2xl border border-[#D2DDD1] shadow-xs">
              <img
                src={qrDataUrl}
                alt={`duora Campus QR code for ${displayName}`}
                className="w-44 h-44 block"
              />
            </div>
          ) : (
            <div className="w-44 h-44 rounded-2xl bg-white border border-[#D2DDD1] flex items-center justify-center text-xs text-[#476264]">
              Generating QR...
            </div>
          )}

          <div className="space-y-0.5">
            <p className="font-display font-extrabold text-base text-[#0A2426]">{displayName}</p>
            {(yearOfStudy || department) && (
              <p className="text-xs font-medium text-[#476264]">
                {[yearOfStudy, department].filter(Boolean).join(" · ")}
              </p>
            )}
            <p className="text-[11px] font-bold text-[#0E4F52] inline-flex items-center gap-1">
              <GraduationCap className="w-3.5 h-3.5 text-[#E07B0F]" />
              {studentSchool || CAMPUS_NAME}
            </p>
          </div>

          <p className="text-[11px] text-[#476264] max-w-[260px]">
            Have a classmate scan this QR code with their phone camera to send you a connection request.
          </p>

          <div className="w-full grid grid-cols-2 gap-2 pt-1">
            <SecondaryButton onClick={handleCopy} className="!py-2 !min-h-0 !text-xs">
              <span className="inline-flex items-center justify-center gap-1.5">
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy Link"}
              </span>
            </SecondaryButton>
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={`duora-qr-${displayName.toLowerCase().replace(/\s+/g, "-")}.png`}
                className="w-full rounded-full bg-[#E07B0F] text-white font-display font-bold py-2 px-4 text-xs inline-flex items-center justify-center gap-1.5 hover:bg-[#C96C0B] transition"
              >
                <Download className="w-3.5 h-3.5" /> Save QR
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-[#EEF3E8] text-[#0A2426] rounded-2xl p-4 space-y-3">
          {cameraActive ? (
            <div className="space-y-2">
              <div className="relative rounded-2xl overflow-hidden bg-black aspect-square max-h-56 mx-auto">
                <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
              </div>
              <SecondaryButton onClick={stopCamera} className="!py-2 !min-h-0 !text-xs">
                Stop Camera
              </SecondaryButton>
            </div>
          ) : (
            <SecondaryButton onClick={handleStartCameraScan} className="!py-2.5 !min-h-0 !text-xs">
              <span className="inline-flex items-center justify-center gap-1.5">
                <Camera className="w-4 h-4" /> Scan Classmate QR with Camera
              </span>
            </SecondaryButton>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookupStudent(codeInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Paste QR link or student ID..."
              className="min-w-0 flex-1 rounded-xl border border-[#D2DDD1] bg-white px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={lookingUp || !codeInput.trim()}
              className="shrink-0 rounded-xl bg-[#0E4F52] text-white px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <ScanLine className="w-3.5 h-3.5" />
              {lookingUp ? "Finding..." : "Find"}
            </button>
          </form>

          {lookupError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {lookupError}
            </p>
          )}

          {foundStudent && (
            <div className="rounded-2xl bg-white border border-[#D2DDD1] p-3.5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-[#E3EBDC] shrink-0">
                  {foundStudent.photos?.[0]?.public_url ? (
                    <img
                      src={foundStudent.photos[0].public_url}
                      alt={foundStudent.display_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-bold text-[#0E4F52]">
                      {foundStudent.display_name.slice(0, 1)}
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-display font-bold text-sm truncate">
                      {foundStudent.display_name}
                    </span>
                    <VerificationBadge status={foundStudent.verification_status} compact />
                  </div>
                  <p className="text-xs text-[#476264] truncate">
                    {[foundStudent.year_of_study, foundStudent.department].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-[11px] font-semibold text-[#0E4F52] truncate">
                    {foundStudent.student_school}
                  </p>
                </div>
              </div>

              {requestStatusMsg && (
                <p className="text-xs font-semibold text-[#0E4F52] bg-[#EEF3E8] rounded-xl px-3 py-2">
                  {requestStatusMsg}
                </p>
              )}

              <div className="flex gap-2">
                {onOpenStudentProfile && (
                  <SecondaryButton
                    onClick={() => onOpenStudentProfile(foundStudent)}
                    className="!py-2 !min-h-0 !text-xs"
                  >
                    View Profile
                  </SecondaryButton>
                )}
                {foundStudent.already_connected ? (
                  <SecondaryButton disabled className="!py-2 !min-h-0 !text-xs">
                    Already Connected
                  </SecondaryButton>
                ) : foundStudent.request_pending ? (
                  <SecondaryButton disabled className="!py-2 !min-h-0 !text-xs">
                    Request Pending
                  </SecondaryButton>
                ) : (
                  <PrimaryActionButton
                    loading={sendingReq}
                    onClick={handleSendQrRequest}
                    className="!py-2 !min-h-0 !text-xs"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <Handshake className="w-3.5 h-3.5" /> Connect
                    </span>
                  </PrimaryActionButton>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
