import type { GlobalMessageItem } from "../types/duora";

export const GLOBAL_CHAT_MAX_CHARS = 1000;

export const GLOBAL_SUGGESTED_EMOJIS = ["❤️", "😂", "🔥", "👍", "👏", "😮", "😢"] as const;

export const GLOBAL_REPORT_REASONS = [
  "Spam",
  "Harassment",
  "Hate speech",
  "Inappropriate content",
  "Bullying",
  "Other",
] as const;

export const MUTE_DURATION_PRESETS: Array<{ label: string; minutes: number }> = [
  { label: "1 hour", minutes: 60 },
  { label: "6 hours", minutes: 360 },
  { label: "12 hours", minutes: 720 },
  { label: "24 hours", minutes: 1440 },
  { label: "3 days", minutes: 4320 },
  { label: "7 days", minutes: 10080 },
];

export const ALLOWED_ANNOUNCEMENT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const MAX_ANNOUNCEMENT_IMAGE_BYTES = 5 * 1024 * 1024;

/** Format compact relative timestamp (e.g. "just now", "4m", "3h", "23h"). */
export function formatRelativeTimestamp(iso: string, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

/** Format remaining mute/expiry duration clearly. */
export function formatDurationRemaining(expiresIso: string, nowMs = Date.now()): string {
  const diffMs = new Date(expiresIso).getTime() - nowMs;
  if (diffMs <= 0) return "Expired";
  const totalMins = Math.ceil(diffMs / 60000);
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

/** Immediately hide expired normal messages while keeping chronologically ordered unique IDs. */
export function mergeAndFilterActiveMessages(
  existing: GlobalMessageItem[],
  incoming: GlobalMessageItem[],
  nowMs = Date.now(),
): GlobalMessageItem[] {
  const map = new Map<string, GlobalMessageItem>();
  for (const m of existing) {
    if (new Date(m.expires_at).getTime() > nowMs) map.set(m.id, m);
  }
  for (const m of incoming) {
    if (new Date(m.expires_at).getTime() > nowMs) map.set(m.id, m);
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
}

/** Validate & compress admin announcement images (JPEG/PNG/WebP <= 5 MB) before upload. */
export async function compressAnnouncementImage(
  file: File,
): Promise<{ blob: Blob; contentType: string; ext: string }> {
  if (!ALLOWED_ANNOUNCEMENT_MIME_TYPES.has(file.type)) {
    throw new Error("Only JPEG, PNG, or WebP images are supported for announcements.");
  }
  if (file.size > MAX_ANNOUNCEMENT_IMAGE_BYTES) {
    throw new Error("Announcement image must be 5 MB or smaller.");
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = objectUrl!;
    });

    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { blob: file, contentType: file.type, ext: file.type.split("/")[1] || "jpg" };
    }
    ctx.drawImage(img, 0, 0, w, h);

    const outType = file.type === "image/png" ? "image/png" : "image/webp";
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, outType, 0.85));
    if (!blob) {
      return { blob: file, contentType: file.type, ext: file.type.split("/")[1] || "jpg" };
    }
    return {
      blob,
      contentType: outType,
      ext: outType === "image/png" ? "png" : "webp",
    };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

const FRIENDLY_CHAT_PATTERNS = [
  /rate limit/i,
  /muted/i,
  /already reported/i,
  /cannot exceed/i,
  /cannot be empty/i,
  /expired or deleted/i,
  /cannot participate/i,
  /not authorized/i,
  /only delete your own/i,
];

/** Sanitize raw Postgres/Supabase errors before showing them in Global Chat UI. */
export function formatGlobalChatError(raw?: string | null, fallback = "Unable to complete action right now."): string {
  const msg = (raw ?? "").trim();
  if (!msg) return fallback;
  if (FRIENDLY_CHAT_PATTERNS.some((rx) => rx.test(msg))) return msg;
  return fallback;
}
