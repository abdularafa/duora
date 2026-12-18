import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Flag,
  GraduationCap,
  Handshake,
  ShieldBan,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { VerificationBadge } from "./DuoraUI";
import type { DiscoveryCandidate } from "../types/duora";

interface BumbleCardStackProps {
  candidates: DiscoveryCandidate[];
  submitting: boolean;
  onSwipeCommit: (
    candidate: DiscoveryCandidate,
    action: "like" | "pass" | "superswipe"
  ) => Promise<void> | void;
  onSave?: (candidate: DiscoveryCandidate) => Promise<void> | void;
  onBlockReport: (candidate: DiscoveryCandidate) => void;
  onInspectProfile?: (candidate: DiscoveryCandidate) => void;
}

const SWIPE_DISTANCE_THRESHOLD = 90;
const SWIPE_VELOCITY_THRESHOLD = 0.52; // px per ms

/**
 * Bumble-modeled multi-card swipe deck + vertical scrollable profile grid:
 * - Mirrors `v3_encounters_profile_stack.xml` (`CardStackView`) + `encounters_vote_views.xml` (128dp centered vote stamps)
 * - Mirrors `v3_encounters_grid_profile.xml`: Hero Photo 1 (Name/Age/Verified/Work/City) -> About Me & Basics -> Prompts -> Photo 2 w/ floating Compliment pill -> Interests -> Music/Languages -> Location -> Bottom Pass/SuperSwipe/Like & Hide/Report
 */
export const BumbleCardStack: React.FC<BumbleCardStackProps> = ({
  candidates,
  submitting,
  onSwipeCommit,
  onSave,
  onBlockReport,
  onInspectProfile,
}) => {
  const topCandidate = candidates[0] ?? null;
  const nextCandidate = candidates[1] ?? null;

  const [dragX, setDragX] = useState(0);
  const [flyDirection, setFlyDirection] = useState<null | "left" | "right" | "up">(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    axis: "none" | "horizontal" | "vertical";
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    axis: "none",
  });

  // Reset per-card local state when top candidate changes
  useEffect(() => {
    setDragX(0);
    setFlyDirection(null);
    setActivePhotoIdx(0);
    gestureRef.current.pointerId = null;
    gestureRef.current.axis = "none";
  }, [topCandidate?.id]);

  const triggerVote = useCallback(
    (action: "like" | "pass" | "superswipe") => {
      if (!topCandidate || flyDirection || submitting) return;
      const dir = action === "pass" ? "left" : action === "superswipe" ? "up" : "right";
      setFlyDirection(dir);
      window.setTimeout(async () => {
        await onSwipeCommit(topCandidate, action);
        setFlyDirection(null);
      }, 240);
    },
    [topCandidate, flyDirection, submitting, onSwipeCommit]
  );

  // Keyboard shortcuts for desktop usability
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        triggerVote("pass");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        triggerVote("like");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        triggerVote("superswipe");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [triggerVote]);

  if (!topCandidate) return null;

  const progress = Math.min(1, Math.abs(dragX) / 140);
  const stampDirection =
    flyDirection === "right"
      ? "like"
      : flyDirection === "left"
      ? "pass"
      : flyDirection === "up"
      ? "superswipe"
      : dragX > 22
      ? "like"
      : dragX < -22
      ? "pass"
      : null;

  const cardTransform =
    flyDirection === "left"
      ? "translateX(-540px) translateY(28px) rotate(-22deg)"
      : flyDirection === "right"
      ? "translateX(540px) translateY(28px) rotate(22deg)"
      : flyDirection === "up"
      ? "translateY(-620px) scale(0.94)"
      : `translateX(${dragX}px) rotate(${dragX * 0.045}deg)`;

  const cardTransition =
    gestureRef.current.axis === "horizontal" && !flyDirection
      ? "none"
      : flyDirection
      ? "transform 250ms cubic-bezier(0.32, 0, 0.67, 0.4), opacity 250ms ease"
      : "transform 300ms cubic-bezier(0.22, 1.28, 0.36, 1)";

  // Behind card scales smoothly forward as the top card leaves
  const nextCardScale = flyDirection ? 1 : 0.95 + progress * 0.05;
  const nextCardOffsetY = flyDirection ? 0 : 10 - progress * 10;

  return (
    <div className="relative w-full flex-1 min-h-0 flex flex-col select-none">
      {/* Stacked cards viewport */}
      <div className="relative flex-1 min-h-0 w-full">
        {/* Background peeking card */}
        {nextCandidate && (
          <div
            aria-hidden="true"
            style={{
              transform: `scale(${nextCardScale}) translateY(${nextCardOffsetY}px)`,
              transition:
                gestureRef.current.axis === "horizontal" ? "none" : "transform 260ms ease",
            }}
            className="absolute inset-0 rounded-[24px] overflow-hidden bg-white border border-[#D2DDD1] shadow-md pointer-events-none"
          >
            {nextCandidate.photos?.[0]?.public_url ? (
              <img
                src={nextCandidate.photos[0].public_url}
                alt=""
                className="w-full h-[400px] object-cover opacity-90"
              />
            ) : (
              <div className="w-full h-[400px] bg-[#E3EBDC]" />
            )}
            <div className="p-5 bg-white">
              <div className="h-5 w-32 rounded-full bg-[#E3EBDC]" />
            </div>
          </div>
        )}

        {/* Active interactive top card */}
        <article
          key={topCandidate.id}
          onPointerDown={(e) => {
            if (flyDirection || submitting) return;
            const target = e.target as HTMLElement;
            if (target.closest("button, a, input, textarea")) return;
            gestureRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              lastX: e.clientX,
              lastTime: performance.now(),
              velocityX: 0,
              axis: "none",
            };
          }}
          onPointerMove={(e) => {
            const g = gestureRef.current;
            if (g.pointerId !== e.pointerId || flyDirection) return;
            const dx = e.clientX - g.startX;
            const dy = e.clientY - g.startY;

            if (g.axis === "none") {
              if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                g.axis = "horizontal";
              } else if (Math.abs(dy) > 10) {
                g.axis = "vertical";
                return;
              } else {
                return;
              }
            }

            if (g.axis === "horizontal") {
              const now = performance.now();
              const dt = Math.max(8, now - g.lastTime);
              g.velocityX = (e.clientX - g.lastX) / dt;
              g.lastX = e.clientX;
              g.lastTime = now;
              setDragX(dx);
            }
          }}
          onPointerUp={(e) => {
            const g = gestureRef.current;
            if (g.pointerId !== e.pointerId) return;
            const wasHorizontal = g.axis === "horizontal";
            const vx = g.velocityX;
            g.pointerId = null;
            g.axis = "none";

            if (!wasHorizontal) return;
            if (dragX > SWIPE_DISTANCE_THRESHOLD || vx > SWIPE_VELOCITY_THRESHOLD) {
              triggerVote("like");
            } else if (dragX < -SWIPE_DISTANCE_THRESHOLD || vx < -SWIPE_VELOCITY_THRESHOLD) {
              triggerVote("pass");
            } else {
              setDragX(0);
            }
          }}
          onPointerCancel={() => {
            gestureRef.current.pointerId = null;
            gestureRef.current.axis = "none";
            setDragX(0);
          }}
          style={{
            transform: cardTransform,
            transition: cardTransition,
            opacity: flyDirection ? 0.85 : 1,
          }}
          className="absolute inset-0 rounded-[24px] overflow-hidden bg-white border border-[#D2DDD1] shadow-[0_14px_40px_rgba(14,79,82,0.14)] flex flex-col touch-pan-y"
        >
          {/* Centered Vote Stamp Overlay */}
          {stampDirection && (
            <div
              aria-hidden="true"
              style={{
                opacity: flyDirection ? 1 : Math.min(1, progress * 1.15),
                transform: `scale(${flyDirection ? 1.08 : 0.82 + progress * 0.25}) rotate(${
                  stampDirection === "like" ? -10 : stampDirection === "pass" ? 10 : 0
                }deg)`,
              }}
              className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
            >
              {stampDirection === "like" ? (
                <div className="w-28 h-28 rounded-full bg-[#E07B0F] border-4 border-white shadow-2xl flex flex-col items-center justify-center text-white">
                  <Handshake className="w-11 h-11 stroke-[2.4]" />
                  <span className="font-display font-extrabold text-[11px] tracking-widest uppercase mt-0.5">
                    CONNECT
                  </span>
                </div>
              ) : (
                <div className="w-28 h-28 rounded-full bg-[#EEF3E8]/95 border-4 border-[#0E4F52]/25 shadow-2xl flex flex-col items-center justify-center text-[#0E4F52]">
                  <X className="w-12 h-12 stroke-[3]" />
                  <span className="font-display font-extrabold text-xs tracking-widest uppercase">
                    PASS
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Vertically Scrollable Campus Profile Card */}
          <div
            className={`flex-1 min-h-0 overflow-y-auto no-scrollbar ${
              gestureRef.current.axis === "horizontal" ? "overflow-y-hidden" : ""
            }`}
          >
            <BumbleProfileScrollContent
              candidate={topCandidate}
              activePhotoIdx={activePhotoIdx}
              onPhotoIdxChange={setActivePhotoIdx}
              onBlockReport={onBlockReport}
              onInspectProfile={onInspectProfile}
            />
          </div>
        </article>
      </div>

      {/* Dedicated Non-Overlapping Action Row Below the Card */}
      <div className="shrink-0 pt-3 pb-1 flex items-center justify-center gap-5">
        <button
          type="button"
          disabled={submitting || Boolean(flyDirection)}
          onClick={() => triggerVote("pass")}
          aria-label="Pass profile"
          className="w-[58px] h-[58px] rounded-full bg-transparent border-2 border-[#0E4F52] text-[#0E4F52] flex items-center justify-center hover:bg-[#0E4F52]/10 hover:scale-105 active:scale-95 transition disabled:opacity-50 cursor-pointer"
        >
          <X className="w-7 h-7 stroke-[2.6]" />
        </button>

        <button
          type="button"
          disabled={submitting || Boolean(flyDirection)}
          onClick={() => onSave?.(topCandidate)}
          aria-label={topCandidate.is_saved ? "Saved for later" : "Save profile for later"}
          className={`w-[52px] h-[52px] rounded-full border-2 flex items-center justify-center hover:scale-105 active:scale-95 transition disabled:opacity-50 cursor-pointer ${
            topCandidate.is_saved
              ? "bg-[#0E4F52] border-[#0E4F52] text-[#E07B0F]"
              : "bg-white border-[#0E4F52]/25 text-[#0E4F52]"
          }`}
        >
          <Star className={`w-5 h-5 ${topCandidate.is_saved ? "fill-current" : ""}`} />
        </button>

        <button
          type="button"
          disabled={submitting || Boolean(flyDirection)}
          onClick={() => triggerVote("like")}
          aria-label="Send connection request"
          className="w-[62px] h-[62px] rounded-full bg-[#E07B0F] text-white shadow-[0_8px_22px_rgba(224,123,15,0.38)] flex items-center justify-center hover:bg-[#C96C0B] hover:scale-105 active:scale-95 transition disabled:opacity-50 cursor-pointer"
        >
          <Handshake className="w-7 h-7 stroke-[2.3]" />
        </button>
      </div>
    </div>
  );
};

const BumbleProfileScrollContent: React.FC<{
  candidate: DiscoveryCandidate;
  activePhotoIdx: number;
  onPhotoIdxChange: (idx: number) => void;
  onBlockReport: (candidate: DiscoveryCandidate) => void;
  onInspectProfile?: (candidate: DiscoveryCandidate) => void;
}> = ({
  candidate,
  activePhotoIdx,
  onPhotoIdxChange,
  onBlockReport,
  onInspectProfile,
}) => {
  const photos = candidate.photos ?? [];
  const heroPhoto = photos[activePhotoIdx] ?? photos[0] ?? null;
  const extraPhotos = photos.slice(1);

  return (
    <div className="bg-white text-[#0A2426]">
      {/* HERO PHOTO SUMMARY */}
      <div className="relative h-[400px] bg-[#E3EBDC] overflow-hidden">
        {heroPhoto ? (
          <img
            src={heroPhoto.public_url}
            alt={`${candidate.display_name} portrait`}
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#E3EBDC] font-display font-extrabold text-6xl text-[#0A2426]">
            {candidate.display_name.slice(0, 1)}
          </div>
        )}

        {/* Top gradient + progress indicator */}
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/45 to-transparent pointer-events-none" />
        {photos.length > 1 && (
          <div className="absolute top-3 inset-x-3.5 flex gap-1.5 z-10">
            {photos.map((p, idx) => (
              <div
                key={p.id}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  idx === activePhotoIdx ? "bg-white" : "bg-white/40"
                }`}
              />
            ))}
          </div>
        )}

        {/* Top Verified Student chip */}
        <div className="absolute top-6 left-4 right-4 z-10 flex items-center justify-between gap-2">
          {candidate.student_verified ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#0E4F52] text-white px-3 py-1 text-[11px] font-bold shadow-xs">
              <Check className="w-3 h-3 text-[#E07B0F]" /> Verified Student
            </span>
          ) : (
            <span />
          )}
          {onInspectProfile && (
            <button
              type="button"
              onClick={() => onInspectProfile(candidate)}
              className="rounded-full bg-black/45 backdrop-blur-xs text-white px-2.5 py-1 text-[11px] font-semibold hover:bg-black/60 cursor-pointer"
            >
              Full View
            </button>
          )}
        </div>

        {/* Left / right tap zones to cycle multiple hero photos */}
        {photos.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.stopPropagation();
                onPhotoIdxChange((activePhotoIdx - 1 + photos.length) % photos.length);
              }}
              className="absolute inset-y-10 left-0 w-1/3 z-10 cursor-pointer"
            />
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.stopPropagation();
                onPhotoIdxChange((activePhotoIdx + 1) % photos.length);
              }}
              className="absolute inset-y-10 right-0 w-1/3 z-10 cursor-pointer"
            />
          </>
        )}

        {/* Bottom Scrim + Name / Year / Department / College */}
        <div className="absolute inset-x-0 bottom-0 pt-24 pb-5 px-5 bg-gradient-to-t from-black/80 via-black/40 to-transparent text-white">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display font-extrabold text-[27px] leading-none tracking-tight">
                {candidate.display_name}
              </h2>
              <VerificationBadge status={candidate.verification_status} compact onMedia />
            </div>

            <div className="space-y-0.5 text-[13px] text-white/95 font-medium pt-0.5">
              {(candidate.year_of_study || candidate.department) && (
                <p className="flex items-center gap-1.5 truncate">
                  <BookOpen className="w-3.5 h-3.5 shrink-0 text-white/80" />
                  <span className="truncate">
                    {[candidate.year_of_study, candidate.department].filter(Boolean).join(" · ")}
                  </span>
                </p>
              )}
              {candidate.student_school && (
                <p className="flex items-center gap-1.5 truncate text-white/90 text-xs">
                  <GraduationCap className="w-3.5 h-3.5 shrink-0 text-white/80" />
                  <span className="truncate">{candidate.student_school}</span>
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* SCROLLABLE CAMPUS PROFILE SECTIONS */}
      <div className="px-5 py-5 space-y-5">
        {candidate.bio && (
          <section className="space-y-1.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#476264]">
              About
            </h3>
            <p className="text-[15px] leading-relaxed text-[#0A2426] font-normal">
              {candidate.bio}
            </p>
          </section>
        )}

        {candidate.looking_for && candidate.looking_for.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#476264]">
              Looking for
            </h3>
            <div className="flex flex-wrap gap-2">
              {candidate.looking_for.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center rounded-full bg-[#E07B0F]/12 border border-[#E07B0F]/40 px-3 py-1.5 text-xs font-bold text-[#0E4F52]"
                >
                  {tag}
                </span>
              ))}
            </div>
          </section>
        )}

        {candidate.prompts?.[0] && (
          <section className="rounded-[20px] bg-[#EEF3E8] border border-[#D2DDD1] p-4 space-y-1.5">
            <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#476264]">
              {candidate.prompts[0].question}
            </span>
            <p className="font-display font-bold text-[17px] leading-snug text-[#0A2426]">
              &ldquo;{candidate.prompts[0].answer}&rdquo;
            </p>
          </section>
        )}

        {extraPhotos[0] && (
          <section className="relative rounded-[20px] overflow-hidden bg-[#E3EBDC]">
            <img
              src={extraPhotos[0].public_url}
              alt={`${candidate.display_name} campus`}
              className="w-full aspect-[3/4] object-cover"
              draggable={false}
            />
          </section>
        )}

        {candidate.interests?.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#476264]">
              Interests{" "}
              {candidate.shared_interests_count > 0 && (
                <span className="text-[#0E4F52] normal-case font-semibold">
                  · {candidate.shared_interests_count} in common
                </span>
              )}
            </h3>
            <div className="flex flex-wrap gap-2">
              {candidate.interests.map((item) => (
                <span
                  key={item.id ?? item.name}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${
                    item.is_shared
                      ? "bg-[#E3EBDC] border border-[#E07B0F] text-[#0A2426] font-bold"
                      : "bg-[#EEF3E8] border border-[#D2DDD1] text-[#0A2426]"
                  }`}
                >
                  {item.is_shared && <Sparkles className="w-3 h-3 text-[#E07B0F]" />}
                  {item.name}
                </span>
              ))}
            </div>
          </section>
        )}

        {candidate.prompts?.slice(1).map((pr, idx) => (
          <section
            key={`${pr.question}-${idx}`}
            className="rounded-[20px] bg-[#EEF3E8] border border-[#D2DDD1] p-4 space-y-1.5"
          >
            <span className="block text-[11px] font-extrabold uppercase tracking-wider text-[#476264]">
              {pr.question}
            </span>
            <p className="font-display font-bold text-base text-[#0A2426]">
              &ldquo;{pr.answer}&rdquo;
            </p>
          </section>
        ))}

        {extraPhotos.slice(1).map((ph, idx) => (
          <section key={ph.id} className="relative rounded-[20px] overflow-hidden bg-[#E3EBDC]">
            <img
              src={ph.public_url}
              alt={`${candidate.display_name} photo ${idx + 3}`}
              className="w-full aspect-[3/4] object-cover"
              draggable={false}
            />
          </section>
        ))}

        <section className="pt-2 border-t border-[#D2DDD1]">
          <button
            type="button"
            onClick={() => onBlockReport(candidate)}
            className="w-full rounded-full bg-transparent border border-[#0E4F52]/30 hover:bg-[#E3EBDC] text-[#0E4F52] py-2.5 text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <ShieldBan className="w-4 h-4" />
            <Flag className="w-3.5 h-3.5" />
            Block and Report {candidate.display_name}
          </button>
        </section>
      </div>
    </div>
  );
};
