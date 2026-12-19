import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WelcomeScreen, LoginScreen } from "../screens/AuthScreens";
import { BottomNav } from "../components/BottomNav";
import { CUSTOM_DEPARTMENT_VALUE, DepartmentInput } from "../components/DuoraUI";
import { MatchCelebrationScreen } from "../screens/DiscoveryScreens";
import { GlobalChatScreen } from "../screens/GlobalChatScreen";
import { HelpSupportScreen, SubscriptionScreen } from "../screens/ProfileAndSettingsScreens";
import { CampusQrPanel, extractStudentIdFromQrInput } from "../components/CampusQrPanel";
import {
  compressAnnouncementImage,
  formatDurationRemaining,
  formatGlobalChatError,
  formatRelativeTimestamp,
  mergeAndFilterActiveMessages,
} from "../lib/globalChatHelpers";
import { supabase } from "../lib/supabase";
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
  photos: [
    {
      id: "p1",
      public_url: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
      position: 0,
      is_primary: true,
    },
  ],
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

    const tabs = ["Discover", "Requests", "Global Chat", "Chats", "Profile"];
    for (const label of tabs) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByRole("button", { name: "Connections" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Global Chat" }));
    expect(onNavigate).toHaveBeenCalledWith("global_chat");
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
            photo_url: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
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

  it("enforces 24h message expiration helpers and rejects invalid announcement media", async () => {
    const now = Date.parse("2026-12-19T12:00:00Z");
    const active = mergeAndFilterActiveMessages(
      [
        {
          id: "expired-msg",
          user_id: "u1",
          message_text: "Expired",
          parent_message_id: null,
          parent_preview: null,
          image_path: null,
          is_admin_announcement: false,
          is_pinned: false,
          created_at: "2026-12-18T11:59:00Z",
          expires_at: "2026-12-19T11:59:00Z",
          author: { id: "u1", display_name: "Old", avatar_url: null, is_admin: false },
          reactions: [],
        },
      ],
      [
        {
          id: "fresh-msg",
          user_id: "u2",
          message_text: "നമസ്കാരം Campus!",
          parent_message_id: null,
          parent_preview: null,
          image_path: null,
          is_admin_announcement: false,
          is_pinned: false,
          created_at: "2026-12-19T11:55:00Z",
          expires_at: "2026-12-20T11:55:00Z",
          author: { id: "u2", display_name: "Maya", avatar_url: null, is_admin: false },
          reactions: [{ emoji: "🔥", count: 2, reacted_by_me: true }],
        },
      ],
      now,
    );

    expect(active).toHaveLength(1);
    expect(active[0].id).toBe("fresh-msg");
    expect(formatRelativeTimestamp("2026-12-19T11:55:00Z", now)).toBe("5m");
    expect(formatDurationRemaining("2026-12-19T13:30:00Z", now)).toBe("1h 30m left");

    const badVideo = new File(["video"], "clip.mp4", { type: "video/mp4" });
    await expect(compressAnnouncementImage(badVideo)).rejects.toThrow(/JPEG, PNG, or WebP/i);
  });

  it("renders minimalist GlobalChatScreen without search or user media upload controls", async () => {
    Element.prototype.scrollIntoView = vi.fn();

    const rpcSpy = vi.spyOn(supabase, "rpc").mockImplementation((async (fnName: string) => {
      if (fnName === "get_global_chat_feed") {
        return {
          data: {
            allowed: true,
            mute: null,
            ban: null,
            pinned: [
              {
                pinned_id: "pin-1",
                message_id: "msg-pin",
                admin_id: "admin-1",
                pinned_at: new Date().toISOString(),
                display_order: 0,
                message_text: "Campus Hackathon starts Friday!",
                image_path: null,
                created_at: new Date().toISOString(),
                expires_at: new Date(Date.now() + 86400_000).toISOString(),
                author_name: "duora Admin",
                author_avatar: null,
              },
            ],
            messages: [
              {
                id: "msg-1",
                user_id: "user-2",
                message_text: "എല്ലാവർക്കും സ്വാഗതം! Welcome to duora",
                parent_message_id: "old-parent",
                parent_preview: {
                  id: "old-parent",
                  author_name: "",
                  message_text: "",
                  available: false,
                },
                image_path: null,
                is_admin_announcement: false,
                is_pinned: false,
                created_at: new Date().toISOString(),
                expires_at: new Date(Date.now() + 86400_000).toISOString(),
                author: {
                  id: "user-2",
                  display_name: "Maya",
                  avatar_url: null,
                  is_admin: false,
                },
                reactions: [{ emoji: "❤️", count: 1, reacted_by_me: false }],
              },
            ],
          },
          error: null,
        } as never;
      }
      return { data: null, error: null } as never;
    }) as never);

    const fromSpy = vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    } as never);

    const mockChannel = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
      unsubscribe: vi.fn().mockResolvedValue("ok"),
    };
    const channelSpy = vi.spyOn(supabase, "channel").mockReturnValue(mockChannel as never);
    const removeChannelSpy = vi.spyOn(supabase, "removeChannel").mockResolvedValue("ok" as never);

    try {
      const { unmount } = render(<GlobalChatScreen navigate={vi.fn()} />);

      expect(await screen.findByText("Campus Hackathon starts Friday!")).toBeInTheDocument();
      expect(screen.getByText("Global Chat")).toBeInTheDocument();
      expect(screen.getByText("A shared space for the duora community.")).toBeInTheDocument();
      expect(screen.getByText(/എല്ലാവർക്കും സ്വാഗതം!/)).toBeInTheDocument();
      expect(screen.getByText(/Original message expired or was deleted/i)).toBeInTheDocument();
      expect(screen.getByPlaceholderText("What’s happening?")).toBeInTheDocument();
      expect(screen.getByText("1000 left")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();

      // Explicitly verify absent search & user media upload controls & online counter
      expect(screen.queryByPlaceholderText(/search/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /search/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/online/i)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/upload image/i)).not.toBeInTheDocument();
      unmount();
    } finally {
      rpcSpy.mockRestore();
      fromSpy.mockRestore();
      channelSpy.mockRestore();
      removeChannelSpy.mockRestore();
    }
  });

  it("allows selecting a listed department or switching to manual custom course entry", () => {
    const onChange = vi.fn();
    const { rerender } = render(<DepartmentInput value="Computer Science" onChange={onChange} />);

    const select = screen.getByRole("combobox", { name: /Department/i }) as HTMLSelectElement;
    expect(select.value).toBe("Computer Science");
    expect(screen.queryByRole("textbox", { name: /Custom department/i })).not.toBeInTheDocument();

    fireEvent.change(select, { target: { value: CUSTOM_DEPARTMENT_VALUE } });
    expect(onChange).toHaveBeenCalledWith("");

    rerender(<DepartmentInput value="" onChange={onChange} />);
    const manualInput = screen.getByRole("textbox", { name: /Custom department/i });
    fireEvent.change(manualInput, { target: { value: "BCA Data Science" } });
    expect(onChange).toHaveBeenLastCalledWith("BCA Data Science");

    rerender(<DepartmentInput value="BCA Data Science" onChange={onChange} />);
    expect((screen.getByRole("combobox", { name: /Department/i }) as HTMLSelectElement).value).toBe(
      CUSTOM_DEPARTMENT_VALUE,
    );
    expect(screen.getByDisplayValue("BCA Data Science")).toBeInTheDocument();
  });

  it("removes developer demo login bypasses, exposes legal privacy/terms screens, and sanitizes chat errors", () => {
    const nav = vi.fn();
    render(<LoginScreen navigate={nav} />);
    expect(screen.queryByText(/Developer test accounts/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sign in Alex/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sign in Dev/i)).not.toBeInTheDocument();

    render(<HelpSupportScreen onBack={vi.fn()} />);
    expect(screen.getByText(/Privacy Policy & Data Protection/i)).toBeInTheDocument();
    expect(screen.getByText(/Terms of Use & 18\+ Eligibility/i)).toBeInTheDocument();
    expect(screen.getByText(/Student & Biometric Verification Retention/i)).toBeInTheDocument();

    expect(formatGlobalChatError("Rate limit reached: max 5 messages per minute.")).toMatch(/Rate limit/i);
    expect(formatGlobalChatError('new row violates check constraint "pg_xyz"', "Friendly fallback")).toBe(
      "Friendly fallback",
    );
  });
});
