import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  Calendar,
  Camera,
  Check,
  ChevronUp,
  ChevronDown,
  GraduationCap,
  HeartHandshake,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import {
  BRAND,
  CAMPUS_NAME,
  DEPARTMENT_OPTIONS,
  LOOKING_FOR_OPTIONS,
  OPENING_MOVE_PRESETS,
  YEAR_OPTIONS,
} from "../lib/constants";
import { calculateAge, computeProfileCompleteness, isAtLeast18 } from "../lib/domain";
import {
  DuoraLogo,
  PrimaryActionButton,
  ScreenHeader,
  SecondaryButton,
} from "../components/DuoraUI";
import { BumbleAuthScreen } from "../components/BumbleAuthLayout";
import type { ScreenId } from "../types/duora";

interface AuthScreenProps {
  screen: ScreenId;
  navigate: (screen: ScreenId) => void;
}

function readOAuthCallbackError(): string | null {
  if (typeof window === "undefined") return null;
  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith("#")
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const errDesc =
    searchParams.get("error_description") ??
    hashParams.get("error_description") ??
    searchParams.get("error") ??
    hashParams.get("error");
  if (!errDesc) return null;
  return decodeURIComponent(errDesc.replace(/\+/g, " "));
}

async function startOAuthProvider(provider: "google" | "apple"): Promise<string | null> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  const label = provider === "google" ? "Google" : "Apple";

  if (url && key) {
    try {
      const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
      if (res.ok) {
        const cfg = (await res.json()) as { external?: Record<string, boolean> };
        if (cfg.external && cfg.external[provider] === false) {
          return `${label} OAuth is not enabled yet on Supabase project qwpztsryweupaiylbegl. Enable ${label} in Supabase Dashboard -> Authentication -> Providers -> ${label} (Redirect URL: ${window.location.origin}).`;
        }
      }
    } catch {
      // Fall through to standard Supabase OAuth trigger
    }
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: window.location.origin },
  });
  return error ? `${label} sign-in error: ${error.message}` : null;
}

const OAuthProviderButtons: React.FC<{
  busy: boolean;
  onSelect: (provider: "google" | "apple") => void;
}> = ({ busy, onSelect }) => (
  <div className="space-y-3">
    <button
      type="button"
      disabled={busy}
      onClick={() => onSelect("google")}
      className="w-full min-h-[50px] rounded-full bg-[#E07B0F] text-white font-display font-bold text-[15px] flex items-center justify-center gap-2.5 hover:bg-[#C96C0B] active:scale-[0.99] transition disabled:opacity-50 cursor-pointer"
    >
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
        <path
          fill="#FFFFFF"
          d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
        />
      </svg>
      Continue with Google
    </button>

    <button
      type="button"
      disabled={busy}
      onClick={() => onSelect("apple")}
      className="w-full min-h-[50px] rounded-full bg-transparent text-[#0E4F52] border border-[#0E4F52] font-display font-bold text-[15px] flex items-center justify-center gap-2.5 hover:bg-[#0E4F52]/10 active:scale-[0.99] transition disabled:opacity-50 cursor-pointer"
    >
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
        <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08c-.744.9-1.99 1.57-2.987 1.57c-.12 0-.23-.02-.3-.03c-.01-.06-.04-.22-.04-.39c0-1.15.572-2.27 1.206-2.98c.804-.94 2.142-1.64 3.248-1.68c.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12c-.945 1.34-1.94 2.71-3.43 2.71c-1.517 0-1.9-.88-3.63-.88c-1.698 0-2.302.91-3.67.91c-1.377 0-2.332-1.26-3.428-2.8c-1.287-1.82-2.323-4.63-2.323-7.28c0-4.28 2.797-6.55 5.552-6.55c1.448 0 2.675.95 3.6.95c.865 0 2.222-1.01 3.902-1.01c.613 0 2.886.06 4.374 2.19c-.13.09-2.383 1.37-2.383 4.19c0 3.26 2.854 4.42 2.955 4.45Z" />
      </svg>
      Continue with Apple
    </button>
  </div>
);

export const SplashScreen: React.FC<{ onContinue?: () => void }> = ({ onContinue }) => (
  <div className="min-h-[100dvh] w-full bg-[#0E4F52] flex items-center justify-center md:p-4">
    <div className="w-full h-[100dvh] md:h-[min(860px,calc(100dvh-2rem))] md:max-w-[430px] bg-[#0E4F52] text-white md:rounded-[32px] md:shadow-[0_24px_80px_rgba(0,0,0,0.28)] md:border md:border-white/15 flex flex-col items-center justify-center px-6 text-center">
      <div className="mb-5 scale-125">
        <DuoraLogo variant="honey" size="lg" />
      </div>
      <p className="font-display text-lg font-semibold text-white/90 mb-8">{BRAND.tagline}</p>
      <div className="flex items-center gap-2">
        <span className="w-2.5 h-2.5 rounded-full bg-[#E07B0F] animate-pulse" />
        <span className="text-xs uppercase tracking-widest font-bold text-white/80">
          Preparing your space
        </span>
      </div>
      {onContinue && (
        <button
          type="button"
          onClick={onContinue}
          className="mt-8 text-xs font-bold underline text-white hover:opacity-80 cursor-pointer"
        >
          Continue
        </button>
      )}
    </div>
  </div>
);

export const WelcomeScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  return (
    <div className="min-h-full bg-[#0E4F52] text-white flex flex-col justify-between">
      <div className="flex-1 flex flex-col items-center justify-center px-7 text-center pt-10 pb-6">
        <div className="mb-5 scale-110">
          <DuoraLogo variant="honey" size="lg" />
        </div>
        <h1 className="font-display font-extrabold text-[34px] leading-[1.08] tracking-tight text-white mb-2">
          {BRAND.landingHeadline}
        </h1>
        <p className="text-[15px] font-medium text-white/80 max-w-xs leading-relaxed">
          {BRAND.landingSubtext}
        </p>
      </div>

      <div className="bg-[#EEF3E8] text-[#0A2426] rounded-t-[32px] px-6 pt-6 pb-8 shadow-[0_-10px_40px_rgba(0,0,0,0.18)] space-y-2.5">
        <PrimaryActionButton onClick={() => navigate("register")}>
          Create duora Account
        </PrimaryActionButton>
        <SecondaryButton onClick={() => navigate("login")}>
          I Already Have an Account
        </SecondaryButton>
        <p className="text-[11px] text-[#476264] text-center pt-1.5">
          {CAMPUS_NAME} verified students · 100% free · Block &amp; report anytime.
        </p>
      </div>
    </div>
  );
};

export const RegistrationScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => readOAuthCallbackError());

  const handleOAuth = async (provider: "google" | "apple") => {
    setError(null);
    setLoading(true);
    const err = await startOAuthProvider(provider);
    setLoading(false);
    if (err) setError(err);
  };

  return (
    <BumbleAuthScreen
      progress={25}
      title="Create account"
      subtitle="Sign up quickly with Google or Apple. We'll set up your profile right after."
      onBack={() => navigate("welcome")}
      footerHint="Must be 18+ · No spam or unwanted sharing."
      footerHintIcon="lock"
    >
      <div className="space-y-4">
        <OAuthProviderButtons busy={loading} onSelect={handleOAuth} />

        {error && (
          <div className="rounded-2xl bg-white border border-[#E07B0F]/45 px-4 py-3 text-xs text-[#0A2426] leading-relaxed">
            {error}
          </div>
        )}

        <p className="text-center text-xs text-[#476264] pt-4">
          Already have an account?{" "}
          <button
            type="button"
            onClick={() => navigate("login")}
            className="font-bold text-[#0E4F52] hover:underline cursor-pointer"
          >
            Sign in
          </button>
        </p>
      </div>
    </BumbleAuthScreen>
  );
};

export const LoginScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const { refreshAll } = useAuth();
  const [demoOpen, setDemoOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => readOAuthCallbackError());

  const handleOAuth = async (provider: "google" | "apple") => {
    setError(null);
    setLoading(true);
    const err = await startOAuthProvider(provider);
    setLoading(false);
    if (err) setError(err);
  };

  const handleDemoSignIn = async (demoEmail: string, demoPassword: string) => {
    setError(null);
    setLoading(true);
    try {
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: demoEmail,
        password: demoPassword,
      });
      if (signInErr) throw signInErr;
      await supabase.rpc("record_security_event", {
        p_event_type: "login",
        p_provider: "demo_password",
        p_device_label: navigator.userAgent.slice(0, 60),
      });
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo sign in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <BumbleAuthScreen
      title="Sign in"
      subtitle="Continue with Google or Apple to access your duora account."
      onBack={() => navigate("welcome")}
      footerHint="Protected by duora security."
      footerHintIcon="lock"
    >
      <div className="space-y-4">
        <OAuthProviderButtons busy={loading} onSelect={handleOAuth} />

        {error && (
          <div className="rounded-2xl bg-white border border-[#E07B0F]/45 px-4 py-3 text-xs text-[#0A2426] leading-relaxed">
            {error}
          </div>
        )}

        <div className="pt-4 space-y-3 text-center">
          <div>
            <button
              type="button"
              onClick={() => setDemoOpen((v) => !v)}
              className="text-[11px] font-medium text-[#476264] hover:text-[#0E4F52] cursor-pointer"
            >
              {demoOpen ? "Hide test accounts" : "Developer test accounts"}
            </button>
            {demoOpen && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoSignIn("demo.alex@duora.app", "DuoraDemo2026!")}
                  className="rounded-xl bg-white border border-[#0E4F52]/25 px-2.5 py-2 text-[11px] font-bold text-[#0E4F52] cursor-pointer"
                >
                  Sign in Alex (Member)
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoSignIn("admin@duora.app", "DuoraAdmin2026!")}
                  className="rounded-xl bg-[#E3EBDC] border border-[#D2DDD1] px-2.5 py-2 text-[11px] font-bold text-[#0A2426] cursor-pointer"
                >
                  Sign in Dev (Admin)
                </button>
              </div>
            )}
          </div>

          <p className="text-xs text-[#476264]">
            New to duora?{" "}
            <button
              type="button"
              onClick={() => navigate("register")}
              className="font-bold text-[#0E4F52] hover:underline cursor-pointer"
            >
              Create account
            </button>
          </p>
        </div>
      </div>
    </BumbleAuthScreen>
  );
};

export const AgeVerificationScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const { user, profile, refreshAll } = useAuth();
  const [dob, setDob] = useState(profile?.date_of_birth ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!isAtLeast18(dob)) {
      setError("duora strictly enforces 18+ eligibility. Please enter a valid date of birth.");
      return;
    }
    setSaving(true);
    setError(null);
    const { error: err } = await supabase.from("profiles").upsert({
      id: user.id,
      display_name: profile?.display_name || user.email?.split("@")[0] || "duora Member",
      date_of_birth: dob,
    });
    setSaving(false);
    if (err) {
      setError(err.message);
      return;
    }
    await refreshAll();
    navigate("onboarding");
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] flex flex-col">
      <ScreenHeader title="Age Verification" subtitle="18+ safety check" variant="orange" />
      <main className="flex-1 flex items-center justify-center p-4">
        <form
          onSubmit={handleSave}
          className="w-full max-w-md bg-white text-[#0A2426] rounded-3xl p-6 shadow-xl space-y-4"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#E07B0F] flex items-center justify-center text-[#0A2426]">
            <Calendar className="w-6 h-6" />
          </div>
          <h2 className="font-display font-bold text-2xl">Confirm your birthday</h2>
          <p className="text-sm text-[#476264]">
            Your age is calculated automatically and displayed on your profile. Your exact birth date stays private.
          </p>
          <input
            type="date"
            required
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            className="w-full rounded-2xl border border-neutral-200 px-3.5 py-2.5 text-sm"
          />
          {dob && (
            <p className="text-xs font-semibold text-[#0A2426]">
              Age: {calculateAge(dob)} {isAtLeast18(dob) ? "— Eligible" : "— Must be 18+"}
            </p>
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <PrimaryActionButton type="submit" loading={saving}>
            Verify & Continue
          </PrimaryActionButton>
        </form>
      </main>
    </div>
  );
};

export const OnboardingScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const { user, profile, refreshAll } = useAuth();
  const oauthMeta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const oauthFirstName =
    String(oauthMeta.given_name || oauthMeta.full_name || oauthMeta.name || "")
      .trim()
      .split(/\s+/)[0] ?? "";
  const [step, setStep] = useState(1);
  const [displayName, setDisplayName] = useState(profile?.display_name || oauthFirstName);
  const [dob, setDob] = useState(profile?.date_of_birth ?? "");
  const [yearOfStudy, setYearOfStudy] = useState(profile?.year_of_study || "3rd Year");
  const [department, setDepartment] = useState(profile?.department || "Computer Science");
  const [collegeEmail, setCollegeEmail] = useState(profile?.college_email || "");
  const [lookingFor, setLookingFor] = useState<string[]>(
    profile?.looking_for?.length ? profile.looking_for : ["Projects", "Study Buddy"]
  );
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleLookingFor = (tag: string) => {
    setLookingFor((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    );
  };

  const isValidCollegeEmail = (raw: string) =>
    /^[^@\s]+@[^@\s]+\.(edu|ac\.in|edu\.in|ac\.[a-z]{2})$/i.test(raw.trim());

  const handleSaveAndNext = async () => {
    if (!user) return;
    setError(null);
    if (!displayName.trim()) {
      setError("First name is required.");
      return;
    }
    if (!dob || !isAtLeast18(dob)) {
      setError("You must be at least 18 years old.");
      return;
    }
    if (!profile?.student_verified && !isValidCollegeEmail(collegeEmail)) {
      setError("Enter a valid Mahatma Gandhi University college email (e.g. name@mgu.ac.in).");
      return;
    }
    setSaving(true);
    try {
      const { error: profErr } = await supabase.from("profiles").upsert({
        id: user.id,
        display_name: displayName.trim(),
        date_of_birth: dob,
        year_of_study: yearOfStudy,
        department,
        looking_for: lookingFor,
        student_school: CAMPUS_NAME,
        active_mode: "bff",
        bio: bio.trim(),
      });
      if (profErr) throw profErr;

      if (!profile?.student_verified) {
        const { error: verErr } = await supabase.rpc("verify_campus_email", {
          p_college_email: collegeEmail.trim(),
          p_college_name: CAMPUS_NAME,
        });
        if (verErr) throw verErr;
      }

      const { error: prefErr } = await supabase.from("preferences").upsert({
        user_id: user.id,
        relationship_intentions: lookingFor,
      });
      if (prefErr) throw prefErr;

      const { error: settErr } = await supabase.from("user_settings").upsert({
        user_id: user.id,
      });
      if (settErr) throw settErr;

      await refreshAll();
      navigate("interest_selection");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save campus profile.");
    } finally {
      setSaving(false);
    }
  };

  if (step === 1) {
    return (
      <BumbleAuthScreen
        progress={25}
        title="About your campus life"
        subtitle={`Connect with students across ${CAMPUS_NAME}.`}
        footerHint="Shown on your campus card. Exact birthday stays private."
        onNext={() => {
          if (!displayName.trim()) {
            setError("Please enter your first name to continue.");
            return;
          }
          if (!dob || !isAtLeast18(dob)) {
            setError("Please enter your birthday (18+ required).");
            return;
          }
          setError(null);
          setStep(2);
        }}
      >
        <div className="space-y-3.5">
          {!profile?.display_name && (
            <div>
              <label className="block text-xs font-bold text-[#476264] mb-1">First Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your first name"
                className="w-full rounded-2xl border-2 border-[#D2DDD1] bg-white px-4 py-3 text-base font-semibold focus:outline-none focus:border-[#E07B0F]"
              />
            </div>
          )}

          {!profile?.date_of_birth && (
            <div>
              <label className="block text-xs font-bold text-[#476264] mb-1">Birthday (18+ required)</label>
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full rounded-2xl border-2 border-[#D2DDD1] bg-white px-4 py-3 text-sm font-semibold focus:outline-none focus:border-[#E07B0F]"
              />
              {dob && (
                <p className="text-[11px] font-semibold mt-1 text-[#476264]">
                  Age check: {calculateAge(dob)} {isAtLeast18(dob) ? "— Eligible" : "— Must be 18+"}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#476264] mb-1.5">Year of Study</label>
            <div className="flex flex-wrap gap-2">
              {YEAR_OPTIONS.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setYearOfStudy(yr)}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold border cursor-pointer ${
                    yearOfStudy === yr
                      ? "bg-[#E07B0F] text-white border-[#E07B0F]"
                      : "bg-white border-[#D2DDD1] text-[#0A2426]"
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#476264] mb-1">Department</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full rounded-2xl border-2 border-[#D2DDD1] bg-white px-3.5 py-3 text-sm font-semibold text-[#0A2426] focus:outline-none focus:border-[#E07B0F]"
            >
              {DEPARTMENT_OPTIONS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        </div>
      </BumbleAuthScreen>
    );
  }

  if (step === 2) {
    return (
      <BumbleAuthScreen
        progress={50}
        title="Verify college email"
        subtitle={`Only verified ${CAMPUS_NAME} students can connect on duora.`}
        onBack={() => setStep(1)}
        footerHint="Your college email is never shown on your profile."
        footerHintIcon="lock"
        onNext={() => {
          if (!profile?.student_verified && !isValidCollegeEmail(collegeEmail)) {
            setError("Please enter a valid college email (e.g. name@mgu.ac.in).");
            return;
          }
          setError(null);
          setStep(3);
        }}
      >
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-[#D2DDD1] p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0E4F52] text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <p className="font-display font-bold text-sm text-[#0A2426]">{CAMPUS_NAME}</p>
              <p className="text-xs text-[#476264]">
                {profile?.student_verified
                  ? "College email verified — Verified Student badge active"
                  : "Enter your .ac.in or .edu student email to earn your Verified Student badge"}
              </p>
            </div>
          </div>

          {!profile?.student_verified && (
            <div>
              <label className="block text-xs font-bold text-[#476264] mb-1">
                College Email Address
              </label>
              <input
                type="email"
                value={collegeEmail}
                onChange={(e) => setCollegeEmail(e.target.value)}
                placeholder="yourname@mgu.ac.in"
                className="w-full rounded-2xl border-2 border-[#D2DDD1] bg-white px-4 py-3 text-sm font-semibold focus:outline-none focus:border-[#E07B0F]"
              />
            </div>
          )}

          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
        </div>
      </BumbleAuthScreen>
    );
  }

  if (step === 3) {
    return (
      <BumbleAuthScreen
        progress={75}
        title="What are you looking for?"
        subtitle="Pick tags so fellow students know what you want to team up on."
        onBack={() => setStep(2)}
        footerHint="Visible on your profile card."
        onNext={() => setStep(4)}
        nextDisabled={lookingFor.length === 0}
      >
        <div className="flex flex-wrap gap-2.5">
          {LOOKING_FOR_OPTIONS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => toggleLookingFor(tag)}
              className={`px-4 py-2.5 rounded-full text-sm font-semibold border transition cursor-pointer ${
                lookingFor.includes(tag)
                  ? "bg-[#E07B0F] border-[#E07B0F] text-white"
                  : "bg-white border-[#D2DDD1] text-[#0A2426] hover:bg-[#E3EBDC]"
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      </BumbleAuthScreen>
    );
  }

  return (
    <BumbleAuthScreen
      progress={96}
      title="Introduce yourself"
      subtitle="Share what you are studying, building, or exploring on campus."
      onBack={() => setStep(3)}
      rightAction={
        <button
          type="button"
          onClick={handleSaveAndNext}
          disabled={saving}
          className="text-xs font-bold text-[#476264] hover:text-[#0A2426] cursor-pointer"
        >
          Skip
        </button>
      }
      footerHint="Next: pick your campus interests & photos."
      onNext={handleSaveAndNext}
      nextLoading={saving}
    >
      <div className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-[#476264] mb-1.5">About Me</label>
          <textarea
            rows={4}
            maxLength={350}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Sketching campus spaces, looking for hackathon teammates, or down for evening badminton..."
            className="w-full rounded-2xl border-2 border-[#D2DDD1] bg-white px-4 py-3 text-sm focus:outline-none focus:border-[#E07B0F]"
          />
        </div>

        {error && (
          <div className="rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}
      </div>
    </BumbleAuthScreen>
  );
};

export const InterestSelectionScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({
  navigate,
}) => {
  const { user, allInterests, userInterests, refreshAll } = useAuth();
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    userInterests.map((item) => item.id)
  );
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    userInterests.filter((i) => i.is_favorite).map((i) => i.id)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof allInterests>();
    for (const item of allInterests) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [allInterests]);

  const toggleInterest = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      setFavoriteIds((prev) => prev.filter((x) => x !== id));
    } else if (selectedIds.length < 10) {
      setSelectedIds((prev) => [...prev, id]);
    }
  };

  const toggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedIds.includes(id)) return;
    setFavoriteIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 5 ? [...prev, id] : prev
    );
  };

  const handleSave = async () => {
    if (!user) return;
    if (selectedIds.length < 3) {
      setError("Pick at least 3 interests so duora can rank compatible matches.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await supabase.from("user_interests").delete().eq("user_id", user.id);
      const rows = selectedIds.map((interest_id) => ({
        user_id: user.id,
        interest_id,
        is_favorite: favoriteIds.includes(interest_id),
      }));
      const { error: insertErr } = await supabase.from("user_interests").insert(rows);
      if (insertErr) throw insertErr;
      await refreshAll();
      navigate("photo_upload");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save interests.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] flex flex-col">
      <ScreenHeader
        title="Your Interests"
        subtitle={`${selectedIds.length}/10 selected (tap star for top favorites)`}
        variant="orange"
        onBack={() => navigate("onboarding")}
      />

      <main className="flex-1 max-w-2xl w-full mx-auto p-4 md:p-6">
        <div className="bg-white text-[#0A2426] rounded-3xl p-6 shadow-xl space-y-6">
          {grouped.map(([category, items]) => (
            <section key={category}>
              <h3 className="font-display font-bold text-xs uppercase tracking-wider text-[#476264] mb-2.5">
                {category}
              </h3>
              <div className="flex flex-wrap gap-2">
                {items.map((item) => {
                  const active = selectedIds.includes(item.id);
                  const fav = favoriteIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleInterest(item.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition cursor-pointer ${
                        active
                          ? "bg-[#E07B0F] border-[#0E4F52] text-[#0A2426]"
                          : "bg-neutral-50 border-neutral-200 text-[#0A2426] hover:bg-neutral-100"
                      }`}
                    >
                      <span>{item.name}</span>
                      {active && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => toggleFavorite(item.id, e)}
                          title="Mark as favorite interest"
                          className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] ${
                            fav ? "bg-[#E07B0F] text-white" : "bg-black/10 text-[#0A2426]"
                          }`}
                        >
                          {fav ? "Top" : "+Top"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {error && <p className="text-xs text-red-600">{error}</p>}

          <PrimaryActionButton loading={saving} onClick={handleSave}>
            Save Interests & Upload Photos
          </PrimaryActionButton>
        </div>
      </main>
    </div>
  );
};

export const PhotoUploadScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({ navigate }) => {
  const { user, profile, photos, refreshAll } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bestPhoto, setBestPhoto] = useState(profile?.best_photo_enabled ?? false);
  const [cropTarget, setCropTarget] = useState<{ file: File; url: string; zoom: number } | null>(null);

  const uploadBlob = async (blob: Blob, ext = "jpg", contentType = "image/jpeg") => {
    if (!user) return;
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("profile-photos")
      .upload(path, blob, { upsert: true, contentType });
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
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user || !e.target.files?.length) return;
    setError(null);
    const files = Array.from(e.target.files).slice(0, Math.max(1, 6 - photos.length));
    if (files.length === 1 && files[0].type.startsWith("image/")) {
      const url = URL.createObjectURL(files[0]);
      setCropTarget({ file: files[0], url, zoom: 1 });
      e.target.value = "";
      return;
    }

    setUploading(true);
    try {
      for (const file of files) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
        await uploadBlob(file, ext, file.type || "image/jpeg");
      }
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleConfirmCrop = async () => {
    if (!cropTarget || !user) return;
    setUploading(true);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = cropTarget.url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 600;
      canvas.height = 800;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const srcRatio = img.width / img.height;
        const dstRatio = 600 / 800;
        let sw = img.width;
        let sh = img.height;
        if (srcRatio > dstRatio) {
          sw = img.height * dstRatio;
        } else {
          sh = img.width / dstRatio;
        }
        sw = sw / cropTarget.zoom;
        sh = sh / cropTarget.zoom;
        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 600, 800);
        const blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, "image/jpeg", 0.9)
        );
        if (blob) await uploadBlob(blob, "jpg", "image/jpeg");
        else await uploadBlob(cropTarget.file, "jpg", cropTarget.file.type || "image/jpeg");
      }
      URL.revokeObjectURL(cropTarget.url);
      setCropTarget(null);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cropped upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleToggleBestPhoto = async (checked: boolean) => {
    setBestPhoto(checked);
    if (!user) return;
    await supabase.from("profiles").update({ best_photo_enabled: checked }).eq("id", user.id);
    await refreshAll();
  };

  const handleRemove = async (photoId: string, storagePath?: string) => {
    if (!user) return;
    if (photos.length <= 1) {
      setError("At least 1 photo of yourself is required. Add a new photo first before removing this one.");
      return;
    }
    setUploading(true);
    if (storagePath) {
      await supabase.storage.from("profile-photos").remove([storagePath]);
    }
    await supabase.from("profile_photos").delete().eq("id", photoId).eq("user_id", user.id);
    await refreshAll();
    setUploading(false);
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= photos.length) return;
    const current = photos[index];
    const target = photos[targetIdx];
    await Promise.all([
      supabase
        .from("profile_photos")
        .update({ position: target.position, is_primary: target.position === 0 })
        .eq("id", current.id),
      supabase
        .from("profile_photos")
        .update({ position: current.position, is_primary: current.position === 0 })
        .eq("id", target.id),
    ]);
    await refreshAll();
  };

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] flex flex-col">
      <ScreenHeader
        title="Add Photos"
        subtitle={`${photos.length}/6 uploaded · Lead photo sits first`}
        variant="orange"
        onBack={() => navigate("interest_selection")}
      />

      <main className="flex-1 max-w-xl w-full mx-auto p-4 md:p-6">
        <div className="bg-white text-[#0A2426] rounded-3xl p-6 shadow-xl space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-xl">Show your best angles</h2>
              <p className="text-xs text-[#476264] mt-1">
                Upload clear photos stored securely in Supabase Storage. Reorder anytime so your primary portrait leads discovery.
              </p>
            </div>
            <Camera className="w-6 h-6 text-[#0A2426] shrink-0" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="relative aspect-[3/4] rounded-2xl overflow-hidden border border-neutral-200 bg-neutral-100 group"
              >
                <img
                  src={photo.public_url}
                  alt={`Profile upload ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
                {idx === 0 && (
                  <span className="absolute top-2 left-2 rounded-full bg-[#E07B0F] text-white text-[10px] font-bold px-2 py-0.5">
                    Primary
                  </span>
                )}
                <div className="absolute inset-x-1.5 bottom-1.5 flex items-center justify-between gap-1 bg-black/65 rounded-xl p-1 text-white">
                  <button
                    type="button"
                    disabled={idx === 0 || uploading}
                    onClick={() => handleMove(idx, -1)}
                    aria-label="Move photo earlier"
                    className="p-1 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5 -rotate-90" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === photos.length - 1 || uploading}
                    onClick={() => handleMove(idx, 1)}
                    aria-label="Move photo later"
                    className="p-1 disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5 -rotate-90" />
                  </button>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => handleRemove(photo.id, photo.storage_path)}
                    aria-label="Delete photo"
                    className="p-1 text-red-300 hover:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {photos.length < 6 && (
              <label className="aspect-[3/4] rounded-2xl border-2 border-dashed border-neutral-300 flex flex-col items-center justify-center gap-2 text-[#476264] hover:border-[#E07B0F] hover:text-[#0A2426] cursor-pointer transition">
                <Upload className="w-6 h-6" />
                <span className="text-xs font-semibold">{uploading ? "Uploading..." : "Add Photo"}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={uploading}
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          {cropTarget && (
            <div className="rounded-2xl border-2 border-[#E07B0F] p-4 space-y-3 bg-neutral-50">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Crop & Zoom Portrait (3:4)</span>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(cropTarget.url);
                    setCropTarget(null);
                  }}
                  className="text-[#476264] hover:underline cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="w-44 aspect-[3/4] mx-auto rounded-2xl overflow-hidden bg-black">
                <img
                  src={cropTarget.url}
                  alt="Crop preview"
                  style={{ transform: `scale(${cropTarget.zoom})` }}
                  className="w-full h-full object-cover transition-transform"
                />
              </div>
              <input
                type="range"
                min={1}
                max={2.2}
                step={0.1}
                value={cropTarget.zoom}
                onChange={(e) =>
                  setCropTarget((prev) => (prev ? { ...prev, zoom: Number(e.target.value) } : null))
                }
                className="w-full accent-[#0E4F52]"
              />
              <PrimaryActionButton loading={uploading} onClick={handleConfirmCrop}>
                Crop & Save Photo
              </PrimaryActionButton>
            </div>
          )}

          <label className="flex items-center justify-between rounded-2xl bg-neutral-50 border border-neutral-200 px-4 py-3 text-xs cursor-pointer">
            <div>
              <span className="font-bold block">Best Photo Optimization</span>
              <span className="text-[#476264]">Automatically highlight your highest-converting photo first</span>
            </div>
            <input
              type="checkbox"
              checked={bestPhoto}
              onChange={(e) => handleToggleBestPhoto(e.target.checked)}
              className="accent-[#0E4F52]"
            />
          </label>

          <div className="space-y-2">
            <PrimaryActionButton
              disabled={uploading || photos.length === 0}
              onClick={() => navigate("profile_completion")}
            >
              Continue to Profile Summary
            </PrimaryActionButton>
            {photos.length === 0 && (
              <button
                type="button"
                onClick={() => navigate("profile_completion")}
                className="w-full text-xs text-[#476264] hover:underline py-1 cursor-pointer"
              >
                Skip photos for now (you can upload later)
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export const ProfileCompletionScreen: React.FC<{ navigate: (s: ScreenId) => void }> = ({
  navigate,
}) => {
  const { user, profile, photos, userInterests, refreshAll } = useAuth();
  const [openingQuestion, setOpeningQuestion] = useState(
    profile?.opening_move?.question || OPENING_MOVE_PRESETS[0]
  );
  const [openingEnabled, setOpeningEnabled] = useState(profile?.opening_move?.enabled ?? true);
  const [saving, setSaving] = useState(false);

  const completeness = computeProfileCompleteness(profile, photos.length, userInterests.length);

  const handleFinish = async () => {
    if (!user) return;
    setSaving(true);
    await supabase
      .from("profiles")
      .update({
        onboarding_completed: true,
        opening_move: { enabled: openingEnabled, question: openingQuestion, type: "text" },
      })
      .eq("id", user.id);
    await refreshAll();
    setSaving(false);
    navigate("discover");
  };

  const checklist = [
    { label: "18+ & name set", done: Boolean(profile?.display_name && profile?.date_of_birth) },
    { label: `Verified student at ${CAMPUS_NAME}`, done: Boolean(profile?.student_verified) },
    { label: `Interests selected (${userInterests.length})`, done: userInterests.length >= 3 },
    { label: `Photos uploaded (${photos.length})`, done: photos.length >= 1 },
  ];

  return (
    <div className="min-h-full bg-[#EEF3E8] text-[#0A2426] flex flex-col">
      <ScreenHeader
        title="Ready for duora"
        subtitle="Set your campus icebreaker & start connecting"
        variant="orange"
        onBack={() => navigate("photo_upload")}
      />

      <main className="flex-1 max-w-lg w-full mx-auto p-4 md:p-6 flex items-center">
        <div className="w-full bg-white text-[#0A2426] rounded-3xl p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#476264]">
                Profile Strength
              </span>
              <h2 className="font-display font-extrabold text-3xl text-[#0A2426]">
                {completeness}%
              </h2>
            </div>
            <div className="w-14 h-14 rounded-2xl bg-[#E07B0F] flex items-center justify-center text-[#0A2426]">
              <UserCheck className="w-7 h-7" />
            </div>
          </div>

          <div className="w-full h-2.5 rounded-full bg-neutral-100 overflow-hidden">
            <div
              className="h-full bg-[#E07B0F] rounded-full transition-all"
              style={{ width: `${completeness}%` }}
            />
          </div>

          <ul className="space-y-2">
            {checklist.map((item) => (
              <li key={item.label} className="flex items-center gap-2.5 text-sm">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center ${
                    item.done ? "bg-[#E07B0F] text-white" : "bg-neutral-100 text-[#476264]"
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                </span>
                <span className={item.done ? "text-[#0A2426] font-medium" : "text-[#476264]"}>
                  {item.label}
                </span>
              </li>
            ))}
          </ul>

          <div className="rounded-2xl bg-neutral-50 border border-neutral-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HeartHandshake className="w-4 h-4 text-[#0A2426]" />
                <span className="text-xs font-bold">Campus Icebreaker</span>
              </div>
              <input
                type="checkbox"
                checked={openingEnabled}
                onChange={(e) => setOpeningEnabled(e.target.checked)}
                className="accent-[#0E4F52]"
              />
            </div>
            {openingEnabled && (
              <select
                value={openingQuestion}
                onChange={(e) => setOpeningQuestion(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 px-3 py-2 text-xs bg-white"
              >
                {OPENING_MOVE_PRESETS.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
            )}
          </div>

          <PrimaryActionButton loading={saving} onClick={handleFinish}>
            <span className="inline-flex items-center justify-center gap-2">
              Start Discovering <ArrowRight className="w-4 h-4" />
            </span>
          </PrimaryActionButton>

          <button
            type="button"
            onClick={() => navigate("verification")}
            className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-[#476264] hover:text-[#0A2426] cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#0A2426]" /> Get Photo Verified first
          </button>
        </div>
      </main>
    </div>
  );
};

export const AuthScreenRouter: React.FC<AuthScreenProps> = ({ screen, navigate }) => {
  switch (screen) {
    case "splash":
      return <SplashScreen onContinue={() => navigate("welcome")} />;
    case "welcome":
      return <WelcomeScreen navigate={navigate} />;
    case "register":
      return <RegistrationScreen navigate={navigate} />;
    case "login":
      return <LoginScreen navigate={navigate} />;
    case "age_verification":
      return <AgeVerificationScreen navigate={navigate} />;
    case "onboarding":
      return <OnboardingScreen navigate={navigate} />;
    case "interest_selection":
      return <InterestSelectionScreen navigate={navigate} />;
    case "photo_upload":
      return <PhotoUploadScreen navigate={navigate} />;
    case "profile_completion":
      return <ProfileCompletionScreen navigate={navigate} />;
    default:
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0E4F52] text-white">
          <GraduationCap className="w-8 h-8 animate-pulse" />
        </div>
      );
  }
};
