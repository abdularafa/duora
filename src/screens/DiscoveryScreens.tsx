import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  GraduationCap,
  Handshake,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Star,
  UserPlus,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import { CAMPUS_NAME, REPORT_REASONS } from "../lib/constants";
import { DepartmentsView, ForYouPicksView } from "./ExtraDiscoveryViews";
import {
  DuoraLogo,
  EmptyState,
  LoadingState,
  PrimaryActionButton,
  ScreenHeader,
  SecondaryButton,
  VerificationBadge,
} from "../components/DuoraUI";
import { BumbleCardStack } from "../components/BumbleCardStack";
import { CampusQrPanel } from "../components/CampusQrPanel";
import type {
  DiscoveryCandidate,
  IncomingLikeItem,
  LikesSentItem,
  MatchRecord,
  ScreenId,
} from "../types/duora";

export interface ActiveMatchCelebration {
  matchId: string;
  conversationId: string;
  expiresAt: string | null;
  firstMoverId: string | null;
  candidate: {
    id: string;
    display_name: string;
    age?: number;
    photo_url: string | null;
    opening_move?: { enabled: boolean; question: string; type: string };
  };
}

interface SavedProfileItem {
  user_id: string;
  display_name: string;
  year_of_study?: string;
  department?: string;
  student_school?: string;
  student_verified?: boolean;
  looking_for?: string[];
  bio?: string;
  photo_url?: string | null;
}

export const DiscoveryScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onInspectProfile: (candidate: DiscoveryCandidate) => void;
  onMatchCreated: (match: ActiveMatchCelebration) => void;
}> = ({ navigate, onInspectProfile, onMatchCreated }) => {
  const { user, profile, userInterests } = useAuth();
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [feed, setFeed] = useState<DiscoveryCandidate[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [swiping, setSwiping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lastPassed, setLastPassed] = useState<DiscoveryCandidate | null>(null);
  const [subView, setSubView] = useState<"people" | "for_you" | "departments">("people");
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  const currentCandidate = feed[index] ?? null;

  useEffect(() => {
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, []);

  const loadFeed = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("get_discovery_feed", {
      p_limit: 25,
      p_offset: 0,
      p_mode: "bff",
    });
    setLoading(false);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setFeed((data as DiscoveryCandidate[]) ?? []);
    setIndex(0);
  }, [user]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2800);
  };

  const handleSaveProfile = useCallback(
    async (cand: DiscoveryCandidate) => {
      const { data, error: saveErr } = await supabase.rpc("toggle_saved_profile", {
        p_target_id: cand.id,
      });
      if (saveErr) {
        setError(saveErr.message);
        return;
      }
      const saved = Boolean((data as { saved?: boolean } | null)?.saved);
      setFeed((prev) =>
        prev.map((item) => (item.id === cand.id ? { ...item, is_saved: saved } : item))
      );
      showToast(saved ? `Saved ${cand.display_name} for later` : `Removed ${cand.display_name} from Saved`);
    },
    []
  );

  const handleSwipe = useCallback(
    async (action: "pass" | "like" | "superswipe", targetCand?: DiscoveryCandidate) => {
      const target = targetCand ?? currentCandidate;
      if (!target || swiping) return;
      setSwiping(true);
      setError(null);
      const { data, error: rpcErr } = await supabase.rpc("record_swipe", {
        p_target_id: target.id,
        p_action: action === "superswipe" ? "like" : action,
      });
      setSwiping(false);

      if (rpcErr) {
        setError(rpcErr.message);
        return;
      }

      const res = data as {
        action: string;
        matched?: boolean;
        match_id?: string;
        conversation_id?: string;
      };

      if (action === "pass") {
        setLastPassed(target);
      } else {
        setLastPassed(null);
      }

      if (res.matched && res.match_id && res.conversation_id) {
        onMatchCreated({
          matchId: res.match_id,
          conversationId: res.conversation_id,
          expiresAt: null,
          firstMoverId: null,
          candidate: {
            id: target.id,
            display_name: target.display_name,
            photo_url: target.photos?.[0]?.public_url ?? null,
            opening_move: target.opening_move,
          },
        });
      } else if (action !== "pass") {
        showToast(`Connection request sent to ${target.display_name} (Pending)`);
      }

      if (targetCand) {
        setFeed((prev) => prev.filter((x) => x.id !== target.id));
      } else {
        setIndex((i) => i + 1);
      }
    },
    [currentCandidate, swiping, onMatchCreated]
  );

  const handleBacktrack = async () => {
    if (!lastPassed) return;
    setError(null);
    const { error: btErr } = await supabase.rpc("backtrack_last_pass", {
      p_target_id: lastPassed.id,
    });
    if (btErr) {
      setError(btErr.message);
      return;
    }
    setFeed((prev) => [lastPassed, ...prev.slice(index)]);
    setIndex(0);
    setLastPassed(null);
  };

  return (
    <div className="flex-1 min-h-0 bg-[#EEF3E8] text-[#0A2426] flex flex-col relative">
      {/* Clean Campus Top Header */}
      <header className="shrink-0 bg-[#EEF3E8] border-b border-[#D2DDD1] px-3.5 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            disabled={!lastPassed || swiping}
            onClick={handleBacktrack}
            title="Undo last pass"
            aria-label="Undo last pass"
            className="p-2 rounded-full text-[#0E4F52] hover:bg-[#E3EBDC] disabled:opacity-30 transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <DuoraLogo variant="light" size="sm" />
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-white border border-[#D2DDD1] px-2.5 py-1 text-[10.5px] font-bold text-[#0E4F52] truncate max-w-[220px]">
          <GraduationCap className="w-3.5 h-3.5 text-[#E07B0F] shrink-0" />
          <span className="truncate">{profile?.student_school || CAMPUS_NAME}</span>
        </span>

        <button
          type="button"
          onClick={() => navigate("discovery_settings")}
          aria-label="Campus discovery preferences"
          className="p-2 rounded-full bg-white border border-[#D2DDD1] hover:bg-[#E3EBDC] transition cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4 text-[#0E4F52]" />
        </button>
      </header>

      {/* Top Campus Navigation Tabs: People | For You | Departments */}
      <div className="shrink-0 bg-white/85 backdrop-blur-xs border-b border-[#D2DDD1]/70 px-3.5 py-2 flex items-center justify-center gap-2">
        {(
          [
            { id: "people", label: "People" },
            { id: "for_you", label: "For You" },
            { id: "departments", label: "Departments" },
          ] as Array<{ id: "people" | "for_you" | "departments"; label: string }>
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setSubView(pill.id)}
            className={`px-3.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
              subView === pill.id
                ? "bg-[#0E4F52] text-white shadow-2xs"
                : "bg-[#E3EBDC] text-[#476264] hover:text-[#0A2426]"
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <main className="flex-1 min-h-0 max-w-md w-full mx-auto px-3 pt-2.5 pb-2 flex flex-col">
        {!isOnline && (
          <div className="w-full mb-2.5 rounded-2xl bg-[#0E4F52] text-white px-4 py-2.5 flex items-center gap-2.5 text-xs">
            <WifiOff className="w-4 h-4 text-[#E07B0F] shrink-0" />
            <span>You appear to be offline. Reconnect to browse campus profiles.</span>
          </div>
        )}

        {toast && (
          <div className="w-full mb-2 rounded-2xl bg-[#0E4F52] text-white px-4 py-2 text-xs font-semibold flex items-center justify-between gap-2 animate-duora-pop">
            <span>{toast}</span>
            <Check className="w-4 h-4 text-[#E07B0F] shrink-0" />
          </div>
        )}

        {error && (
          <div className="w-full mb-2.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 text-xs font-medium">
            {error}
          </div>
        )}

        {!reminderDismissed &&
          profile?.identity_verification_state === "approved" &&
          (userInterests.length === 0 || !(profile?.hobbies?.length)) && (
            <div className="w-full mb-2.5 rounded-2xl bg-white border border-[#0E4F52]/25 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 shadow-2xs">
              <div className="min-w-0">
                <p className="font-bold text-[#0E4F52] inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#E07B0F]" /> Add hobbies &amp; interests
                </p>
                <p className="text-[11px] text-[#476264] truncate">
                  Get better campus matches across MGU departments.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate("interest_selection")}
                  className="rounded-full bg-[#E07B0F] text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                >
                  Add now
                </button>
                <button
                  type="button"
                  onClick={() => setReminderDismissed(true)}
                  aria-label="Dismiss reminder"
                  className="p-1 text-[#476264] hover:text-[#0A2426] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

        {!profile?.student_verified && !loading ? (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={<GraduationCap className="w-7 h-7 text-[#0E4F52]" />}
              title="Verify your college email"
              description={`Only verified students from ${CAMPUS_NAME} can discover and connect on duora.`}
              action={
                <PrimaryActionButton onClick={() => navigate("verification")}>
                  Verify College Email
                </PrimaryActionButton>
              }
            />
          </div>
        ) : subView === "departments" ? (
          <div className="flex-1 overflow-y-auto no-scrollbar">
            <DepartmentsView
              candidates={feed}
              onInspect={onInspectProfile}
              onSave={handleSaveProfile}
              onSwipeCandidate={(cand, act) => handleSwipe(act, cand)}
            />
          </div>
        ) : subView === "for_you" ? (
          <div className="flex-1 overflow-y-auto no-scrollbar">
            <ForYouPicksView
              candidates={feed}
              onInspect={onInspectProfile}
              onSave={handleSaveProfile}
              onSwipeCandidate={(cand, act) => handleSwipe(act, cand)}
            />
          </div>
        ) : loading ? (
          <div className="flex-1 flex items-center justify-center">
            <LoadingState label="Finding verified students on campus..." />
          </div>
        ) : !currentCandidate ? (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={<CompassIcon />}
              title="You are caught up on campus"
              description={`No more verified students from ${profile?.student_school || CAMPUS_NAME} are in your queue right now.`}
              action={
                <div className="flex flex-col gap-2">
                  <PrimaryActionButton onClick={loadFeed}>
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <RefreshCw className="w-4 h-4" /> Refresh Students
                    </span>
                  </PrimaryActionButton>
                  <SecondaryButton onClick={() => navigate("likes")}>
                    View Requests &amp; Saved
                  </SecondaryButton>
                </div>
              }
            />
          </div>
        ) : (
          <BumbleCardStack
            candidates={feed.slice(index)}
            submitting={swiping}
            onSwipeCommit={(_c, act) => handleSwipe(act)}
            onSave={handleSaveProfile}
            onBlockReport={(c) => onInspectProfile(c)}
            onInspectProfile={onInspectProfile}
          />
        )}
      </main>
    </div>
  );
};

const CompassIcon = () => <Sparkles className="w-6 h-6 text-[#0E4F52]" />;

export const ProfileDetailsScreen: React.FC<{
  candidate: DiscoveryCandidate | null;
  onBack: () => void;
  onMatchCreated: (match: ActiveMatchCelebration) => void;
}> = ({ candidate, onBack, onMatchCreated }) => {
  const { user } = useAuth();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState(REPORT_REASONS[0].value);
  const [details, setDetails] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(Boolean(candidate?.is_saved));
  const [busy, setBusy] = useState(false);

  if (!candidate) {
    return (
      <div className="min-h-screen bg-[#EEF3E8] p-6">
        <ScreenHeader title="Student Profile" onBack={onBack} />
        <p className="text-sm text-[#476264] mt-6 text-center">No profile selected.</p>
      </div>
    );
  }

  const photos = candidate.photos ?? [];

  const handleAction = async (action: "pass" | "like") => {
    setBusy(true);
    const { data, error } = await supabase.rpc("record_swipe", {
      p_target_id: candidate.id,
      p_action: action,
    });
    setBusy(false);
    if (error) {
      setStatusMsg(error.message);
      return;
    }
    const res = data as {
      matched?: boolean;
      match_id?: string;
      conversation_id?: string;
    } | null;
    if (res?.matched && res.match_id && res.conversation_id) {
      onMatchCreated({
        matchId: res.match_id,
        conversationId: res.conversation_id,
        expiresAt: null,
        firstMoverId: null,
        candidate: {
          id: candidate.id,
          display_name: candidate.display_name,
          photo_url: candidate.photos?.[0]?.public_url ?? null,
          opening_move: candidate.opening_move,
        },
      });
      return;
    }
    onBack();
  };

  const handleToggleSave = async () => {
    const { data } = await supabase.rpc("toggle_saved_profile", {
      p_target_id: candidate.id,
    });
    const isNowSaved = Boolean((data as { saved?: boolean } | null)?.saved);
    setSaved(isNowSaved);
    setStatusMsg(
      isNowSaved ? `Saved ${candidate.display_name} for later.` : "Removed from Saved."
    );
  };

  const handleBlock = async () => {
    if (!user) return;
    setBusy(true);
    await supabase.from("blocks").insert({ blocker_id: user.id, blocked_id: candidate.id });
    setBusy(false);
    onBack();
  };

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    const { error } = await supabase.from("reports").insert({
      reporter_id: user.id,
      reported_id: candidate.id,
      reason,
      details,
    });
    setBusy(false);
    if (!error) {
      setStatusMsg("Report submitted to duora Trust & Safety.");
      setReportOpen(false);
    }
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title={candidate.display_name}
        subtitle={[candidate.year_of_study, candidate.department].filter(Boolean).join(" · ") || candidate.student_school}
        onBack={onBack}
      />

      <main className="max-w-xl mx-auto p-4 space-y-5">
        {/* Photo Gallery */}
        <div className="relative aspect-[4/5] rounded-3xl overflow-hidden bg-white border border-[#D2DDD1]">
          {photos[photoIndex] ? (
            <img
              src={photos[photoIndex].public_url}
              alt={candidate.display_name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-4xl font-display font-bold text-[#0A2426]">
              {candidate.display_name.slice(0, 1)}
            </div>
          )}
          {photos.length > 1 && (
            <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 flex justify-between">
              <button
                type="button"
                onClick={() => setPhotoIndex((p) => (p > 0 ? p - 1 : photos.length - 1))}
                className="p-2 rounded-full bg-white/85 text-[#0A2426] shadow cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setPhotoIndex((p) => (p + 1) % photos.length)}
                className="p-2 rounded-full bg-white/85 text-[#0A2426] shadow cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-[#D2DDD1] p-5 space-y-4">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-display font-extrabold text-2xl">{candidate.display_name}</h2>
            <VerificationBadge status={candidate.verification_status} />
          </div>

          <div className="space-y-1.5 text-sm text-[#0A2426]">
            {(candidate.year_of_study || candidate.department) && (
              <p className="flex items-center gap-2 font-medium">
                <BookOpen className="w-4 h-4 text-[#0E4F52]" />
                {[candidate.year_of_study, candidate.department].filter(Boolean).join(" · ")}
              </p>
            )}
            {candidate.student_school && (
              <p className="flex items-center gap-2 text-xs font-bold text-[#0E4F52]">
                <GraduationCap className="w-4 h-4 text-[#E07B0F]" /> {candidate.student_school}
              </p>
            )}
          </div>

          {candidate.bio && (
            <div className="rounded-2xl bg-[#EEF3E8] p-4 border border-[#D2DDD1]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264] mb-1">About</h3>
              <p className="text-sm leading-relaxed">{candidate.bio}</p>
            </div>
          )}

          {candidate.looking_for && candidate.looking_for.length > 0 && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264] mb-2">
                Looking for
              </h3>
              <div className="flex flex-wrap gap-2">
                {candidate.looking_for.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 rounded-full bg-[#E07B0F]/12 border border-[#E07B0F]/40 text-xs font-bold text-[#0E4F52]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {candidate.prompts?.map((pr, idx) => (
            <div key={idx} className="rounded-2xl border border-[#D2DDD1] bg-[#EEF3E8] p-4">
              <p className="text-xs font-bold text-[#476264]">{pr.question}</p>
              <p className="text-sm font-medium mt-1">{pr.answer}</p>
            </div>
          ))}

          {candidate.interests?.length > 0 && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264] mb-2">
                Interests
              </h3>
              <div className="flex flex-wrap gap-2">
                {candidate.interests.map((i) => (
                  <span
                    key={i.id}
                    className={`px-3 py-1 rounded-full text-xs font-semibold ${
                      i.is_shared
                        ? "bg-[#E3EBDC] border border-[#E07B0F] text-[#0A2426]"
                        : "bg-[#EEF3E8] border border-[#D2DDD1] text-[#0A2426]"
                    }`}
                  >
                    {i.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {statusMsg && <p className="text-xs text-[#0E4F52] font-semibold">{statusMsg}</p>}

          {/* Dedicated Action Row */}
          <div className="flex items-center justify-center gap-5 pt-2 pb-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction("pass")}
              aria-label="Pass"
              className="w-14 h-14 rounded-full bg-transparent border-2 border-[#0E4F52] text-[#0E4F52] flex items-center justify-center cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleSave}
              aria-label="Save for later"
              className={`w-12 h-12 rounded-full border-2 flex items-center justify-center cursor-pointer ${
                saved
                  ? "bg-[#0E4F52] border-[#0E4F52] text-[#E07B0F]"
                  : "bg-white border-[#D2DDD1] text-[#0E4F52]"
              }`}
            >
              <Star className={`w-5 h-5 ${saved ? "fill-current" : ""}`} />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAction("like")}
              aria-label="Send connection request"
              className="w-14 h-14 rounded-full bg-[#E07B0F] text-white shadow-md flex items-center justify-center hover:bg-[#C96C0B] cursor-pointer"
            >
              <Handshake className="w-6 h-6" />
            </button>
          </div>

          <div className="flex gap-2 pt-3 border-t border-[#D2DDD1]">
            <SecondaryButton onClick={handleBlock} disabled={busy}>
              <span className="inline-flex items-center justify-center gap-1.5 text-red-600">
                <ShieldAlert className="w-4 h-4" /> Block
              </span>
            </SecondaryButton>
            <SecondaryButton onClick={() => setReportOpen((v) => !v)} disabled={busy}>
              <span className="inline-flex items-center justify-center gap-1.5">
                <Flag className="w-4 h-4" /> Report
              </span>
            </SecondaryButton>
          </div>

          {reportOpen && (
            <form onSubmit={handleReport} className="rounded-2xl border border-[#D2DDD1] p-4 space-y-3 bg-[#EEF3E8]">
              <label className="block text-xs font-bold">Report Reason</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2 text-xs bg-white"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Additional details for campus moderators..."
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-2 text-xs bg-white"
              />
              <PrimaryActionButton type="submit" loading={busy}>
                Submit Report
              </PrimaryActionButton>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};

export const IncomingLikesScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onMatchCreated: (match: ActiveMatchCelebration) => void;
}> = ({ navigate, onMatchCreated }) => {
  const [reqTab, setReqTab] = useState<"received" | "sent" | "saved">("received");
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [items, setItems] = useState<IncomingLikeItem[]>([]);
  const [sentItems, setSentItems] = useState<LikesSentItem[]>([]);
  const [savedItems, setSavedItems] = useState<SavedProfileItem[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    const [{ data: incData }, { data: sentData }, { data: savedData }] = await Promise.all([
      supabase.rpc("get_incoming_likes", { p_limit: 50 }),
      supabase.rpc("get_likes_sent", { p_limit: 50 }),
      supabase.rpc("get_saved_profiles"),
    ]);
    setLoading(false);

    const incRes = incData as { total_count: number; items: IncomingLikeItem[] } | null;
    if (incRes) {
      setTotalCount(incRes.total_count ?? 0);
      setItems(incRes.items ?? []);
    }
    const sentRes = sentData as { items?: LikesSentItem[] } | LikesSentItem[] | null;
    if (Array.isArray(sentRes)) {
      setSentItems(sentRes);
    } else if (sentRes?.items) {
      setSentItems(sentRes.items);
    }
    if (Array.isArray(savedData)) {
      setSavedItems(savedData as SavedProfileItem[]);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const handleRespond = async (item: IncomingLikeItem, decision: "accept" | "decline") => {
    const { data, error } = await supabase.rpc("respond_to_connection_request", {
      p_like_id: item.like_id,
      p_decision: decision,
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    setItems((prev) => prev.filter((x) => x.like_id !== item.like_id));
    setTotalCount((c) => Math.max(0, c - 1));

    const res = data as { matched?: boolean; match_id?: string; conversation_id?: string } | null;
    if (decision === "accept" && res?.matched && res.match_id && res.conversation_id) {
      onMatchCreated({
        matchId: res.match_id,
        conversationId: res.conversation_id,
        expiresAt: null,
        firstMoverId: null,
        candidate: {
          id: item.sender_id ?? item.like_id,
          display_name: item.display_name ?? "Student",
          photo_url: item.photo_url ?? null,
        },
      });
    }
  };

  const handleConnectSaved = async (savedProf: SavedProfileItem) => {
    const { data, error } = await supabase.rpc("record_swipe", {
      p_target_id: savedProf.user_id,
      p_action: "like",
    });
    if (error) {
      setFeedback(error.message);
      return;
    }
    await supabase.rpc("toggle_saved_profile", { p_target_id: savedProf.user_id });
    setSavedItems((prev) => prev.filter((x) => x.user_id !== savedProf.user_id));

    const res = data as { matched?: boolean; match_id?: string; conversation_id?: string } | null;
    if (res?.matched && res.match_id && res.conversation_id) {
      onMatchCreated({
        matchId: res.match_id,
        conversationId: res.conversation_id,
        expiresAt: null,
        firstMoverId: null,
        candidate: {
          id: savedProf.user_id,
          display_name: savedProf.display_name,
          photo_url: savedProf.photo_url ?? null,
        },
      });
    } else {
      setFeedback(`Connection request sent to ${savedProf.display_name} (Pending).`);
      await loadRequests();
    }
  };

  const handleRemoveSaved = async (userId: string) => {
    await supabase.rpc("toggle_saved_profile", { p_target_id: userId });
    setSavedItems((prev) => prev.filter((x) => x.user_id !== userId));
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Requests"
        subtitle="Manage incoming connection requests, pending invites & saved profiles"
      />

      <main className="max-w-2xl mx-auto p-4 space-y-4">
        <div className="grid grid-cols-3 gap-1.5 p-1 bg-white border border-[#D2DDD1] rounded-2xl">
          <button
            type="button"
            onClick={() => setReqTab("received")}
            className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
              reqTab === "received" ? "bg-[#0E4F52] text-white" : "text-[#476264]"
            }`}
          >
            Incoming ({totalCount})
          </button>
          <button
            type="button"
            onClick={() => setReqTab("sent")}
            className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
              reqTab === "sent" ? "bg-[#0E4F52] text-white" : "text-[#476264]"
            }`}
          >
            Pending ({sentItems.length})
          </button>
          <button
            type="button"
            onClick={() => setReqTab("saved")}
            className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
              reqTab === "saved" ? "bg-[#0E4F52] text-white" : "text-[#476264]"
            }`}
          >
            Saved ({savedItems.length})
          </button>
        </div>

        {feedback && (
          <div className="rounded-2xl bg-[#0E4F52] text-white px-4 py-2.5 text-xs font-semibold">
            {feedback}
          </div>
        )}

        {loading ? (
          <LoadingState label="Loading campus requests..." />
        ) : reqTab === "saved" ? (
          savedItems.length === 0 ? (
            <EmptyState
              icon={<Star className="w-7 h-7 text-[#E07B0F]" />}
              title="No saved profiles yet"
              description="Tap the Star button on Discover to bookmark classmates to connect with later."
              action={
                <PrimaryActionButton onClick={() => navigate("discover")}>
                  Explore Discover
                </PrimaryActionButton>
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {savedItems.map((sp) => (
                <div
                  key={sp.user_id}
                  className="rounded-3xl border border-[#D2DDD1] bg-white p-4 space-y-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-2xl overflow-hidden bg-[#E3EBDC] shrink-0">
                      {sp.photo_url && (
                        <img src={sp.photo_url} alt={sp.display_name} className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-display font-bold text-sm truncate">{sp.display_name}</h3>
                      <p className="text-xs text-[#476264] truncate">
                        {[sp.year_of_study, sp.department].filter(Boolean).join(" · ")}
                      </p>
                      <p className="text-[11px] font-semibold text-[#0E4F52] truncate">
                        {sp.student_school || CAMPUS_NAME}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <SecondaryButton onClick={() => handleRemoveSaved(sp.user_id)} className="!py-2 !min-h-0 !text-xs">
                      Remove
                    </SecondaryButton>
                    <PrimaryActionButton onClick={() => handleConnectSaved(sp)} className="!py-2 !min-h-0 !text-xs">
                      Connect
                    </PrimaryActionButton>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : reqTab === "sent" ? (
          sentItems.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-7 h-7 text-[#0E4F52]" />}
              title="No pending requests"
              description="Students you send a connection request to appear here as Pending until they accept."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {sentItems.map((s) => (
                <div
                  key={s.like_id}
                  className="rounded-3xl border border-[#D2DDD1] bg-white p-4 flex items-center gap-3"
                >
                  <div className="w-14 h-14 rounded-2xl overflow-hidden bg-[#E3EBDC] shrink-0">
                    {s.photo_url && (
                      <img src={s.photo_url} alt={s.display_name} className="w-full h-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display font-bold text-sm truncate">
                        {s.display_name}
                      </span>
                      <VerificationBadge status={s.verification_status} compact />
                    </div>
                    <p className="text-xs text-[#476264] truncate">
                      {[s.year_of_study, s.department].filter(Boolean).join(" · ")}
                    </p>
                    <span className="inline-flex items-center gap-1 mt-1 rounded-full bg-[#EEF3E8] border border-[#D2DDD1] px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#0E4F52]">
                      <Clock className="w-3 h-3 text-[#E07B0F]" /> Pending
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : items.length === 0 ? (
          <EmptyState
            icon={<UserPlus className="w-7 h-7 text-[#0E4F52]" />}
            title="No incoming requests yet"
            description="When verified students at your college send you a connection request, you can Accept or Decline here."
            action={
              <PrimaryActionButton onClick={() => navigate("discover")}>
                Back to Discover
              </PrimaryActionButton>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {items.map((item) => (
              <div
                key={item.like_id}
                className="rounded-3xl border border-[#D2DDD1] overflow-hidden bg-white shadow-xs"
              >
                <div className="relative aspect-[4/3] bg-[#E3EBDC]">
                  {item.photo_url ? (
                    <img
                      src={item.photo_url}
                      alt={item.display_name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-display font-bold text-3xl text-[#0A2426]">
                      {(item.display_name ?? "S").slice(0, 1)}
                    </div>
                  )}
                  <span className="absolute top-3 left-3 rounded-full bg-[#0E4F52] text-white px-2.5 py-0.5 text-[10px] font-bold">
                    Verified Student
                  </span>
                </div>

                <div className="p-4 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display font-bold text-base">{item.display_name}</h3>
                    {item.verification_status && (
                      <VerificationBadge status={item.verification_status} compact />
                    )}
                  </div>
                  {(item.year_of_study || item.department) && (
                    <p className="text-xs text-[#476264] font-medium">
                      {[item.year_of_study, item.department].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {item.looking_for && item.looking_for.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {item.looking_for.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#EEF3E8] border border-[#D2DDD1] px-2 py-0.5 text-[10px] font-semibold text-[#0E4F52]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2 pt-1.5">
                    <SecondaryButton
                      onClick={() => handleRespond(item, "decline")}
                      className="!py-2 !min-h-0 !text-xs"
                    >
                      Decline
                    </SecondaryButton>
                    <PrimaryActionButton
                      onClick={() => handleRespond(item, "accept")}
                      className="!py-2 !min-h-0 !text-xs"
                    >
                      Accept
                    </PrimaryActionButton>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export const MatchCelebrationScreen: React.FC<{
  match: ActiveMatchCelebration | null;
  onOpenChat: (matchId: string, conversationId: string) => void;
  onKeepSwiping: () => void;
}> = ({ match, onOpenChat, onKeepSwiping }) => {
  const { photos } = useAuth();
  const [openingText, setOpeningText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!match) return null;

  const handleSendFirst = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openingText.trim()) return;
    setSending(true);
    setError(null);
    const { error: sendErr } = await supabase.rpc("send_chat_message", {
      p_conversation_id: match.conversationId,
      p_content: openingText.trim(),
      p_message_type: "text",
      p_metadata: {},
    });
    setSending(false);
    if (sendErr) {
      setError(sendErr.message);
      return;
    }
    onOpenChat(match.matchId, match.conversationId);
  };

  return (
    <div className="flex-1 min-h-0 bg-[#0E4F52] text-white flex flex-col items-center justify-center p-6 text-center overflow-y-auto">
      <div className="max-w-md w-full space-y-6 animate-duora-pop">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 text-[#E07B0F] px-4 py-1 text-xs font-extrabold uppercase tracking-wider">
          <Handshake className="w-3.5 h-3.5" /> New Connection
        </div>
        <h1 className="font-display font-extrabold text-4xl text-white">Two paths just met!</h1>
        <p className="text-sm text-white/85">
          You and {match.candidate.display_name} are now connected. Say hello and start collaborating!
        </p>

        <div className="flex items-center justify-center gap-4 py-2">
          <div className="w-24 h-24 rounded-full border-4 border-white shadow-lg overflow-hidden bg-white">
            {photos[0] ? (
              <img src={photos[0].public_url} alt="You" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-display font-bold text-2xl text-[#0E4F52]">
                You
              </div>
            )}
          </div>
          <div className="w-24 h-24 rounded-full border-4 border-[#E07B0F] shadow-lg overflow-hidden bg-white">
            {match.candidate.photo_url ? (
              <img
                src={match.candidate.photo_url}
                alt={match.candidate.display_name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-display font-bold text-2xl text-[#0E4F52]">
                {match.candidate.display_name.slice(0, 1)}
              </div>
            )}
          </div>
        </div>

        <div className="bg-[#EEF3E8] text-[#0A2426] rounded-3xl p-5 shadow-xl space-y-3 text-left">
          {match.candidate.opening_move?.enabled && (
            <div className="rounded-2xl bg-white border border-[#D2DDD1] p-3 text-xs">
              <span className="font-bold text-[#0E4F52] block mb-0.5">
                {match.candidate.display_name}&apos;s Campus Icebreaker
              </span>
              {match.candidate.opening_move.question}
            </div>
          )}

          <form onSubmit={handleSendFirst} className="space-y-3">
            <input
              type="text"
              value={openingText}
              onChange={(e) => setOpeningText(e.target.value)}
              placeholder={`Say hello to ${match.candidate.display_name}...`}
              className="w-full rounded-2xl border border-[#D2DDD1] bg-white px-3.5 py-2.5 text-sm"
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <PrimaryActionButton type="submit" loading={sending}>
              Send First Message
            </PrimaryActionButton>
          </form>

          <SecondaryButton onClick={onKeepSwiping}>Keep Discovering</SecondaryButton>
        </div>
      </div>
    </div>
  );
};

export const MatchListScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onOpenChat: (matchId: string, conversationId: string) => void;
  onInspectProfile?: (candidate: DiscoveryCandidate) => void;
}> = ({ navigate, onOpenChat, onInspectProfile }) => {
  const { user, profile } = useAuth();
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);

  const loadConnections = useCallback(async () => {
    if (!user) return;
    setLoading(true);

    const { data: matchRows } = await supabase
      .from("matches")
      .select("*")
      .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
      .neq("status", "unmatched")
      .order("created_at", { ascending: false });

    const list = (matchRows as MatchRecord[]) ?? [];
    if (list.length === 0) {
      setMatches([]);
      setLoading(false);
      return;
    }

    const peerIds = list.map((m) => (m.user1_id === user.id ? m.user2_id : m.user1_id));
    const matchIds = list.map((m) => m.id);

    const [{ data: profilesData }, { data: photosData }, { data: convData }] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name, year_of_study, department, student_school, verification_status, opening_move")
        .in("id", peerIds),
      supabase
        .from("profile_photos")
        .select("user_id, public_url, position")
        .in("user_id", peerIds)
        .order("position", { ascending: true }),
      supabase.from("conversations").select("*").in("match_id", matchIds),
    ]);

    const profileMap = new Map((profilesData ?? []).map((p) => [p.id, p]));
    const photoMap = new Map<string, string>();
    for (const ph of photosData ?? []) {
      if (!photoMap.has(ph.user_id)) photoMap.set(ph.user_id, ph.public_url);
    }
    const convMap = new Map((convData ?? []).map((c) => [c.match_id, c]));

    const hydrated: MatchRecord[] = list.map((m) => {
      const pid = m.user1_id === user.id ? m.user2_id : m.user1_id;
      const peerProf = profileMap.get(pid);
      return {
        ...m,
        peer: peerProf
          ? {
              id: peerProf.id,
              display_name: peerProf.display_name,
              year_of_study: peerProf.year_of_study,
              department: peerProf.department,
              student_school: peerProf.student_school,
              verification_status: peerProf.verification_status,
              opening_move: peerProf.opening_move,
              photo_url: photoMap.get(pid) ?? null,
            }
          : undefined,
        conversation: convMap.get(m.id),
      };
    });

    setMatches(hydrated);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    loadConnections();
  }, [loadConnections]);

  const ongoing = useMemo(() => matches.filter((m) => m.status !== "expired"), [matches]);

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Connections"
        subtitle="Accepted friends & study partners on campus"
        rightAction={
          <button
            type="button"
            onClick={() => setQrOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-white border border-[#D2DDD1] px-3 py-1.5 text-xs font-bold text-[#0E4F52] cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" /> Campus QR
          </button>
        }
      />

      <main className="max-w-2xl mx-auto p-4 space-y-5">
        {qrOpen && user && (
          <CampusQrPanel
            userId={user.id}
            displayName={profile?.display_name || "duora Student"}
            yearOfStudy={profile?.year_of_study}
            department={profile?.department}
            studentSchool={profile?.student_school}
            onClose={() => setQrOpen(false)}
            onOpenStudentProfile={onInspectProfile}
            onConnectionChanged={loadConnections}
          />
        )}

        {loading ? (
          <LoadingState label="Loading your connections..." />
        ) : ongoing.length === 0 ? (
          <EmptyState
            icon={<Users className="w-7 h-7 text-[#0E4F52]" />}
            title="No connections yet"
            description="Send a connection request on Discover or accept an incoming request to unlock chat."
            action={
              <PrimaryActionButton onClick={() => navigate("discover")}>
                Explore Discover
              </PrimaryActionButton>
            }
          />
        ) : (
          <section className="space-y-2.5">
            <h2 className="font-display font-bold text-xs uppercase tracking-wider text-[#476264]">
              Campus Connections ({ongoing.length})
            </h2>
            {ongoing.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => m.conversation?.id && onOpenChat(m.id, m.conversation.id)}
                className="w-full rounded-2xl border border-[#D2DDD1] bg-white p-3.5 flex items-center justify-between hover:bg-[#E3EBDC]/60 transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-full overflow-hidden bg-[#E3EBDC] shrink-0">
                    {m.peer?.photo_url ? (
                      <img
                        src={m.peer.photo_url}
                        alt={m.peer.display_name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-bold text-[#0E4F52]">
                        {m.peer?.display_name.slice(0, 1) ?? "?"}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm flex items-center gap-1.5">
                      <span className="truncate">{m.peer?.display_name ?? "Student"}</span>
                      <Check className="w-3.5 h-3.5 text-[#0E4F52] shrink-0" />
                    </div>
                    <p className="text-xs text-[#476264] truncate">
                      {[m.peer?.year_of_study, m.peer?.department].filter(Boolean).join(" · ") ||
                        m.peer?.student_school ||
                        "Tap to open chat"}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#0E4F52] shrink-0" />
              </button>
            ))}
          </section>
        )}
      </main>
    </div>
  );
};
