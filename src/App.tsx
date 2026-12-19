import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { supabase } from "./lib/supabase";
import { BottomNav } from "./components/BottomNav";
import { LoadingState, PrimaryActionButton } from "./components/DuoraUI";
import { AuthScreenRouter, SplashScreen } from "./screens/AuthScreens";
import {
  DiscoveryScreen,
  IncomingLikesScreen,
  MatchCelebrationScreen,
  ProfileDetailsScreen,
  type ActiveMatchCelebration,
} from "./screens/DiscoveryScreens";
import {
  ChatListScreen,
  IndividualChatScreen,
  NotificationsScreen,
} from "./screens/ChatScreens";
import {
  DiscoverySettingsScreen,
  HelpSupportScreen,
  PaymentStatusScreen,
  ProfileScreen,
  SafetySettingsScreen,
  SubscriptionScreen,
  VerificationScreen,
} from "./screens/ProfileAndSettingsScreens";
import { PinLockOverlay } from "./components/SecurityModals";
import type { VerificationFlowDraft } from "./screens/VerificationOnboardingScreens";
import type { DiscoveryCandidate, ScreenId, SubscriptionPlan } from "./types/duora";

const GlobalChatScreen = lazy(() =>
  import("./screens/GlobalChatScreen").then((m) => ({ default: m.GlobalChatScreen }))
);
const AdminDashboardScreen = lazy(() =>
  import("./screens/AdminDashboardScreen").then((m) => ({ default: m.AdminDashboardScreen }))
);
const EditProfileScreen = lazy(() =>
  import("./screens/ProfileAndSettingsScreens").then((m) => ({ default: m.EditProfileScreen }))
);
const SecurityCenterScreen = lazy(() =>
  import("./screens/ProfileAndSettingsScreens").then((m) => ({ default: m.SecurityCenterScreen }))
);
const AccountDeletionScreen = lazy(() =>
  import("./screens/ProfileAndSettingsScreens").then((m) => ({ default: m.AccountDeletionScreen }))
);
const IdUploadScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({ default: m.IdUploadScreen }))
);
const LiveFaceVerificationScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({
    default: m.LiveFaceVerificationScreen,
  }))
);
const OcrProcessingScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({ default: m.OcrProcessingScreen }))
);
const ProfileConfirmationScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({
    default: m.ProfileConfirmationScreen,
  }))
);
const ProfilePhotoSetupScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({
    default: m.ProfilePhotoSetupScreen,
  }))
);
const InterestsAndHobbiesScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({
    default: m.InterestsAndHobbiesScreen,
  }))
);
const VerificationStatusScreen = lazy(() =>
  import("./screens/VerificationOnboardingScreens").then((m) => ({
    default: m.VerificationStatusScreen,
  }))
);

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] w-full bg-[#0E4F52] flex items-center justify-center p-6">
          <div className="w-full max-w-sm rounded-3xl bg-[#EEF3E8] text-[#0A2426] p-6 text-center space-y-3 shadow-2xl">
            <h1 className="font-display font-extrabold text-xl text-[#0E4F52]">duora</h1>
            <p className="text-xs text-[#476264] leading-relaxed">
              Something unexpected interrupted this view. Refresh cleanly to continue safely.
            </p>
            <PrimaryActionButton onClick={() => window.location.reload()}>
              Reload duora
            </PrimaryActionButton>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AUTH_OR_ONBOARDING_SCREENS = new Set<ScreenId>([
  "splash",
  "welcome",
  "register",
  "login",
  "age_verification",
  "onboarding",
  "id_upload",
  "face_verification",
  "ocr_processing",
  "profile_confirmation",
  "profile_photo_setup",
  "interest_selection",
  "photo_upload",
  "verification_status",
  "profile_completion",
]);

const VERIFICATION_STEP_SCREENS = new Set<ScreenId>([
  "id_upload",
  "face_verification",
  "ocr_processing",
  "profile_confirmation",
  "profile_photo_setup",
  "interest_selection",
  "photo_upload",
  "verification_status",
]);

const PRIMARY_TAB_SCREENS = new Set<ScreenId>([
  "discover",
  "likes",
  "global_chat",
  "chats",
  "profile",
]);

const AppRouter: React.FC = () => {
  const {
    session,
    profile,
    studentVerification,
    photos,
    settings,
    isAdmin,
    loading,
    profileLoaded = true,
    unreadNotifications,
    signOut,
  } = useAuth();
  const [screen, setScreen] = useState<ScreenId>("welcome");
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [history, setHistory] = useState<ScreenId[]>(["discover"]);
  const [inspectedCandidate, setInspectedCandidate] = useState<DiscoveryCandidate | null>(null);
  const [celebrationMatch, setCelebrationMatch] = useState<ActiveMatchCelebration | null>(null);
  const [activeChat, setActiveChat] = useState<{
    matchId: string | null;
    conversationId: string | null;
  }>({ matchId: null, conversationId: null });
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [verificationDraft, setVerificationDraft] = useState<VerificationFlowDraft>({
    idFrontFile: null,
    idFrontPreviewUrl: null,
    idFrontPath: null,
    idBackFile: null,
    idBackPreviewUrl: null,
    idBackPath: null,
    selfiePath: null,
    matchedTemplate: null,
    ocrResult: null,
    faceResult: null,
  });

  const verificationState =
    profile?.identity_verification_state ?? studentVerification?.state ?? "not_started";
  const hasRequiredPhoto = photos.length >= 1;
  const isApprovedAccount =
    (verificationState === "approved" ||
      profile?.verification_status === "photo_verified" ||
      profile?.verification_status === "id_verified") &&
    Boolean(profile?.onboarding_completed);
  const isApprovedStudent = isApprovedAccount && hasRequiredPhoto;

  const navigate = (next: ScreenId) => {
    setHistory((prev) => [...prev.slice(-15), screen]);
    setScreen(next);
  };

  const goBack = (fallback: ScreenId = "discover") => {
    const prev = history[history.length - 1] ?? fallback;
    setHistory((h) => h.slice(0, -1));
    setScreen(prev === screen ? fallback : prev);
  };

  // Automatic routing based on auth, MGU identity verification state, & compulsory 1-photo rule
  useEffect(() => {
    if (loading) return;
    if (!session) {
      if (!["welcome", "register", "login", "splash", "help_support"].includes(screen)) {
        setScreen("welcome");
      }
      return;
    }

    if (!profileLoaded) return;
    if (isAdmin && screen === "admin_dashboard") return;
    if (
      profile?.account_status &&
      ["suspended", "pending_deletion", "deleted"].includes(profile.account_status) &&
      !isAdmin
    ) {
      return;
    }

    if (!isApprovedAccount) {
      if (!VERIFICATION_STEP_SCREENS.has(screen)) {
        if (verificationState === "not_started") {
          setScreen("id_upload");
        } else {
          setScreen("verification_status");
        }
      }
      return;
    }

    if (!hasRequiredPhoto) {
      if (screen !== "profile_photo_setup" && screen !== "interest_selection") {
        setScreen("profile_photo_setup");
      }
      return;
    }

    if (
      isApprovedStudent &&
      [
        "splash",
        "welcome",
        "register",
        "login",
        "onboarding",
        "id_upload",
        "face_verification",
        "ocr_processing",
        "profile_confirmation",
        "profile_photo_setup",
      ].includes(screen)
    ) {
      setScreen("discover");
    }
  }, [
    loading,
    profileLoaded,
    session,
    isApprovedAccount,
    hasRequiredPhoto,
    isApprovedStudent,
    verificationState,
    profile?.account_status,
    isAdmin,
    screen,
  ]);

  // Handle Campus QR deep links (?connect=<studentId>) once signed in & approved
  useEffect(() => {
    if (loading || !session || !isApprovedStudent) return;
    const params = new URLSearchParams(window.location.search);
    const connectId = params.get("connect");
    if (!connectId) return;

    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);

    supabase
      .rpc("get_student_by_qr", { p_target_id: connectId })
      .then(({ data, error }) => {
        if (!error && data) {
          setInspectedCandidate(data as DiscoveryCandidate);
          setScreen("profile_details");
        }
      });
  }, [loading, session, isApprovedStudent]);

  const showPrimaryNav = useMemo(
    () => Boolean(session && isApprovedStudent && PRIMARY_TAB_SCREENS.has(screen)),
    [session, isApprovedStudent, screen],
  );

  if (loading) {
    return <SplashScreen />;
  }

  // Enforce server-side account restriction / pending deletion lockout cleanly
  if (
    session &&
    profileLoaded &&
    !isAdmin &&
    profile?.account_status &&
    ["suspended", "pending_deletion", "deleted"].includes(profile.account_status)
  ) {
    const isDeletion = profile.account_status !== "suspended";
    return (
      <div className="min-h-[100dvh] w-full bg-[#0E4F52] md:py-4 md:px-4 flex items-center justify-center">
        <div className="w-full max-w-[430px] rounded-[32px] bg-[#EEF3E8] text-[#0A2426] p-6 space-y-4 shadow-2xl mx-4">
          <h1 className="font-display font-extrabold text-xl text-[#0E4F52]">
            {isDeletion ? "Account Deletion Scheduled" : "Account Suspended"}
          </h1>
          <p className="text-xs text-[#476264] leading-relaxed">
            {isDeletion
              ? "Your duora account has been hidden from discovery and scheduled for deletion. Contact support@duora.app if you requested this by mistake."
              : "Your duora account is currently suspended pending moderation review. You cannot access discovery or chats during suspension."}
          </p>
          <PrimaryActionButton onClick={() => void signOut()}>Sign Out</PrimaryActionButton>
        </div>
      </div>
    );
  }

  if (session && VERIFICATION_STEP_SCREENS.has(screen) && screen !== "photo_upload") {
    const openAdminIfAllowed = isAdmin ? () => navigate("admin_dashboard") : undefined;
    const renderVerificationStep = () => {
      switch (screen) {
        case "id_upload":
          return (
            <IdUploadScreen
              draft={verificationDraft}
              setDraft={setVerificationDraft}
              onNext={() => navigate("face_verification")}
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        case "face_verification":
          return (
            <LiveFaceVerificationScreen
              draft={verificationDraft}
              setDraft={setVerificationDraft}
              onNext={() => navigate("ocr_processing")}
              onManualReviewSubmitted={() => navigate("ocr_processing")}
              onBackToIdUpload={() => navigate("id_upload")}
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        case "ocr_processing":
          return (
            <OcrProcessingScreen
              draft={verificationDraft}
              setDraft={setVerificationDraft}
              onNext={() => navigate("profile_confirmation")}
              onBackToIdUpload={() => navigate("id_upload")}
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        case "profile_confirmation":
          return (
            <ProfileConfirmationScreen
              draft={verificationDraft}
              onApprovedOrSubmitted={(next) => navigate(next)}
              onBackToIdUpload={() => navigate("id_upload")}
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        case "profile_photo_setup":
          return (
            <ProfilePhotoSetupScreen
              onNext={() => navigate(isApprovedAccount ? "discover" : "interest_selection")}
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        case "interest_selection":
          return (
            <InterestsAndHobbiesScreen
              setDraft={setVerificationDraft}
              onNext={() =>
                navigate(
                  isApprovedStudent
                    ? "discover"
                    : isApprovedAccount
                      ? "profile_photo_setup"
                      : "verification_status",
                )
              }
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        case "verification_status":
          return (
            <VerificationStatusScreen
              onEnterApp={() =>
                navigate(hasRequiredPhoto ? "discover" : "profile_photo_setup")
              }
              onStartOrRetryVerification={() => navigate("id_upload")}
              onOpenAdmin={openAdminIfAllowed}
            />
          );
        default:
          return null;
      }
    };
    return (
      <Suspense fallback={<div className="min-h-[100dvh] bg-[#0E4F52] flex items-center justify-center"><LoadingState onOrange label="Loading verification..." /></div>}>
        {renderVerificationStep()}
      </Suspense>
    );
  }

  if (!session && screen === "help_support") {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0E4F52] md:py-4 md:px-4 flex items-center justify-center">
        <div
          id="duora-app-shell"
          className="w-full h-[100dvh] md:h-[min(860px,calc(100dvh-2rem))] md:max-w-[430px] bg-[#EEF3E8] md:rounded-[32px] md:shadow-[0_24px_80px_rgba(0,0,0,0.28)] md:border md:border-white/15 flex flex-col overflow-hidden relative"
        >
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
            <HelpSupportScreen onBack={() => navigate("welcome")} />
          </div>
        </div>
      </div>
    );
  }

  if (
    !session ||
    (AUTH_OR_ONBOARDING_SCREENS.has(screen) &&
      (!isApprovedStudent || ["photo_upload", "profile_completion"].includes(screen)))
  ) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0E4F52] md:py-4 md:px-4 flex items-center justify-center">
        <div
          id="duora-app-shell"
          className="w-full h-[100dvh] md:h-[min(860px,calc(100dvh-2rem))] md:max-w-[430px] bg-[#EEF3E8] md:rounded-[32px] md:shadow-[0_24px_80px_rgba(0,0,0,0.28)] md:border md:border-white/15 flex flex-col overflow-hidden relative"
        >
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
            <AuthScreenRouter screen={screen} navigate={navigate} />
          </div>
        </div>
      </div>
    );
  }

  const openChatThread = (matchId: string, conversationId: string) => {
    setActiveChat({ matchId, conversationId });
    navigate("chat_thread");
  };

  const renderMainScreen = () => {
    switch (screen) {
      case "discover":
        return (
          <DiscoveryScreen
            navigate={navigate}
            onInspectProfile={(c) => {
              setInspectedCandidate(c);
              navigate("profile_details");
            }}
            onMatchCreated={(m) => {
              setCelebrationMatch(m);
              navigate("match_celebration");
            }}
          />
        );
      case "profile_details":
        return (
          <ProfileDetailsScreen
            candidate={inspectedCandidate}
            onBack={() => goBack("discover")}
            onMatchCreated={(m) => {
              setCelebrationMatch(m);
              navigate("match_celebration");
            }}
          />
        );
      case "likes":
        return (
          <IncomingLikesScreen
            navigate={navigate}
            onMatchCreated={(m) => {
              setCelebrationMatch(m);
              navigate("match_celebration");
            }}
          />
        );
      case "match_celebration":
        return (
          <MatchCelebrationScreen
            match={celebrationMatch}
            onOpenChat={(mid, cid) => openChatThread(mid, cid)}
            onKeepSwiping={() => setScreen("discover")}
          />
        );
      case "global_chat":
        return <GlobalChatScreen navigate={navigate} />;
      case "chats":
        return <ChatListScreen navigate={navigate} onOpenChat={openChatThread} />;
      case "chat_thread":
        return (
          <IndividualChatScreen
            matchId={activeChat.matchId}
            conversationId={activeChat.conversationId}
            onBack={() => setScreen("chats")}
          />
        );
      case "notifications":
        return <NotificationsScreen navigate={navigate} onBack={() => goBack("profile")} />;
      case "profile":
        return <ProfileScreen navigate={navigate} />;
      case "edit_profile":
        return <EditProfileScreen navigate={navigate} onBack={() => setScreen("profile")} />;
      case "discovery_settings":
        return <DiscoverySettingsScreen navigate={navigate} onBack={() => goBack("discover")} />;
      case "safety_settings":
        return <SafetySettingsScreen navigate={navigate} onBack={() => setScreen("profile")} />;
      case "security_center":
        return <SecurityCenterScreen onBack={() => setScreen("profile")} />;
      case "verification":
        return <VerificationScreen onBack={() => goBack("profile")} />;
      case "subscription":
        return (
          <SubscriptionScreen
            onSelectPlan={(plan) => {
              setSelectedPlan(plan);
              navigate("payment_status");
            }}
            onBack={() => goBack("profile")}
          />
        );
      case "payment_status":
        return (
          <PaymentStatusScreen
            selectedPlan={selectedPlan}
            onBack={() => setScreen("profile")}
          />
        );
      case "help_support":
        return <HelpSupportScreen onBack={() => goBack("profile")} />;
      case "account_deletion":
        return <AccountDeletionScreen onBack={() => setScreen("profile")} />;
      case "admin_dashboard":
        return <AdminDashboardScreen onBack={() => setScreen("profile")} />;
      default:
        return (
          <DiscoveryScreen
            navigate={navigate}
            onInspectProfile={(c) => {
              setInspectedCandidate(c);
              navigate("profile_details");
            }}
            onMatchCreated={(m) => {
              setCelebrationMatch(m);
              navigate("match_celebration");
            }}
          />
        );
    }
  };

  const requirePinOverlay = Boolean(
    session &&
      !pinUnlocked &&
      settings?.privacy_settings?.require_pin_on_launch &&
      settings?.privacy_settings?.pin_hash
  );

  const isWideAdminView = screen === "admin_dashboard";
  const shellClass = isWideAdminView
    ? "w-full min-h-[100dvh] md:max-w-5xl md:mx-auto md:my-5 md:min-h-[calc(100dvh-2.5rem)] bg-[#EEF3E8] md:rounded-[28px] md:shadow-[0_24px_80px_rgba(0,0,0,0.28)] md:border md:border-white/15 flex flex-col overflow-hidden relative"
    : "w-full h-[100dvh] md:h-[min(860px,calc(100dvh-2rem))] md:max-w-[430px] bg-[#EEF3E8] md:rounded-[32px] md:shadow-[0_24px_80px_rgba(0,0,0,0.28)] md:border md:border-white/15 flex flex-col overflow-hidden relative";

  if (showPrimaryNav) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0E4F52] md:py-4 md:px-4 flex items-center justify-center">
        <div id="duora-app-shell" className={shellClass}>
          {requirePinOverlay && (
            <PinLockOverlay
              expectedHash={settings!.privacy_settings!.pin_hash!}
              biometricEnabled={Boolean(settings?.privacy_settings?.biometric_enabled)}
              onUnlock={() => setPinUnlocked(true)}
              onSignOut={signOut}
            />
          )}
          <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar">
            <Suspense fallback={<LoadingState label="Loading..." />}>{renderMainScreen()}</Suspense>
          </div>
          <BottomNav
            activeScreen={screen}
            onNavigate={navigate}
            unreadChats={unreadNotifications}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full bg-[#0E4F52] md:py-4 md:px-4 flex items-center justify-center">
      <div id="duora-app-shell" className={shellClass}>
        {requirePinOverlay && (
          <PinLockOverlay
            expectedHash={settings!.privacy_settings!.pin_hash!}
            biometricEnabled={Boolean(settings?.privacy_settings?.biometric_enabled)}
            onUnlock={() => setPinUnlocked(true)}
            onSignOut={signOut}
          />
        )}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar">
          <Suspense fallback={<LoadingState label="Loading..." />}>{renderMainScreen()}</Suspense>
        </div>
      </div>
    </div>
  );
};

export function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <AppRouter />
      </AuthProvider>
    </AppErrorBoundary>
  );
}

export default App;
