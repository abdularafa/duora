import type { DiscoveryCandidate, MatchRecord, Preferences, Profile } from "../types/duora";

export interface RankingWeights {
  mutual_preferences: number;
  shared_interests: number;
  distance: number;
  relationship_intentions: number;
  profile_completeness: number;
  recent_activity: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  mutual_preferences: 30,
  shared_interests: 20,
  distance: 20,
  relationship_intentions: 15,
  profile_completeness: 10,
  recent_activity: 5,
};

/** Calculate exact age in full years from YYYY-MM-DD DOB. */
export function calculateAge(dobIso: string, referenceDate = new Date()): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso);
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  let age = referenceDate.getFullYear() - year;
  const mDiff = referenceDate.getMonth() - month;
  if (mDiff < 0 || (mDiff === 0 && referenceDate.getDate() < day)) {
    age--;
  }
  return age;
}

export function isAtLeast18(dobIso: string, referenceDate = new Date()): boolean {
  return calculateAge(dobIso, referenceDate) >= 18;
}

/** Haversine approximate distance in whole kilometers (minimum 1 km). */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(1, Math.round(R * c));
}

/** Profile completion percentage (0-100) matching DUORA profile completeness signal. */
export function computeProfileCompleteness(
  profile: Partial<Profile> | null,
  photoCount: number,
  interestCount: number
): number {
  if (!profile) return 0;
  let score = 0;
  if (profile.display_name) score += 10;
  if (photoCount >= 1) score += 15;
  if (photoCount >= 3) score += 10;
  if (profile.bio && profile.bio.trim().length >= 10) score += 15;
  if (profile.occupation || profile.education) score += 10;
  if (interestCount >= 3) score += 15;
  if (Array.isArray(profile.prompts) && profile.prompts.length >= 1) score += 15;
  if (profile.verification_status === "photo_verified" || profile.verification_status === "id_verified") {
    score += 10;
  }
  return Math.min(100, score);
}

/** Client-side verification / ranking parity helper mirroring DB hard filters & scoring. */
export function passesHardFilters(params: {
  viewerAge: number;
  viewerGender: string;
  viewerPrefs: Pick<
    Preferences,
    "min_age" | "max_age" | "age_dealbreaker" | "max_distance" | "distance_dealbreaker" | "gender_preferences" | "verified_only"
  >;
  candidate: Pick<
    DiscoveryCandidate,
    "id" | "age" | "gender" | "distance_km" | "verification_status" | "active_mode"
  >;
  candidateGenderPrefs: string[];
  blockedIds: Set<string>;
  excludedIds: Set<string>;
  activeMode: string;
}): boolean {
  const { viewerGender, viewerPrefs, candidate, candidateGenderPrefs, blockedIds, excludedIds, activeMode } = params;
  if (candidate.age < 18) return false;
  if (blockedIds.has(candidate.id) || excludedIds.has(candidate.id)) return false;
  if (candidate.active_mode !== activeMode) return false;
  if (viewerPrefs.gender_preferences.length > 0 && !viewerPrefs.gender_preferences.includes(candidate.gender)) {
    return false;
  }
  if (candidateGenderPrefs.length > 0 && !candidateGenderPrefs.includes(viewerGender)) {
    return false;
  }
  const minAge = viewerPrefs.age_dealbreaker ? viewerPrefs.min_age : Math.max(18, viewerPrefs.min_age - 2);
  const maxAge = viewerPrefs.age_dealbreaker ? viewerPrefs.max_age : Math.min(99, viewerPrefs.max_age + 2);
  if (candidate.age < minAge || candidate.age > maxAge) return false;

  if (viewerPrefs.verified_only && !["photo_verified", "id_verified"].includes(candidate.verification_status)) {
    return false;
  }
  if (typeof candidate.distance_km === "number") {
    const maxDist = viewerPrefs.distance_dealbreaker
      ? viewerPrefs.max_distance
      : Math.min(500, viewerPrefs.max_distance + 25);
    if (candidate.distance_km > maxDist) return false;
  }
  return true;
}

export function formatRemainingTime(expiresAtIso: string | null, nowMs = Date.now()): {
  expired: boolean;
  label: string;
  urgent: boolean;
  msLeft: number;
} {
  if (!expiresAtIso) {
    return { expired: false, label: "Active", urgent: false, msLeft: Infinity };
  }
  const msLeft = new Date(expiresAtIso).getTime() - nowMs;
  if (msLeft <= 0) {
    return { expired: true, label: "Expired", urgent: true, msLeft: 0 };
  }
  const totalMinutes = Math.floor(msLeft / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    expired: false,
    label: hours > 0 ? `${hours}h ${minutes}m left` : `${minutes}m left`,
    urgent: hours < 4,
    msLeft,
  };
}

export function canUserSendFirstMessage(
  match: MatchRecord,
  currentUserId: string,
  nowMs = Date.now()
): {
  allowed: boolean;
  reason?: string;
} {
  if (match.status === "expired" || match.status === "unmatched") {
    return { allowed: false, reason: "This match is no longer active." };
  }
  if (match.expires_at && new Date(match.expires_at).getTime() <= nowMs) {
    return { allowed: false, reason: "Match timer expired." };
  }
  if (
    match.status === "awaiting_first_move" &&
    match.first_mover_id &&
    match.first_mover_id !== currentUserId
  ) {
    return {
      allowed: false,
      reason: `Waiting for ${match.peer?.display_name ?? "your match"} to make the first move.`,
    };
  }
  return { allowed: true };
}

export function formatPrice(cents: number, currency = "USD"): string {
  if (cents === 0) return "Free";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(cents / 100);
}

/** Client-side safety nudge mirroring Bumble's review-before-send check. */
export function checkMessageRespectfulness(text: string): {
  flagged: boolean;
  reason?: string;
} {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return { flagged: false };

  const abuseTerms = ["idiot", "stupid", "ugly", "kill yourself", "loser", "shut up"];
  if (abuseTerms.some((term) => normalized.includes(term))) {
    return {
      flagged: true,
      reason: "This message may come across as disrespectful. Please keep DUORA kind and welcoming.",
    };
  }

  if (/(whatsapp\.com|t\.me\/|cashapp|venmo|paypal\.me|crypto wallet)/i.test(normalized)) {
    return {
      flagged: true,
      reason: "Reminder: avoid sharing payment links or moving off-app until you feel comfortable.",
    };
  }

  return { flagged: false };
}

/** Compute Snooze expiration timestamp from duration preset. */
export function computeSnoozeUntil(
  preset: "24h" | "72h" | "1w" | "indefinite",
  nowMs = Date.now()
): string | null {
  if (preset === "24h") return new Date(nowMs + 24 * 3600_000).toISOString();
  if (preset === "72h") return new Date(nowMs + 72 * 3600_000).toISOString();
  if (preset === "1w") return new Date(nowMs + 7 * 24 * 3600_000).toISOString();
  return new Date(nowMs + 365 * 24 * 3600_000).toISOString();
}

/** Normalize MGU admission numbers into uppercase alphanumeric form for duplicate checks. */
export function normalizeAdmissionNumber(raw: string | null | undefined): string {
  return String(raw ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Detect whether an extracted ID validity string ends in the past (stored cleanly; never auto-rejected). */
export function isExpiredValidity(
  validityText: string | null | undefined,
  referenceDate = new Date(),
): { expired: boolean; endIso: string | null } {
  const clean = String(validityText ?? "").trim();
  if (!clean) return { expired: false, endIso: null };

  const dmyMatches = Array.from(clean.matchAll(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/g));
  const ymdMatches = Array.from(clean.matchAll(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/g));
  const yearRangeMatches = Array.from(clean.matchAll(/\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b/g));

  let parsedEnd: Date | null = null;
  if (ymdMatches.length > 0) {
    const last = ymdMatches[ymdMatches.length - 1];
    parsedEnd = new Date(Number(last[1]), Number(last[2]) - 1, Number(last[3]));
  } else if (dmyMatches.length > 0) {
    const last = dmyMatches[dmyMatches.length - 1];
    const yr = last[3].length === 2 ? 2000 + Number(last[3]) : Number(last[3]);
    parsedEnd = new Date(yr, Number(last[2]) - 1, Number(last[1]));
  } else if (yearRangeMatches.length > 0) {
    const last = yearRangeMatches[yearRangeMatches.length - 1];
    const yr = last[2].length === 2 ? Number(last[1].slice(0, 2) + last[2]) : Number(last[2]);
    parsedEnd = new Date(yr, 5, 30);
  }

  if (!parsedEnd || Number.isNaN(parsedEnd.getTime())) {
    return { expired: false, endIso: null };
  }

  const endIso = `${parsedEnd.getFullYear()}-${String(parsedEnd.getMonth() + 1).padStart(2, "0")}-${String(
    parsedEnd.getDate(),
  ).padStart(2, "0")}`;
  const refDay = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  return { expired: parsedEnd.getTime() < refDay.getTime(), endIso };
}
