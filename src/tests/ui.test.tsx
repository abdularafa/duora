import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WelcomeScreen } from "../screens/AuthScreens";
import { BottomNav } from "../components/BottomNav";
import { MatchCelebrationScreen } from "../screens/DiscoveryScreens";
import { SubscriptionScreen } from "../screens/ProfileAndSettingsScreens";
import { CampusQrPanel, extractStudentIdFromQrInput } from "../components/CampusQrPanel";
import {
  IdUploadScreen,
  InterestsAndHobbiesScreen,
  ProfileConfirmationScreen,
  ProfilePhotoSetupScreen,
  VerificationStatusScreen,
} from "../screens/VerificationOnboardingScreens";

const mockAuthState = vi.hoisted(() => ({
  session: null,
  user: { id: "user-1", email: "demo@duora.app" },
  profile: {
    id: "user-1",
    display_name: "Alex",
    verification_status: "photo_verified",
    active_mode: "date",
    onboarding_completed: true,
  },
  photos: [{ id: "p1", public_url: "/avatars/alex.svg", position: 0, is_primary: true }],
  preferences: null,
  settings: null,
  userInterests: [],
  allInterests: [],
  plans: [
    {
      code: "free",
      name: "DUORA Free",
      description: "Core matching & safety",
      price_cents: 0,
      currency: "USD",
      billing_interval: "month",
      features: ["Blocking & reporting included"],
      is_active: true,
      sort_order: 1,
    },
    {
      code: "premium",
      name: "DUORA Premium",
      description: "Advanced filters & likes reveal",
      price_cents: 1999,
      currency: "USD",
      billing_interval: "month",
      features: ["See everyone who liked you"],
      is_active: true,
      sort_order: 2,
    },
  ],
  activeSubscription: null,
  isPremium: false,
  isAdmin: false,
  unreadNotifications: 2,
  notifications: [],
  loading: false,
  profileLoaded: true,
  studentVerification: null,
  refreshAll: vi.fn(),
  refreshNotifications: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => mockAuthState,
}));

describe("DUORA UI & Brand System Tests", () => {
  it("renders WelcomeScreen with midnight teal backdrop, warm amber pill CTA, and Beyond Classrooms slogan", () => {
    const navigate = vi.fn();
    const { container } = render(<WelcomeScreen navigate={navigate} />);

    expect(container.firstElementChild?.className).toContain("bg-[#0E4F52]");
    expect(screen.getByText("Beyond Classrooms.")).toBeInTheDocument();

    const createBtn = screen.getByRole("button", { name: /Create duora Account/i });
    expect(createBtn.className).toContain("bg-[#E07B0F]");
    fireEvent.click(createBtn);
    expect(navigate).toHaveBeenCalledWith("register");
  });

  it("renders all 5 campus navigation tabs with accessible badges and navigation callbacks", () => {
    const onNavigate = vi.fn();
    render(
      <BottomNav
        activeScreen="discover"
        onNavigate={onNavigate}
        likesCount={3}
        unreadChats={1}
      />
    );

    const tabs = ["Discover", "Requests", "Connections", "Chats", "Profile"];
    for (const label of tabs) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Requests" }));
    expect(onNavigate).toHaveBeenCalledWith("likes");
  });

  it("renders 100% free campus access notice without paywalls", () => {
    const onBack = vi.fn();
    render(<SubscriptionScreen onBack={onBack} />);

    expect(screen.getByText("Everything on duora is free")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Back to Profile/i }));
    expect(onBack).toHaveBeenCalled();
  });

  it("renders MatchCelebrationScreen with opening move prompt", () => {
    const onOpenChat = vi.fn();
    const onKeepSwiping = vi.fn();

    render(
      <MatchCelebrationScreen
        match={{
          matchId: "m1",
          conversationId: "c1",
          expiresAt: null,
          firstMoverId: "user-1",
          candidate: {
            id: "user-2",
            display_name: "Maya",
            photo_url: "/avatars/maya.svg",
            opening_move: { enabled: true, question: "Best cafe nearby?", type: "text" },
          },
        }}
        onOpenChat={onOpenChat}
        onKeepSwiping={onKeepSwiping}
      />
    );

    expect(screen.getByText("Two paths just met!")).toBeInTheDocument();
    expect(screen.getByText("Best cafe nearby?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Keep Discovering/i }));
    expect(onKeepSwiping).toHaveBeenCalled();
  });

  it("extracts student IDs cleanly from Campus QR links and renders CampusQrPanel", async () => {
    const sampleId = "11111111-1111-4111-8111-111111111102";
    expect(extractStudentIdFromQrInput(`http://localhost:5173/?connect=${sampleId}`)).toBe(sampleId);
    expect(extractStudentIdFromQrInput(`duora://campus/${sampleId}`)).toBe(sampleId);
    expect(extractStudentIdFromQrInput("invalid-code")).toBeNull();

    render(
      <CampusQrPanel
        userId="11111111-1111-4111-8111-111111111101"
        displayName="Alex"
        yearOfStudy="3rd Year"
        department="Computer Science"
        studentSchool="Mahatma Gandhi University"
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText("Campus QR Connect")).toBeInTheDocument();
    expect(await screen.findByAltText(/duora Campus QR code for Alex/i)).toBeInTheDocument();
  });

  it("renders MGU ProfileConfirmationScreen, skippable InterestsAndHobbiesScreen, and VerificationStatusScreen in Midnight Teal", () => {
    const onNext = vi.fn();
    const { container } = render(
      <ProfileConfirmationScreen
        draft={{
          idFrontFile: null,
          idFrontPreviewUrl: null,
          idFrontPath: null,
          idBackFile: null,
          idBackPreviewUrl: null,
          idBackPath: null,
          selfiePath: null,
          matchedTemplate: null,
          faceResult: null,
          ocrResult: {
            confidence: 84,
            templateId: null,
            templateMatched: false,
            warnings: ["Date of birth could not be extracted cleanly."],
            needsManualReview: true,
            fields: {
              full_name: "Maya Menon",
              university_name: "Mahatma Gandhi University, Kerala, India",
              admission_number: "MGU22ARCH005",
              department: "Architecture",
              date_of_birth: "",
              id_validity_period: "2022-2025",
            },
          },
        }}
        onApprovedOrSubmitted={onNext}
        onBackToIdUpload={vi.fn()}
      />
    );

    expect(container.firstElementChild?.className).toContain("bg-[#0E4F52]");
    expect(screen.getByDisplayValue("Maya Menon")).toBeInTheDocument();
    expect(screen.getByText(/will never automatically reject/i)).toBeInTheDocument();

    const skipMock = vi.fn();
    render(<InterestsAndHobbiesScreen setDraft={vi.fn()} onNext={skipMock} />);
    fireEvent.click(screen.getByRole("button", { name: /Skip for now/i }));
    expect(skipMock).toHaveBeenCalled();

    render(
      <VerificationStatusScreen
        onEnterApp={vi.fn()}
        onStartOrRetryVerification={vi.fn()}
      />
    );
    expect(screen.getByText(/Complete MGU student verification/i)).toBeInTheDocument();

    // Brand-new Google OAuth user (profile = null) lands cleanly on Step 2 IdUploadScreen
    const savedProfile = mockAuthState.profile;
    (mockAuthState as { profile: unknown }).profile = null;
    render(
      <IdUploadScreen
        draft={{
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
        }}
        setDraft={vi.fn()}
        onNext={vi.fn()}
      />
    );
    expect(screen.getByText(/Upload your MGU student ID/i)).toBeInTheDocument();
    (mockAuthState as { profile: unknown }).profile = savedProfile;

    // Compulsory 1-photo setup blocks continuation when photos = [] and enables CTA once 1 photo exists
    const savedPhotos = mockAuthState.photos;
    (mockAuthState as { photos: unknown[] }).photos = [];
    const { rerender } = render(<ProfilePhotoSetupScreen onNext={vi.fn()} />);
    const blockedBtn = screen.getByRole("button", { name: /Add 1 Photo to Continue/i });
    expect(blockedBtn).toBeDisabled();
    expect(screen.getByText(/Required: 1 photo of yourself cannot be skipped/i)).toBeInTheDocument();

    (mockAuthState as { photos: unknown[] }).photos = savedPhotos;
    const onPhotoDone = vi.fn();
    rerender(<ProfilePhotoSetupScreen onNext={onPhotoDone} />);
    const readyBtn = screen.getByRole("button", { name: /Save Photo & Continue/i });
    expect(readyBtn).not.toBeDisabled();
    fireEvent.click(readyBtn);
    expect(onPhotoDone).toHaveBeenCalled();
  });
});
