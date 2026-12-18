# Bumble Product Reverse-Engineering Report (`com.bumble.app` v5.496.0)

> **Methodology & Attribution:** Findings below come from direct inspection of the installed Android application (`com.bumble.app`, `versionName: 5.496.0`, `versionCode: 4165`, `minSdk: 32`, `targetSdk: 36`) pulled via REA ADB (`ev_e43b216640c0c83b8814524893d589984340c363acaa4cd03b8f69fa3d4714bc`, `ev_7831f36e8ea578adda6f631ac3fc23566635b30297a7e102754402abcb920024`), inspected with REA JADX (`ev_27546c67a90ea6728c2b6507f0c6af7487ac65e4295c170ecf6f95caa15396bf`), decoded with REA Apktool (`ev_da9a2d8bdf722d46af49dc3f3c5eeaa123e2c52c3fc4df88ec69ff2a49193f4a` + `base.apk` string tables), and live BlueStacks screen capture (`screen.png`). No proprietary Bumble source code, graphics, or trademarks are copied into DUORA.

---

## 1. Verified Facts vs. Inferred Architecture & Unknowns

| Area | Verified Observed Evidence (APK / Live UI) | Inferred Backend / Product Behavior | Unknown Implementation Details |
| :--- | :--- | :--- | :--- |
| **App Identity & Shell** | `BumbleLauncherActivity`, `DeeplinkLandingActivity` (`bumble://landto/`, `bumble.com/aa/*`, `/u/*`, `/nav`), `Bumble2MainActivity`. | Single-activity / multi-activity hybrid shell using Appyx / RIBs (`com.bumble.appyx.*`) and Jetpack Compose interop (`ComposeInteropView`). | Internal feature-flag values on Bumble's Statsig (`CachedStatsigBootstrap`) server. |
| **Authentication** | Landing buttons (`Continue with Google`, `Continue With Facebook`, `Continue with other methods`, `Use cell number`, `I have an account`), Auth0 redirect callbacks (`auth.cloud.bumble.com`), SMS/Voice call OTP verification (`bumble.registration.phone.number.*`), ArkoseLabs captcha (`ArkoseLabsAPI.html`), biometric quick sign-in (`USE_BIOMETRIC`). | Federated OAuth + phone OTP session issuance backed by Auth0 / Bumble BAPI (`com.bumble.bapi.*`) with bot protection. | Exact server token TTLs, fraud-risk scoring thresholds, and device fingerprinting weights. |
| **Onboarding** | Name, birthday (`RegDatePicker`, `BlockerAgeVerification`), extended gender + show/hide toggle + who-to-be-shown-to (`ExtendedGenderSelectionActivity`), pronouns (`GenderPronounsActivity`), ethnicity (optional), work & education (`WorkAndEducationActivity`), photos/crop (`MultiPhotoCropperFeature`, `BumblePhotoPickerActivity`), prompts (`PromptsScreenNode`), interests + Favorite/Super Interest (`InterestBadgesActivity`, `SuperInterestSelectionParams`), Opening Moves (`FirstMoveQuestionsContainerNode`). | Multi-step progressive onboarding storing profile fields, media uploads (`PhotoMultiUploadService`), and initial preferences before entering the discovery stack. | Server-side minimum photo face-detection thresholds and initial ELO/desirability seeding. |
| **Discovery & Tabs** | 5 primary tab assets (`tab_bar_profile_bumble`, `tab_bar_discover_bumble`, `tab_bar_encounters_bumble`, `tab_bar_beeline_bumble`, `tab_bar_connections_bumble`) + `bumble.tab_bar.*` (`Profile`, `Discover`/`For You`/`Best Bees`, `People`, `Liked You`, `Chats`). Modes: Date, BFF, Bizz (`ModePickerActivity`). | Mode-isolated discovery pools (`disableDating` deletes Date matches when turned off). Card stack (`CardStackView`) supports swipe left (Pass), swipe right (Like), SuperSwipe, Compliment/Note (`SendComplimentActivity`), Backtrack/Rewind (passes only), and Daily Vote Cap (`VoteCapInfo`). | Exact proprietary Bumble ranking / collaborative-filtering weights and daily free-like quota formula. |
| **Matching & First Move** | `ExtendMatch`, `NavigationResult$Payment$Rematch`, `InstantMatchActivity` (QR code), `FirstMoveActivity`, `bumble.24h.*` ("24 hours to respond", "It Takes Two to Tango"), `bumble.boom.match_explanation.opening_move.initiator`. | Mutual right-swipes create a match with a 24-hour countdown to send the first move, plus a 24-hour reply window. Opening Moves let matches respond to a preset question/image; Extend adds +24h; Rematch revives expired matches. | Server cron/scheduler granularity for match expiration notifications. |
| **Messaging & Calls** | `ConversationActivity`, `InitialChatScreenV3Node`, `com.bumble2.chat.stream.contract.*`, `BumbleQuestionGameActivity`, `bumble.poll.*`, `GiphyResponse`, `BumbleChatMediaCapturerActivity`, `VideoChatContainerActivity`, `CallActivity`, `ShareDateDetailsContainerNode`. | Real-time chat (Stream Chat contract + Badoo chatoff) supporting text, edit/resend, delivery/read receipts, typing indicators, GIFs, voice notes, photos/video, Question Game (hidden until both answer), inline Polls, WebRTC audio/video calls, and Share Date safety cards. | Exact Stream Chat server webhooks and media retention TTLs. |
| **Verification & Safety** | `PhotoVerificationDialogActivity`, `DocumentPhotoVerificationContainerRouter`, `StudentVerificationActivity`, Veriff + Au10tix SDKs, `UnifiedReportUserActivity`, `BumbleIllegalContentReportingActivity`, `StoredBlockedEntry` (phone contact blocking), `BlockerContentModerated`, `BlockerAppealTimeline`. | Selfie pose verification + ID/document liveness verification; unified Hide/Unmatch/Block/Report flow (`Stolen photo`, `Rude or abusive`, `Scammer`, `Sending spam`, `Inappropriate content`); moderation blockers with appeal timeline. | Automated ML photo moderation thresholds and trust-score rules. |
| **Premium & Visibility** | `BumbleProductType`, `PaywallRouteType`, `PremiumTrialActivity`, `PremiumOnboardingActivity`, `PremiumPlusOnboardingActivity`, `SpotlightPurchaseActivityV2`, `LaunchTeleportActivity` (Travel Mode), `bumble.settings.incognito.*`, `bumble.settings.invisible_mode_button.*` (Snooze). | Freemium model: Free (daily like cap, basic filters, blurred Liked You), Boost / Premium (unlimited likes, see Liked You, Advanced Filters, Backtrack, Extend/Rematch, Travel Mode, Incognito), Premium+ (priority visibility, Profile Insights, Trending), plus Spotlight & SuperSwipe/Compliment consumables. | Dynamic geo-segmented pricing and A/B paywall experiments. |

---

## 2. Observable Screen & Activity Inventory (Key Screens)

1. **Splash & Landing (`BumbleLauncherActivity`, `screen.png`):** Yellow brand backdrop, Bumble logo, primary CTA `"Create an account"`, secondary `"I have an account"`, Terms & Privacy Policy links; OAuth (`Google`, `Facebook`), phone number, or email/other methods.
2. **Captcha & Bot Gate (`CaptchaActivity`, `ArkoseLabsAPI.html`):** Challenge verification during registration/login.
3. **Age & Birthday Verification (`RegDatePicker`, `BlockerAgeVerification`):** DD/MM/YYYY entry, 18+ eligibility enforcement.
4. **Onboarding Wizard:**
   - Name entry
   - Gender & Extended Gender (`Woman`, `Man`, `Nonbinary`, `More options...`, `Display my gender identity` toggle, `Who would you like to be shown to?`)
   - Pronouns (`GenderPronounsActivity` with live profile preview)
   - Dating Intentions / Mode Selection (`Date`, `BFF`, `Bizz`)
   - Photo Upload & Multi-Cropper (`BumblePhotoPickerActivity`, `MultiPhotoCropperFeature`, main photo badge)
   - Bio, Work & Education (`WorkAndEducationActivity`, up to 4 jobs/schools), Profile Prompts (up to 3), Interests + Favorite/Super Interest, Opening Moves (`FirstMoveQuestionsContainerNode`)
   - Location permission (`EnableLocationActivity`, approximate city/distance display only)
5. **Discovery / People (`AppMainActivity`, `DiscoveryScreenFeature`, `CardStackView`):**
   - Full-bleed vertical profile card stack with photo gallery tap-left/tap-right pagination, scroll-up full profile details (`About me` badges, `My bio`, `I'm looking for`, `My interests` with commonalities highlighted, `My life`, `Languages`, `Spotify` top artists, `Travel Mode` badge, `Photo verified` / `ID verified` badge).
   - Action buttons: Pass (X), Like (Heart), SuperSwipe, Compliment (`SendComplimentActivity` attached to a specific photo/prompt), Backtrack/Rewind (passes only).
   - Daily Vote Cap modal (`VoteCapUserListActivity`) and End-of-Deck filter-adjust / Spotlight upsell states.
6. **Discover / Best Bees (`Best Bees`, `For You`):** Curated daily compatible picks.
7. **Liked You / Beeline (`BeelineContainerNode`, `LikedYouRoute`):** Grid of incoming likes & compliments — blurred cards with upgrade CTA for Free tier; unblurred cards with Match / Pass actions for Premium.
8. **Match Celebration (`InstantMatchYouMatchedActivity`, `MatchScreenRoute`):** Mutual match celebration with direct first-message input or Opening Move prompt response.
9. **Chats & Match Queue (`ConnectionsContainerRouter`, `MatchQueueWidget`, `ChatListWidget`, `ConnectionsSearchActivity`):**
   - Horizontal Match Queue at top showing 24-hour countdown rings (`ExtendMatch`, `Rematch` for expired matches).
   - Conversation list below with unread badges, filter tabs, and search.
10. **Individual Conversation (`ConversationActivity`, `InitialChatScreenV3Node`):**
    - 24-hour reply/expiration banner (`bumble.24h.converstation.expires.in`)
    - Opening Move / Question Game (`BumbleQuestionGameActivity` — dual-blind reveal) / Poll builder (`bumble.poll.*`) / GIF picker / Voice notes / Media capturer / Audio & Video calls (`VideoChatContainerActivity`) / Share Date (`ShareDateDetailsContainerNode`) / Unmatch & Report menu.
11. **Profile & Profile Editor (`ProfileMenuNode`, `ProfileEditorActivity`, `ProfilePreviewActivity`):**
    - Profile completion meter, Edit/Preview switcher, Photo & Video manager, Bio, Prompts, Opening Moves, Basic Info badges (Height, Exercise, Education, Drinking, Smoking, Cannabis, Looking for, Family plans, Star sign, Politics, Religion, Languages, Hometown), My Plan / Spotlight / Boost cards, Profile Insights.
12. **Filters (`BasicFiltersActivity`, `ExtendedFiltersActivity`):**
    - Basic: Gender preference, Age range slider + dealbreaker toggle, Distance radius slider + dealbreaker toggle.
    - Advanced (Premium): Verified profiles only, Height, Exercise, Drinking, Smoking, Cannabis, Looking for, Family plans, Star sign, Politics, Religion, Education, Languages.
13. **Verification (`VerificationExplanationActivity`, `PhotoVerificationDialogActivity`, `DocumentPhotoVerificationContainerRouter`):**
    - Selfie pose verification, ID + liveness check, status (`not_verified`, `pending`, `verified`, `rejected` with `RejectionReason`).
14. **Safety, Settings & Account Deletion (`SettingsActivity`, `SecurityActivity`, `UnifiedReportUserActivity`, `BumbleIllegalContentReportingActivity`):**
    - Snooze Mode (24h / 72h / 1 week / indefinite + away status), Incognito Mode, Travel Mode (`LaunchTeleportActivity`), Notification settings, Blocked contacts, Report & Block reasons, Account Deletion alternatives (Hide / Switch to BFF / Billing support / Delete account).
15. **Paywall & Subscriptions (`BumblePlanComparisonActivity`, `CheckoutRoute`, `SubscriptionStatusActivity`):**
    - Plan comparison (`Free`, `Boost`, `Premium`, `Premium+`), consumable packs (`Spotlight`, `SuperSwipe`, `Compliments`), payment verification & restore purchases.

---

## 3. Observable User Journeys

```mermaid
flowchart LR
  A["Splash / Landing"] --> B["Auth (Email / Phone / OAuth + Captcha)"]
  B --> C["Age Gate (18+)"]
  C --> D["Onboarding (Name, Gender, Preferences, Intent, Location, Interests, Photos, Prompts, Opening Move)"]
  D --> E["Main App (5 Tabs: Discover, Likes, Matches, Chats, Profile)"]
  E --> F{"Swipe / React"}
  F -->|"Pass (X)"| G["Record Pass (Eligible for Backtrack)"]
  F -->|"Like / SuperSwipe / Compliment"| H{"Mutual Like?"}
  H -->|"No"| I["Add to Receiver Liked You (Beeline)"]
  H -->|"Yes"| J["Match Celebration + 24h Timer Created"]
  J --> K["Conversation Opened (Opening Move / First Move Rules)"]
  K --> L["Realtime Chat, Question Game, Polls, Media, Share Date"]
  J -->|"Timer Expires"| M["Expired Match (Eligible for Rematch)"]
```

---

## 4. Key Design Translation to DUORA

While keeping 100% of the functional richness uncovered in Bumble `v5.496.0`, DUORA applies its own original identity:
- **Brand:** **DUORA** — *"Where two paths meet."*
- **Palette:** Red Orange (`#F42902`) dominant discovery backdrop & pass X icon, Snowy White (`#FDFDFF`) card surfaces & pass button, Yellow Punk (`#CCFF00`) primary Like heart button & selected/highlight actions, `#171717` / `#777777` text on white, `#FDFDFF` text on orange.
- **Navigation:** 5 mobile-first primary tabs: `Discover`, `Likes`, `Matches`, `Chats`, `Profile`.
- **Configurable Conversation Rules:** Supports Bumble-style Opening Moves & 24-hour timed first-move/reply rules, configurable by admin policy (`open`, `opening_move_first`, `match_initiator_first`, `timed_24h`).

---

## 5. Deep Login & Security Inspection (`bumble-5.374.0.apk`)

Direct REA inspection (`inspect_apk_signature`, `inspect_artifact`, `project_android_application_graph`, JADX class inspection, and Apktool string decoding) of `bumble-5.374.0.apk` (SHA-256 `5211325fb0261a429db8bbb062a65eeab95d360f5b123e72e950d6fc40c78ebe`, `versionCode: 3386`, `minSdk: 21`, `targetSdk: 34`, `56,370` classes, `4,475` resources, `55` permissions, v1/v2/v3 signing + SourceStamp) revealed the following additional authentication & security patterns incorporated as original DUORA modules:

| Capability | Verified APK Evidence (`bumble-5.374.0.apk`) | DUORA Parity Implementation |
| :--- | :--- | :--- |
| **OAuth & Linked Providers** | `BumbleOAuthChromeTabsResultActivity`, `OAuthChromeTabsLaunchActivity`, `FacebookLoginActivity`, `SignInHubActivity`, `bumble.link_accounts.settings_item` | Google & Apple OAuth entry points on `WelcomeScreen` + Linked Login Methods viewer & `linkIdentity` controls inside `SecurityCenterScreen`. |
| **Biometrics & App PIN Lock** | `USE_BIOMETRIC`, `USE_FINGERPRINT`, `BiometricPrompt`, `PinCodeInputView`, `badoo.biometricsignin.*`, `bumble.logout_confirmation.biometrics.*` | WebAuthn detection + SHA-256 hashed 4-digit Launch Security PIN (`set_security_pin_hash`), `PinLockOverlay`, and Pre-Logout Biometric Opt-In Modal (`LogoutConfirmationModal`). |
| **Human Captcha Gate** | `CaptchaActivity`, `bumble.captcha.*`, `a11y.captcha.change.code` | Original DUORA SVG glyph verification widget (`DuoraCaptchaGate`), enforced on Registration and triggered after 3 failed password attempts. |
| **Lost Phone Recovery** | `com.bumble.stillyournumber.StillYourNumberRouter` | `"Lost phone? / Still Your Number?"` recovery workflow on `LoginScreen` backed by `request_phone_number_recovery`. |
| **Security & Consent Hub** | `SecurityActivity`, `OidcSecurityUtil`, `ConsentManagementToolActivity`, `BumbleSourcePointPrivacyManagerActivity` | `SecurityCenterScreen` showing device login/security logs (`user_security_events`), global session sign-out (`signOut({ scope: 'global' })`), and granular consent toggles. |
