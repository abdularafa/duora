import { describe, expect, it } from "vitest";
import {
  DEFAULT_RANKING_WEIGHTS,
  calculateAge,
  canUserSendFirstMessage,
  checkMessageRespectfulness,
  computeProfileCompleteness,
  computeSnoozeUntil,
  formatPrice,
  formatRemainingTime,
  haversineDistanceKm,
  isAtLeast18,
  passesHardFilters,
} from "../lib/domain";
import {
  evaluatePasswordStrength,
  generateCaptchaChallenge,
  hashSecuritySecret,
} from "../lib/security";
import type { MatchRecord } from "../types/duora";

describe("DUORA Domain Logic — Unit Tests", () => {
  it("calculates age and enforces 18+ eligibility accurately", () => {
    const ref = new Date("2026-06-15T00:00:00Z");
    expect(calculateAge("2008-06-15", ref)).toBe(18);
    expect(isAtLeast18("2008-06-15", ref)).toBe(true);
    expect(calculateAge("2008-06-16", ref)).toBe(17);
    expect(isAtLeast18("2008-06-16", ref)).toBe(false);
    expect(calculateAge("invalid-date", ref)).toBe(0);
  });

  it("calculates approximate haversine distance in kilometers (>= 1 km)", () => {
    // Same point -> minimum 1 km privacy clamp
    expect(haversineDistanceKm(12.9716, 77.5946, 12.9716, 77.5946)).toBe(1);
    // Bengaluru to Mumbai (~845 km)
    const dist = haversineDistanceKm(12.9716, 77.5946, 19.076, 72.8777);
    expect(dist).toBeGreaterThan(800);
    expect(dist).toBeLessThan(900);
  });

  it("applies hard discovery filters for 18+, mode, blocks, gender, age, verification, and radius", () => {
    const baseParams = {
      viewerAge: 27,
      viewerGender: "man",
      viewerPrefs: {
        min_age: 22,
        max_age: 34,
        age_dealbreaker: true,
        max_distance: 25,
        distance_dealbreaker: true,
        gender_preferences: ["woman"],
        verified_only: false,
      },
      candidate: {
        id: "cand-1",
        age: 26,
        gender: "woman",
        distance_km: 10,
        verification_status: "photo_verified" as const,
        active_mode: "date" as const,
      },
      candidateGenderPrefs: ["man"],
      blockedIds: new Set<string>(),
      excludedIds: new Set<string>(),
      activeMode: "date",
    };

    expect(passesHardFilters(baseParams)).toBe(true);
    expect(
      passesHardFilters({ ...baseParams, blockedIds: new Set(["cand-1"]) })
    ).toBe(false);
    expect(
      passesHardFilters({
        ...baseParams,
        candidate: { ...baseParams.candidate, age: 17 },
      })
    ).toBe(false);
    expect(
      passesHardFilters({
        ...baseParams,
        candidate: { ...baseParams.candidate, distance_km: 40 },
      })
    ).toBe(false);
    expect(
      passesHardFilters({
        ...baseParams,
        candidate: { ...baseParams.candidate, active_mode: "bff" },
      })
    ).toBe(false);
  });

  it("computes profile completeness and ranking weights sum to 100", () => {
    const weightSum = Object.values(DEFAULT_RANKING_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(weightSum).toBe(100);

    const score = computeProfileCompleteness(
      {
        display_name: "Alex",
        bio: "Exploring coffee spots and cycling routes.",
        occupation: "Engineer",
        prompts: [{ question: "Q", answer: "A" }],
        verification_status: "photo_verified",
      },
      3,
      5
    );
    expect(score).toBe(100);
  });

  it("formats match expiration timers and enforces opening-message permissions", () => {
    const now = Date.parse("2026-06-15T12:00:00Z");
    const active = formatRemainingTime("2026-06-15T15:30:00Z", now);
    expect(active.expired).toBe(false);
    expect(active.urgent).toBe(true);
    expect(active.label).toBe("3h 30m left");

    const expired = formatRemainingTime("2026-06-15T11:00:00Z", now);
    expect(expired.expired).toBe(true);
    expect(expired.label).toBe("Expired");

    const lockedMatch: MatchRecord = {
      id: "m1",
      user1_id: "u1",
      user2_id: "u2",
      status: "awaiting_first_move",
      first_mover_id: "u2",
      matched_via: "swipe",
      extended_count: 0,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + 3600_000).toISOString(),
      peer: {
        id: "u2",
        display_name: "Maya",
        age: 26,
        city_display: "Bengaluru",
        verification_status: "photo_verified",
        opening_move: { enabled: false, question: "", type: "text" },
        photo_url: null,
      },
    };

    expect(canUserSendFirstMessage(lockedMatch, "u1", now).allowed).toBe(false);
    expect(canUserSendFirstMessage(lockedMatch, "u2", now).allowed).toBe(true);
    expect(formatPrice(1499, "USD")).toBe("$14.99");
    expect(formatPrice(0, "USD")).toBe("Free");
  });

  it("flags disrespectful or suspicious messages and calculates timed snooze horizons", () => {
    expect(checkMessageRespectfulness("Hey, want to grab espresso?").flagged).toBe(false);
    expect(checkMessageRespectfulness("Send money via cashapp now").flagged).toBe(true);
    expect(checkMessageRespectfulness("You are so stupid").flagged).toBe(true);

    const now = Date.parse("2026-06-15T12:00:00Z");
    expect(computeSnoozeUntil("24h", now)).toBe("2026-06-16T12:00:00.000Z");
    expect(computeSnoozeUntil("72h", now)).toBe("2026-06-18T12:00:00.000Z");
  });

  it("evaluates password strength, generates valid SVG captchas, and hashes PIN secrets", async () => {
    expect(evaluatePasswordStrength("12345").valid).toBe(false);
    expect(evaluatePasswordStrength("DuoraStrong2026!").valid).toBe(true);
    expect(evaluatePasswordStrength("DuoraStrong2026!").score).toBe(4);

    const cap = generateCaptchaChallenge();
    expect(cap.code).toHaveLength(5);
    expect(cap.svgDataUrl).toContain("data:image/svg+xml;utf8,");

    const h1 = await hashSecuritySecret("2580");
    const h2 = await hashSecuritySecret("2580");
    const h3 = await hashSecuritySecret("9999");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1.length).toBeGreaterThanOrEqual(8);
  });
});
