import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  Camera,
  CheckCircle2,
  ChevronRight,
  Edit3,
  Eye,
  Fingerprint,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import {
  CAMPUS_NAME,
  LOOKING_FOR_OPTIONS,
  OPENING_MOVE_PRESETS,
  PROFILE_PROMPT_QUESTIONS,
  VERIFICATION_POSES,
  YEAR_OPTIONS,
} from "../lib/constants";
import {
  computeProfileCompleteness,
  computeSnoozeUntil,
} from "../lib/domain";
import {
  detectWebAuthnSupport,
  hashSecuritySecret,
  saveBiometricHint,
} from "../lib/security";
import { LogoutConfirmationModal } from "../components/SecurityModals";
import {
  DepartmentInput,
  PrimaryActionButton,
  ScreenHeader,
  SecondaryButton,
  VerificationBadge,
} from "../components/DuoraUI";
import type {
  OpeningMoveConfig,
  ProfileInsights,
  PromptEntry,
  ScreenId,
  SubscriptionPlan,
} from "../types/duora";

export const ProfileScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const {
    user,
    profile,
    photos,
    settings,
    userInterests,
    isAdmin,
    unreadNotifications,
    signOut,
  } = useAuth();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [insights, setInsights] = useState<ProfileInsights | null>(null);

  useEffect(() => {
    supabase.rpc("get_profile_insights").then(({ data }) => {
      if (data) setInsights(data as ProfileInsights);
    });
  }, []);

  const completeness = computeProfileCompleteness(profile, photos.length, userInterests.length);

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Profile"
        subtitle={
          [profile?.year_of_study, profile?.department].filter(Boolean).join(" · ") ||
          profile?.student_school ||
          CAMPUS_NAME
        }
        rightAction={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("notifications")}
              className="relative p-2 rounded-full bg-white border border-[#D2DDD1] hover:bg-[#E3EBDC] cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4 text-[#0E4F52]" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#E07B0F] text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadNotifications}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className="p-2 rounded-full bg-white border border-[#D2DDD1] hover:bg-[#E3EBDC] cursor-pointer"
              aria-label="Preview profile card"
            >
              <Eye className="w-4 h-4 text-[#0E4F52]" />
            </button>
          </div>
        }
      />

      <main className="max-w-2xl mx-auto p-4 space-y-5">
        {/* Profile Header Card */}
        <section className="rounded-3xl bg-[#0E4F52] text-white p-5 shadow-md flex items-center gap-4">
          <div className="relative w-20 h-20 rounded-full overflow-hidden border-[3px] border-white shadow-sm bg-white shrink-0">
            {photos[0] ? (
              <img
                src={photos[0].public_url}
                alt={profile?.display_name ?? "Profile"}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center font-display font-extrabold text-3xl text-[#0E4F52]">
                {profile?.display_name?.slice(0, 1) || "d"}
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="font-display font-extrabold text-xl text-white truncate">
                {profile?.display_name || "Student"}
              </h2>
              {profile && <VerificationBadge status={profile.verification_status} compact />}
            </div>
            <p className="text-xs text-white/85 truncate">
              {[profile?.year_of_study, profile?.department].filter(Boolean).join(" · ") || CAMPUS_NAME}
            </p>
            <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden mt-1.5">
              <div
                className="h-full bg-[#E07B0F] rounded-full"
                style={{ width: `${completeness}%` }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate("edit_profile")}
            className="shrink-0 rounded-full bg-[#E07B0F] text-white px-3.5 py-2 text-xs font-bold shadow-xs hover:bg-[#C96C0B] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" /> Edit
          </button>
        </section>

        {previewOpen && profile && (
          <section className="rounded-3xl border-2 border-[#E07B0F] p-5 space-y-3 bg-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#0E4F52]">
                Campus Card Preview
              </span>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="text-xs text-[#476264] hover:underline cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="font-display font-bold text-lg">{profile.display_name}</p>
            <p className="text-xs text-[#476264]">
              {[profile.year_of_study, profile.department, profile.student_school]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {profile.bio && <p className="text-sm text-[#0A2426]">{profile.bio}</p>}
            {profile.prompts?.[0] && (
              <div className="rounded-2xl bg-[#EEF3E8] p-3 text-xs">
                <strong className="block text-[#476264]">{profile.prompts[0].question}</strong>
                {profile.prompts[0].answer}
              </div>
            )}
          </section>
        )}

        {/* Optional Interests & Hobbies Friendly Reminder */}
        {(userInterests.length === 0 || !(profile?.hobbies?.length)) && (
          <section className="rounded-3xl border border-[#E07B0F]/40 bg-white p-4 flex items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-bold text-[#0E4F52] inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#E07B0F]" />
                Complete your interests &amp; hobbies
              </p>
              <p className="text-[11px] text-[#476264]">
                Students who list hobbies &amp; campus activities connect faster.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("interest_selection")}
              className="shrink-0 rounded-full bg-[#E07B0F] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Update
            </button>
          </section>
        )}

        {/* 100% Free Campus Community Notice */}
        <section className="rounded-3xl border border-[#D2DDD1] p-4 bg-white space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E4F52]">
            <GraduationCap className="w-4 h-4 text-[#E07B0F]" />
            {profile?.student_school || CAMPUS_NAME} · Always Free
          </div>
          <p className="text-xs text-[#476264]">
            Connection requests, saving profiles, campus chats, blocking &amp; reporting are 100% free for verified students.
          </p>
        </section>

        {/* Campus Insights Dashboard */}
        {insights && (
          <section className="rounded-3xl border border-[#D2DDD1] p-4 bg-white space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-[#476264]">
              Campus Activity
            </span>
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { label: "Requests In", val: insights.likes_received },
                { label: "Sent", val: insights.likes_sent },
                { label: "Connections", val: insights.total_matches },
                { label: "Active Chats", val: insights.active_conversations },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-[#EEF3E8] py-2.5 px-1">
                  <div className="font-display font-extrabold text-lg text-[#0A2426]">{stat.val}</div>
                  <div className="text-[10px] font-semibold text-[#476264]">{stat.label}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Navigation Menu List */}
        <section className="rounded-3xl border border-[#D2DDD1] divide-y divide-[#D2DDD1]/60 overflow-hidden bg-white">
          {[
            {
              icon: <Edit3 className="w-4 h-4 text-[#0E4F52]" />,
              label: "Edit Campus Profile & Prompts",
              target: "edit_profile" as ScreenId,
            },
            {
              icon: <Camera className="w-4 h-4 text-[#0E4F52]" />,
              label: `Manage Photos (${photos.length}/6)`,
              target: "photo_upload" as ScreenId,
            },
            {
              icon: <SlidersHorizontal className="w-4 h-4 text-[#0E4F52]" />,
              label: "Campus Discovery Preferences",
              target: "discovery_settings" as ScreenId,
            },
            {
              icon: <ShieldCheck className="w-4 h-4 text-[#0E4F52]" />,
              label: "College Email & Photo Verification",
              target: "verification" as ScreenId,
            },
            {
              icon: <Shield className="w-4 h-4 text-[#0E4F52]" />,
              label: "Safety, Snooze & Privacy",
              target: "safety_settings" as ScreenId,
            },
            {
              icon: <KeyRound className="w-4 h-4 text-[#0E4F52]" />,
              label: "Security Center & PIN Lock",
              target: "security_center" as ScreenId,
            },
            {
              icon: <HelpCircle className="w-4 h-4 text-[#0E4F52]" />,
              label: "Privacy, Terms & Campus Guidelines",
              target: "help_support" as ScreenId,
            },
            ...(isAdmin
              ? [
                  {
                    icon: <Lock className="w-4 h-4 text-[#0A2426]" />,
                    label: "Admin & Moderation Dashboard",
                    target: "admin_dashboard" as ScreenId,
                  },
                ]
              : []),
            {
              icon: <Trash2 className="w-4 h-4 text-red-600" />,
              label: "Deactivate or Delete Account",
              target: "account_deletion" as ScreenId,
            },
          ].map((row) => (
            <button
              key={row.target}
              type="button"
              onClick={() => navigate(row.target)}
              className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-neutral-50 transition text-left cursor-pointer"
            >
              <span className="flex items-center gap-3 text-sm font-medium">
                {row.icon}
                {row.label}
              </span>
              <ChevronRight className="w-4 h-4 text-[#476264]" />
            </button>
          ))}
        </section>

        <SecondaryButton onClick={() => setLogoutModalOpen(true)}>
          <span className="inline-flex items-center justify-center gap-2">
            <LogOut className="w-4 h-4" /> Sign Out
          </span>
        </SecondaryButton>

        <LogoutConfirmationModal
          open={logoutModalOpen}
          email={user?.email ?? ""}
          biometricAlreadyEnabled={Boolean(settings?.privacy_settings?.biometric_enabled)}
          onClose={() => setLogoutModalOpen(false)}
          onManageLoginMethods={() => navigate("security_center")}
          onEnableBiometricAndLogout={async () => {
            if (user?.email) {
              saveBiometricHint({
                email: user.email,
                displayName: profile?.display_name ?? "Member",
                method: detectWebAuthnSupport() ? "Biometrics / Passkey" : "Quick Login",
              });
            }
            await supabase.rpc("set_security_pin_hash", {
              p_pin_hash: null,
              p_biometric_enabled: true,
              p_require_pin_on_launch: Boolean(settings?.privacy_settings?.require_pin_on_launch),
            });
            setLogoutModalOpen(false);
            await signOut();
          }}
          onConfirmLogout={async () => {
            setLogoutModalOpen(false);
            await signOut();
          }}
        />
      </main>
    </div>
  );
};

export const EditProfileScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onBack: () => void;
}> = ({ navigate, onBack }) => {
  const { user, profile, refreshAll } = useAuth();
  const [displayName, setDisplayName] = useState(profile?.display_name ?? "");
  const [yearOfStudy, setYearOfStudy] = useState(profile?.year_of_study || "3rd Year");
  const [department, setDepartment] = useState(profile?.department || "Computer Science");
  const [lookingFor, setLookingFor] = useState<string[]>(profile?.looking_for ?? ["Projects", "Clubs"]);
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [promptsList, setPromptsList] = useState<PromptEntry[]>(
    profile?.prompts?.length
      ? profile.prompts.slice(0, 3)
      : [{ question: PROFILE_PROMPT_QUESTIONS[0], answer: "" }]
  );
  const [openingMovesList, setOpeningMovesList] = useState<OpeningMoveConfig[]>(
    profile?.opening_moves?.length
      ? profile.opening_moves.slice(0, 3)
      : [
          {
            enabled: profile?.opening_move?.enabled ?? false,
            question: profile?.opening_move?.question ?? OPENING_MOVE_PRESETS[0],
            type: "text",
          },
        ]
  );
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const toggleArr = (arr: string[], setArr: (v: string[]) => void, val: string) => {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setSavedMsg(null);
    const cleanedPrompts = promptsList.filter((p) => p.answer.trim().length > 0).slice(0, 3);
    const cleanedMoves = openingMovesList.filter((m) => m.question.trim().length > 0).slice(0, 3);
    const primaryMove = cleanedMoves[0] ?? { enabled: false, question: "", type: "text" as const };
    const { error } = await supabase
      .from("profiles")
      .update({
        display_name: displayName.trim(),
        year_of_study: yearOfStudy,
        department: department.trim() || "Other",
        looking_for: lookingFor,
        bio: bio.trim(),
        prompts: cleanedPrompts,
        opening_move: primaryMove,
        opening_moves: cleanedMoves,
      })
      .eq("id", user.id);

    setSaving(false);
    if (!error) {
      await refreshAll();
      setSavedMsg("Campus profile updated.");
    }
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Edit Campus Profile"
        onBack={onBack}
        rightAction={
          <button
            type="button"
            onClick={() => navigate("interest_selection")}
            className="text-xs font-bold text-[#0E4F52] hover:underline cursor-pointer"
          >
            Edit Interests
          </button>
        }
      />

      <form onSubmit={handleSave} className="max-w-xl mx-auto p-4 space-y-5">
        <div className="rounded-3xl bg-white border border-[#D2DDD1] p-4 space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-2xl border border-[#D2DDD1] px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Year of Study</label>
              <select
                value={yearOfStudy}
                onChange={(e) => setYearOfStudy(e.target.value)}
                className="w-full rounded-2xl border border-[#D2DDD1] px-3 py-2 text-sm bg-white"
              >
                {YEAR_OPTIONS.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Department / Course</label>
              <DepartmentInput value={department} onChange={setDepartment} />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">College</label>
            <div className="rounded-2xl bg-[#EEF3E8] border border-[#D2DDD1] px-3.5 py-2 text-xs font-bold text-[#0E4F52]">
              {profile?.student_school || CAMPUS_NAME}{" "}
              {profile?.student_verified ? "· Verified Student" : "· Unverified"}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Looking for</label>
            <div className="flex flex-wrap gap-1.5">
              {LOOKING_FOR_OPTIONS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleArr(lookingFor, setLookingFor, tag)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    lookingFor.includes(tag)
                      ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                      : "bg-white border-[#D2DDD1] text-[#0A2426]"
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">About</label>
            <textarea
              rows={3}
              maxLength={350}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-2xl border border-[#D2DDD1] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        {/* Up to 3 Campus Prompts */}
        <div className="rounded-3xl bg-white border border-[#D2DDD1] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-bold">Campus Prompts ({promptsList.length}/3)</label>
            {promptsList.length < 3 && (
              <button
                type="button"
                onClick={() =>
                  setPromptsList((prev) => [
                    ...prev,
                    { question: PROFILE_PROMPT_QUESTIONS[prev.length % PROFILE_PROMPT_QUESTIONS.length], answer: "" },
                  ])
                }
                className="text-xs font-bold text-[#0E4F52] hover:underline cursor-pointer"
              >
                + Add Prompt
              </button>
            )}
          </div>
          {promptsList.map((pr, idx) => (
            <div key={idx} className="space-y-1.5 rounded-xl bg-[#EEF3E8] p-3">
              <select
                value={pr.question}
                onChange={(e) =>
                  setPromptsList((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, question: e.target.value } : item))
                  )
                }
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-1.5 text-xs bg-white"
              >
                {PROFILE_PROMPT_QUESTIONS.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
              <textarea
                rows={2}
                value={pr.answer}
                onChange={(e) =>
                  setPromptsList((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, answer: e.target.value } : item))
                  )
                }
                placeholder="Your answer..."
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-1.5 text-xs bg-white"
              />
            </div>
          ))}
        </div>

        {/* Campus Icebreakers */}
        <div className="rounded-3xl bg-white border border-[#D2DDD1] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Campus Icebreakers ({openingMovesList.length}/3)</span>
            {openingMovesList.length < 3 && (
              <button
                type="button"
                onClick={() =>
                  setOpeningMovesList((prev) => [
                    ...prev,
                    {
                      enabled: true,
                      question: OPENING_MOVE_PRESETS[prev.length % OPENING_MOVE_PRESETS.length],
                      type: "text",
                    },
                  ])
                }
                className="text-xs font-bold text-[#0E4F52] hover:underline cursor-pointer"
              >
                + Add Icebreaker
              </button>
            )}
          </div>
          {openingMovesList.map((mv, idx) => (
            <div key={idx} className="space-y-2 rounded-xl bg-[#EEF3E8] p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold">Icebreaker #{idx + 1}</span>
                <input
                  type="checkbox"
                  checked={mv.enabled}
                  onChange={(e) =>
                    setOpeningMovesList((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, enabled: e.target.checked } : item
                      )
                    )
                  }
                  className="accent-[#0E4F52]"
                />
              </div>
              <input
                type="text"
                value={mv.question}
                onChange={(e) =>
                  setOpeningMovesList((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, question: e.target.value } : item))
                  )
                }
                className="w-full rounded-xl border border-[#D2DDD1] px-3 py-1.5 text-xs bg-white"
              />
            </div>
          ))}
        </div>

        {savedMsg && <p className="text-xs font-semibold text-[#0E4F52]">{savedMsg}</p>}
        <PrimaryActionButton type="submit" loading={saving}>
          Save Profile Changes
        </PrimaryActionButton>
      </form>
    </div>
  );
};

export const DiscoverySettingsScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onBack: () => void;
}> = ({ onBack }) => {
  const { user, profile, preferences, settings, refreshAll } = useAuth();
  const [lookingFor, setLookingFor] = useState<string[]>(
    profile?.looking_for ?? preferences?.relationship_intentions ?? []
  );
  const [visibleInDiscovery, setVisibleInDiscovery] = useState(
    settings?.discovery_visibility ?? true
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const toggle = (arr: string[], setArr: (v: string[]) => void, item: string) => {
    setArr(arr.includes(item) ? arr.filter((i) => i !== item) : [...arr, item]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setMsg(null);
    await Promise.all([
      supabase.from("profiles").update({ looking_for: lookingFor }).eq("id", user.id),
      supabase.from("preferences").upsert({
        user_id: user.id,
        relationship_intentions: lookingFor,
      }),
      supabase
        .from("user_settings")
        .upsert({ user_id: user.id, discovery_visibility: visibleInDiscovery }),
    ]);
    await refreshAll();
    setSaving(false);
    setMsg("Campus discovery preferences saved.");
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Campus Preferences"
        subtitle={profile?.student_school || CAMPUS_NAME}
        onBack={onBack}
      />

      <form onSubmit={handleSave} className="max-w-xl mx-auto p-4 space-y-5">
        <div className="rounded-3xl bg-white border border-[#D2DDD1] p-5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264]">
            What are you looking for?
          </h3>
          <div className="flex flex-wrap gap-2">
            {LOOKING_FOR_OPTIONS.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => toggle(lookingFor, setLookingFor, tag)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                  lookingFor.includes(tag)
                    ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                    : "bg-white border-[#D2DDD1] text-[#0A2426]"
                }`}
              >
                {tag}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between pt-2 text-xs font-semibold">
            <span>Show my profile in campus Discover</span>
            <input
              type="checkbox"
              checked={visibleInDiscovery}
              onChange={(e) => setVisibleInDiscovery(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>
          <p className="text-[11px] text-[#476264]">
            Only verified students at {profile?.student_school || CAMPUS_NAME} appear in your feed.
          </p>
        </div>

        {msg && <p className="text-xs font-semibold text-[#0E4F52]">{msg}</p>}
        <PrimaryActionButton type="submit" loading={saving}>
          Save Preferences
        </PrimaryActionButton>
      </form>
    </div>
  );
};

export const SafetySettingsScreen: React.FC<{
  navigate: (s: ScreenId) => void;
  onBack: () => void;
}> = ({ navigate, onBack }) => {
  const { user, profile, settings, refreshAll } = useAuth();
  const [incognito, setIncognito] = useState(settings?.privacy_settings?.incognito ?? false);
  const [hideNameInitial, setHideNameInitial] = useState(
    settings?.privacy_settings?.hide_name_initial ?? false
  );
  const [showOnline, setShowOnline] = useState(
    settings?.privacy_settings?.show_online_status ?? true
  );
  const [snoozePreset, setSnoozePreset] = useState<"24h" | "72h" | "1w" | "indefinite">("24h");
  const [consentAnalytics, setConsentAnalytics] = useState(true);
  const [notifPrefs, setNotifPrefs] = useState(
    settings?.notification_preferences ?? {
      new_likes: true,
      new_matches: true,
      new_messages: true,
      match_expiring: true,
      push_enabled: true,
      email_enabled: false,
    }
  );
  const [blockedRows, setBlockedRows] = useState<Array<{ id: string; blocked_id: string }>>([]);
  const [blockedContacts, setBlockedContacts] = useState<
    Array<{ id: string; contact_label: string }>
  >([]);
  const [newContactLabel, setNewContactLabel] = useState("");
  const [appealText, setAppealText] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadBlocks = useCallback(async () => {
    if (!user) return;
    const [{ data }, { data: bcRows }] = await Promise.all([
      supabase.from("blocks").select("id, blocked_id").eq("blocker_id", user.id),
      supabase.from("blocked_contacts").select("id, contact_label").eq("blocker_id", user.id),
    ]);
    setBlockedRows((data as Array<{ id: string; blocked_id: string }>) ?? []);
    setBlockedContacts((bcRows as Array<{ id: string; contact_label: string }>) ?? []);
  }, [user]);

  useEffect(() => {
    loadBlocks();
  }, [loadBlocks]);

  const handleSavePrivacy = async () => {
    if (!user) return;
    await supabase.from("user_settings").upsert({
      user_id: user.id,
      privacy_settings: {
        ...(settings?.privacy_settings ?? {}),
        incognito,
        hide_name_initial: hideNameInitial,
        show_distance: false,
        show_online_status: showOnline,
        consent_analytics: consentAnalytics,
      },
      notification_preferences: notifPrefs,
    });
    await refreshAll();
    setStatusMsg("Privacy, consent & notification preferences updated.");
  };

  const handleToggleSnooze = async () => {
    if (!user || !profile) return;
    const enabling = profile.account_status !== "snoozed";
    const nextStatus = enabling ? "snoozed" : "active";
    const snoozeUntil = enabling ? computeSnoozeUntil(snoozePreset) : null;
    await Promise.all([
      supabase.from("profiles").update({ account_status: nextStatus }).eq("id", user.id),
      supabase.from("user_settings").upsert({
        user_id: user.id,
        privacy_settings: {
          ...(settings?.privacy_settings ?? {}),
          snooze_until: snoozeUntil,
          snooze_status: enabling ? `Snoozed (${snoozePreset})` : "",
        },
      }),
    ]);
    await refreshAll();
    setStatusMsg(
      enabling
        ? `Snooze Mode enabled (${snoozePreset}). Existing chats remain open.`
        : "Welcome back! Profile active in discovery."
    );
  };

  const handleAddBlockedContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newContactLabel.trim()) return;
    const raw = newContactLabel.trim().toLowerCase();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    const hash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    await supabase.from("blocked_contacts").insert({
      blocker_id: user.id,
      contact_label: newContactLabel.trim(),
      contact_hash: hash,
    });
    setNewContactLabel("");
    await loadBlocks();
    setStatusMsg("Contact added to privacy exclusion list.");
  };

  const handleUnblock = async (blockId: string) => {
    await supabase.from("blocks").delete().eq("id", blockId);
    await loadBlocks();
  };

  const handleAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !appealText.trim()) return;
    await supabase
      .from("moderation_appeals")
      .insert({ user_id: user.id, reason: appealText.trim() });
    setAppealText("");
    setStatusMsg("Moderation appeal submitted for review.");
  };

  return (
    <div className="min-h-full bg-white text-[#0A2426] pb-6">
      <ScreenHeader title="Safety & Privacy" subtitle="Controls always free to all members" onBack={onBack} />

      <main className="max-w-xl mx-auto p-4 space-y-5">
        {/* Timed Snooze Card */}
        <section className="rounded-3xl border border-neutral-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-sm">
                Snooze Mode ({profile?.account_status === "snoozed" ? "Paused" : "Active"})
              </h3>
              <p className="text-xs text-[#476264]">
                Temporarily pause discovery for a preset window without losing existing chats.
              </p>
            </div>
            <SecondaryButton onClick={handleToggleSnooze} className="!w-auto !px-4 !py-2 !text-xs">
              {profile?.account_status === "snoozed" ? "Resume" : "Snooze"}
            </SecondaryButton>
          </div>
          {profile?.account_status !== "snoozed" && (
            <div className="flex flex-wrap gap-2">
              {(["24h", "72h", "1w", "indefinite"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSnoozePreset(p)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    snoozePreset === p
                      ? "bg-[#E07B0F] border-[#0E4F52] text-white"
                      : "bg-white border-neutral-200"
                  }`}
                >
                  {p === "indefinite" ? "Until turned off" : p}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Privacy & Notification Toggles */}
        <section className="rounded-3xl border border-neutral-200 p-5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264]">
            Visibility & Privacy
          </h3>
          <label className="flex items-center justify-between text-xs font-medium">
            <span>Incognito Mode</span>
            <input
              type="checkbox"
              checked={incognito}
              onChange={(e) => setIncognito(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>
          <label className="flex items-center justify-between text-xs font-medium">
            <span>Hide full first name (show initial only)</span>
            <input
              type="checkbox"
              checked={hideNameInitial}
              onChange={(e) => setHideNameInitial(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>
          <label className="flex items-center justify-between text-xs font-medium">
            <span>Show online status to connections</span>
            <input
              type="checkbox"
              checked={showOnline}
              onChange={(e) => setShowOnline(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>
          <label className="flex items-center justify-between text-xs font-medium">
            <span>Show active status</span>
            <input
              type="checkbox"
              checked={showOnline}
              onChange={(e) => setShowOnline(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>
          <label className="flex items-center justify-between text-xs font-medium">
            <span>Allow privacy-safe diagnostic analytics (Consent)</span>
            <input
              type="checkbox"
              checked={consentAnalytics}
              onChange={(e) => setConsentAnalytics(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>

          <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264] pt-2">
            Notifications
          </h3>
          {(
            [
              ["new_likes", "New incoming likes"],
              ["new_matches", "New matches"],
              ["new_messages", "New messages"],
              ["match_expiring", "Match timer expiring warnings"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between text-xs font-medium">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={notifPrefs[key]}
                onChange={(e) => setNotifPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                className="accent-[#0E4F52]"
              />
            </label>
          ))}

          {statusMsg && <p className="text-xs font-semibold text-emerald-700">{statusMsg}</p>}
          <PrimaryActionButton onClick={handleSavePrivacy}>Save Safety Preferences</PrimaryActionButton>
        </section>

        {/* Blocked Users */}
        <section className="rounded-3xl border border-neutral-200 p-5 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264]">
            Blocked Accounts ({blockedRows.length})
          </h3>
          {blockedRows.length === 0 ? (
            <p className="text-xs text-[#476264]">You have not blocked any accounts.</p>
          ) : (
            blockedRows.map((b) => (
              <div key={b.id} className="flex items-center justify-between text-xs py-1">
                <span className="font-mono text-[#476264]">{b.blocked_id.slice(0, 12)}...</span>
                <button
                  type="button"
                  onClick={() => handleUnblock(b.id)}
                  className="text-[#0A2426] font-bold hover:underline cursor-pointer"
                >
                  Unblock
                </button>
              </div>
            ))
          )}
        </section>

        {/* Blocked Contacts Privacy Shield */}
        <section className="rounded-3xl border border-neutral-200 p-5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#476264]">
            Block Phone / Email Contacts ({blockedContacts.length})
          </h3>
          <form onSubmit={handleAddBlockedContact} className="flex gap-2">
            <input
              type="text"
              value={newContactLabel}
              onChange={(e) => setNewContactLabel(e.target.value)}
              placeholder="Phone number or email to exclude..."
              className="flex-1 rounded-xl border border-neutral-200 px-3 py-1.5 text-xs"
            />
            <PrimaryActionButton type="submit" className="!w-auto !py-1.5 !px-4 !text-xs">
              Block
            </PrimaryActionButton>
          </form>
          {blockedContacts.map((c) => (
            <div key={c.id} className="flex items-center justify-between text-xs">
              <span>{c.contact_label}</span>
              <button
                type="button"
                onClick={async () => {
                  await supabase.from("blocked_contacts").delete().eq("id", c.id);
                  await loadBlocks();
                }}
                className="text-[#0A2426] font-bold hover:underline cursor-pointer"
              >
                Remove
              </button>
            </div>
          ))}
        </section>

        {/* Moderation Appeal */}
        <form onSubmit={handleAppeal} className="rounded-3xl border border-neutral-200 p-5 space-y-3">
          <h3 className="font-display font-bold text-sm">Submit Moderation Appeal</h3>
          <textarea
            rows={2}
            value={appealText}
            onChange={(e) => setAppealText(e.target.value)}
            placeholder="Explain why an account restriction or photo decision should be reviewed..."
            className="w-full rounded-2xl border border-neutral-200 px-3 py-2 text-xs"
          />
          <div className="flex gap-2">
            <SecondaryButton type="button" onClick={() => navigate("help_support")}>
              Safety Guidelines
            </SecondaryButton>
            <PrimaryActionButton type="submit">Send Appeal</PrimaryActionButton>
          </div>
        </form>
      </main>
    </div>
  );
};

export const VerificationScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { user, profile, refreshAll } = useAuth();
  const [method, setMethod] = useState<"photo_selfie" | "id_document" | "student">("student");
  const [poseIdx, setPoseIdx] = useState(0);
  const [eduEmail, setEduEmail] = useState(profile?.college_email ?? "");
  const [schoolName, setSchoolName] = useState(profile?.student_school || CAMPUS_NAME);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleSelfieOrDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user || !e.target.files?.[0] || method === "student") return;
    const file = e.target.files[0];
    setUploading(true);
    setErr(null);
    setMsg(null);
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const path = `${user.id}/verify-${method}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("verification-selfies")
        .upload(path, file, { upsert: true, contentType: file.type || "image/jpeg" });
      if (upErr) throw upErr;

      const { error: dbErr } = await supabase.from("verifications").insert({
        user_id: user.id,
        verification_type: method,
        pose_prompt:
          method === "id_document" ? "Government photo ID check" : VERIFICATION_POSES[poseIdx],
        storage_path: path,
        status: "pending",
      });
      if (dbErr) throw dbErr;

      await supabase
        .from("profiles")
        .update({ verification_status: "pending" })
        .eq("id", user.id);

      await refreshAll();
      setMsg(
        method === "id_document"
          ? "Government ID verification submitted securely for review!"
          : "Verification selfie submitted! A moderator will review your pose shortly."
      );
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleStudentVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploading(true);
    setErr(null);
    setMsg(null);
    const { data, error: stuErr } = await supabase.rpc("verify_campus_email", {
      p_college_email: eduEmail.trim(),
      p_college_name: schoolName.trim() || CAMPUS_NAME,
    });
    setUploading(false);
    if (stuErr) {
      setErr(stuErr.message);
      return;
    }
    await refreshAll();
    setMsg(`Verified Student badge activated for ${(data as { student_school: string }).student_school}!`);
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader title="Campus Verification" subtitle="College email & photo verification" onBack={onBack} />

      <main className="max-w-lg mx-auto p-4 space-y-5">
        <div className="rounded-3xl bg-[#0E4F52] text-white p-6 space-y-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#E07B0F]" />
            <h2 className="font-display font-bold text-xl text-white">
              {profile?.student_verified ? "Verified Student" : "Verification Needed"}
            </h2>
          </div>
          <p className="text-xs text-white/85">
            Only verified students from {profile?.student_school || CAMPUS_NAME} can discover and connect on duora.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 p-1 bg-white border border-[#D2DDD1] rounded-2xl">
          {(
            [
              ["student", "College Email"],
              ["photo_selfie", "Selfie Pose"],
              ["id_document", "Student ID"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMethod(id)}
              className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                method === id ? "bg-white shadow text-[#0A2426]" : "text-[#476264]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {method === "student" ? (
          <form onSubmit={handleStudentVerify} className="rounded-3xl border border-neutral-200 p-6 space-y-3">
            <h3 className="font-display font-bold text-base">Student Campus Verification</h3>
            <input
              type="text"
              required
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="University or college name"
              className="w-full rounded-2xl border border-neutral-200 px-3.5 py-2.5 text-sm"
            />
            <input
              type="email"
              required
              value={eduEmail}
              onChange={(e) => setEduEmail(e.target.value)}
              placeholder="you@university.edu"
              className="w-full rounded-2xl border border-neutral-200 px-3.5 py-2.5 text-sm"
            />
            {err && <p className="text-xs text-red-600">{err}</p>}
            {msg && <p className="text-xs font-semibold text-emerald-700">{msg}</p>}
            <PrimaryActionButton type="submit" loading={uploading}>
              Verify Student Status
            </PrimaryActionButton>
          </form>
        ) : (
          <div className="rounded-3xl border border-neutral-200 p-6 space-y-4">
            {method === "photo_selfie" ? (
              <>
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-base">Pose Challenge</h3>
                  <button
                    type="button"
                    onClick={() => setPoseIdx((i) => (i + 1) % VERIFICATION_POSES.length)}
                    className="text-xs font-bold text-[#0A2426] hover:underline cursor-pointer"
                  >
                    Switch pose
                  </button>
                </div>
                <div className="rounded-2xl bg-[#E07B0F]/35 border border-[#0E4F52]/20 p-4 text-sm font-medium">
                  {VERIFICATION_POSES[poseIdx]}
                </div>
              </>
            ) : (
              <div>
                <h3 className="font-display font-bold text-base">Government ID Check</h3>
                <p className="text-xs text-[#476264] mt-1">
                  Upload a clear photo of your ID document to earn the elevated ID Verified badge.
                </p>
              </div>
            )}

            <label className="block rounded-2xl border-2 border-dashed border-neutral-300 p-6 text-center hover:border-[#E07B0F] cursor-pointer transition">
              <Upload className="w-6 h-6 mx-auto mb-2 text-[#0A2426]" />
              <span className="text-xs font-bold">
                {uploading
                  ? "Uploading encrypted verification..."
                  : method === "id_document"
                  ? "Upload Government ID Photo"
                  : "Upload Selfie Matching Pose"}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="user"
                disabled={uploading}
                onChange={handleSelfieOrDocUpload}
                className="hidden"
              />
            </label>

            {err && <p className="text-xs text-red-600">{err}</p>}
            {msg && <p className="text-xs font-semibold text-emerald-700">{msg}</p>}
          </div>
        )}
      </main>
    </div>
  );
};

export const SubscriptionScreen: React.FC<{
  onSelectPlan?: (plan: SubscriptionPlan) => void;
  onBack: () => void;
}> = ({ onBack }) => (
  <div className="min-h-full bg-[#0E4F52] text-white pb-6">
    <ScreenHeader
      title="duora is 100% Free"
      subtitle="No paid tiers or paywalls"
      variant="orange"
      onBack={onBack}
    />
    <main className="max-w-xl mx-auto p-4 space-y-4">
      <div className="rounded-3xl bg-[#EEF3E8] text-[#0A2426] p-6 space-y-3 shadow-xl">
        <h2 className="font-display font-extrabold text-xl">Everything on duora is free</h2>
        <p className="text-xs text-[#476264] leading-relaxed">
          Sending connection requests, saving profiles, campus chats, and all safety tools (blocking &amp; reporting) are completely free for verified students.
        </p>
        <ul className="space-y-1.5 text-xs">
          {[
            "Unlimited connection requests & saved profiles",
            "Verified campus chats unlocked upon acceptance",
            "Blocking & reporting always visible and free",
          ].map((feat) => (
            <li key={feat} className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#0E4F52] shrink-0" />
              <span>{feat}</span>
            </li>
          ))}
        </ul>
        <PrimaryActionButton onClick={onBack}>Back to Profile</PrimaryActionButton>
      </div>
    </main>
  </div>
);

export const PaymentStatusScreen: React.FC<{
  selectedPlan?: SubscriptionPlan | null;
  onBack: () => void;
}> = ({ onBack }) => <SubscriptionScreen onBack={onBack} />;

export const HelpSupportScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-8">
    <ScreenHeader
      title="Privacy, Terms & Safety"
      subtitle="duora Legal Notices & Student Community Support"
      onBack={onBack}
    />
    <main className="max-w-xl mx-auto p-4 space-y-4">
      {[
        {
          title: "Privacy Policy & Data Protection",
          body: "duora collects only the Google sign-in identifier, student profile fields you confirm, campus photos, and temporary verification evidence needed to run community safety checks. Exact GPS coordinates, private admission numbers, and date of birth are never shown on public discovery cards or Global Chat. Account deletion immediately removes your discovery visibility and logs permanent removal in accordance with applicable Indian data protection principles (DPDP).",
        },
        {
          title: "Student & Biometric Verification Retention",
          body: "duora is an independent student discovery community and is not officially affiliated with Mahatma Gandhi University administrative databases. Temporary College ID photographs and live selfie frames are processed in private encrypted storage, used solely for student verification and admin manual review, and purged upon final decision (with unresolved abandoned reviews automatically expired after 14 days). Reusable biometric templates are not retained.",
        },
        {
          title: "Terms of Use & 18+ Eligibility",
          body: "Only individuals 18 years or older may create an account. You agree to represent yourself truthfully, respect classmates, refrain from harassment, hate speech, impersonation, or automated spam/flooding, and comply with Global Chat 24-hour message expiry and moderation rules. Repeated abuse results in temporary mutes, Global Chat bans, or full account suspension.",
        },
        {
          title: "Community Safety & Always-Free Controls",
          body: "Swiping right or tapping Connect sends a connection request; private 1-on-1 chat opens only after acceptance. Blocking immediately severs the connection and closes chat access. Blocking, reporting, and Global Chat safety tools are permanently free for all accounts.",
        },
        {
          title: "Contact, Appeals & Data Requests",
          body: "Need help with account recovery, duplicate admission number disputes, moderation appeals, or privacy deletion requests? Reach duora safety & privacy support at support@duora.app or use Deactivate / Delete Account in your Profile settings.",
        },
      ].map((card) => (
        <section key={card.title} className="rounded-3xl bg-white border border-[#D2DDD1] p-5 space-y-1.5">
          <div className="flex items-center gap-2 font-display font-bold text-sm text-[#0E4F52]">
            <Sparkles className="w-4 h-4 text-[#E07B0F] shrink-0" />
            {card.title}
          </div>
          <p className="text-xs text-[#476264] leading-relaxed">{card.body}</p>
        </section>
      ))}
    </main>
  </div>
);

export const AccountDeletionScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { signOut } = useAuth();
  const [reason, setReason] = useState("Graduated or taking a break");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleDeleteRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed) return;
    setBusy(true);
    setErrMsg(null);
    const { error } = await supabase.rpc("request_account_deletion", { p_reason: reason });
    setBusy(false);
    if (error) {
      setErrMsg("Could not process deletion request right now. Please try again.");
      return;
    }
    setDoneMsg("Account scheduled for deletion and immediately hidden from discovery.");
    window.setTimeout(() => {
      signOut();
    }, 1200);
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader title="Delete Account" subtitle="Permanent removal & data hide" onBack={onBack} />
      <main className="max-w-lg mx-auto p-4">
        <form
          onSubmit={handleDeleteRequest}
          className="rounded-3xl bg-white border border-[#D2DDD1] p-6 space-y-4"
        >
          <h2 className="font-display font-bold text-lg">Before you go</h2>
          <p className="text-xs text-[#476264] leading-relaxed">
            Requesting deletion immediately hides your profile from discovery and logs your account for permanent removal. If you simply need a break, try Snooze Mode instead.
          </p>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-2xl border border-[#D2DDD1] px-3.5 py-2.5 text-sm bg-white"
          >
            <option>Graduated or taking a break</option>
            <option>Finished semester / campus break</option>
            <option>Privacy concerns</option>
            <option>Other</option>
          </select>
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 accent-[#0E4F52]"
            />
            <span>I understand my connections, chats, and campus profile will be removed.</span>
          </label>
          {errMsg && <p className="text-xs font-semibold text-red-600">{errMsg}</p>}
          {doneMsg && <p className="text-xs font-semibold text-emerald-700">{doneMsg}</p>}
          <PrimaryActionButton type="submit" disabled={!confirmed} loading={busy}>
            Confirm Account Deletion
          </PrimaryActionButton>
        </form>
      </main>
    </div>
  );
};

export const SecurityCenterScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { user, profile, settings, refreshAll, signOut } = useAuth();
  const [pinDraft, setPinDraft] = useState("");
  const [biometricEnabled, setBiometricEnabled] = useState(
    Boolean(settings?.privacy_settings?.biometric_enabled)
  );
  const [requirePinOnLaunch, setRequirePinOnLaunch] = useState(
    Boolean(settings?.privacy_settings?.require_pin_on_launch)
  );
  const [events, setEvents] = useState<
    Array<{ id: string; event_type: string; provider: string; device_label: string; created_at: string }>
  >([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadEvents = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase
      .from("user_security_events")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    setEvents(
      (data as Array<{
        id: string;
        event_type: string;
        provider: string;
        device_label: string;
        created_at: string;
      }>) ?? []
    );
  }, [user]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const linkedIdentities = user?.identities?.map((i) => i.provider) ?? ["email"];

  const handleSaveSecurityLock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    setStatusMsg(null);

    if (requirePinOnLaunch && !settings?.privacy_settings?.pin_hash && pinDraft.length !== 4) {
      setErrMsg("Enter a 4-digit numeric PIN before enabling Launch Lock.");
      return;
    }

    setSaving(true);
    const pinHash = pinDraft.length === 4 ? await hashSecuritySecret(pinDraft) : null;
    const { error } = await supabase.rpc("set_security_pin_hash", {
      p_pin_hash: pinHash,
      p_biometric_enabled: biometricEnabled,
      p_require_pin_on_launch: requirePinOnLaunch,
    });
    setSaving(false);

    if (error) {
      setErrMsg(error.message);
      return;
    }

    if (biometricEnabled && user?.email) {
      saveBiometricHint({
        email: user.email,
        displayName: profile?.display_name ?? "Member",
        method: detectWebAuthnSupport() ? "Biometrics / Passkey" : "Quick Login",
      });
    } else if (!biometricEnabled) {
      saveBiometricHint(null);
    }

    setPinDraft("");
    await Promise.all([refreshAll(), loadEvents()]);
    setStatusMsg("Security lock & login preferences updated.");
  };

  const handleLinkOAuth = async (provider: "google" | "apple") => {
    setErrMsg(null);
    const { error } = await supabase.auth.linkIdentity({ provider });
    if (error) {
      setErrMsg(
        `Linking ${provider} requires OAuth configured on Supabase Auth (${error.message}).`
      );
    }
  };

  const handleGlobalSignOut = async () => {
    await supabase.rpc("record_security_event", {
      p_event_type: "global_signout",
      p_provider: "session",
      p_device_label: "All active sessions revoked",
    });
    await supabase.auth.signOut({ scope: "global" });
    await signOut();
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] pb-6">
      <ScreenHeader
        title="Security Center"
        subtitle="Login methods, App PIN, Passkey & Session history"
        onBack={onBack}
      />

      <main className="max-w-xl mx-auto p-4 space-y-5">
        {/* Linked Login Methods */}
        <section className="rounded-3xl border border-[#D2DDD1] p-5 space-y-3 bg-white">
          <div className="flex items-center gap-2 font-display font-bold text-sm">
            <KeyRound className="w-4 h-4 text-[#0A2426]" /> Linked Login Methods
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {linkedIdentities.map((prov) => (
              <span
                key={prov}
                className="rounded-full bg-[#E07B0F] text-white px-3 py-1 font-bold uppercase"
              >
                {prov}
              </span>
            ))}
            {user?.email && (
              <span className="rounded-full bg-neutral-100 px-3 py-1 text-[#476264]">
                {user.email}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <SecondaryButton onClick={() => handleLinkOAuth("google")} className="!text-xs">
              Link Google
            </SecondaryButton>
            <SecondaryButton onClick={() => handleLinkOAuth("apple")} className="!text-xs">
              Link Apple
            </SecondaryButton>
          </div>
        </section>

        {/* App PIN & Biometric Quick Login */}
        <form
          onSubmit={handleSaveSecurityLock}
          className="rounded-3xl border border-neutral-200 p-5 space-y-3 bg-white"
        >
          <div className="flex items-center gap-2 font-display font-bold text-sm">
            <Fingerprint className="w-4 h-4 text-[#0A2426]" /> Biometric & 4-Digit Security PIN
          </div>

          <label className="flex items-center justify-between text-xs font-medium">
            <span>Enable Biometric / Quick Unlock next sign-in</span>
            <input
              type="checkbox"
              checked={biometricEnabled}
              onChange={(e) => setBiometricEnabled(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>

          <label className="flex items-center justify-between text-xs font-medium">
            <span>Require 4-Digit PIN on app launch</span>
            <input
              type="checkbox"
              checked={requirePinOnLaunch}
              onChange={(e) => setRequirePinOnLaunch(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>

          <div>
            <label className="block text-xs font-semibold mb-1">
              {settings?.privacy_settings?.pin_hash ? "Update 4-Digit PIN (Optional)" : "Set 4-Digit PIN"}
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ""))}
              placeholder="4 digits (stored as SHA-256 hash)"
              className="w-full rounded-2xl border border-neutral-200 px-3.5 py-2 text-xs font-mono"
            />
          </div>

          {errMsg && <p className="text-xs text-red-600">{errMsg}</p>}
          {statusMsg && <p className="text-xs font-semibold text-emerald-700">{statusMsg}</p>}
          <PrimaryActionButton type="submit" loading={saving}>
            Save Security Lock
          </PrimaryActionButton>
        </form>

        {/* Security & Login Activity Log */}
        <section className="rounded-3xl border border-neutral-200 p-5 space-y-3 bg-white">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm">Recent Security Activity</span>
            <button
              type="button"
              onClick={handleGlobalSignOut}
              className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
            >
              Sign Out All Devices
            </button>
          </div>
          {events.length === 0 ? (
            <p className="text-xs text-[#476264]">No recorded device security events yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl bg-neutral-50 px-3 py-2 text-xs flex items-center justify-between"
                >
                  <div>
                    <strong className="uppercase text-[#0A2426]">{ev.event_type}</strong> ·{" "}
                    {ev.provider}
                  </div>
                  <span className="text-[#476264] text-[11px]">
                    {new Date(ev.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
