# DUORA Automated Test & Build Report

**Run Date:** 2026-12-18 (Updated post-Bumble Empower UI & CardStackView overhaul)  
**Supabase Target:** Live Cloud Project `qwpztsryweupaiylbegl` (`https://qwpztsryweupaiylbegl.supabase.co`, `ap-south-1`)  
**Tooling:** Vitest `v3.1.1`, Testing Library (`@testing-library/react`), TypeScript `tsc -b`, Vite `v6.4.6`, Chromium Live E2E

## Summary

| Suite | File | Cases Passed | Duration | Status |
| :--- | :--- | :---: | :---: | :---: |
| Unit Tests (Domain, Filters, Safety, Security) | `src/tests/domain.test.ts` | 7 / 7 | 24 ms | Passed |
| UI & Brand System Tests | `src/tests/ui.test.tsx` | 4 / 4 | 122 ms | Passed |
| Live Integration & RLS Security Tests | `src/tests/supabase-security.test.ts` | 6 / 6 | 5658 ms | Passed |
| **Total Vitest Suite** | **3 files** | **17 / 17** | **7.52 s** | **Passed** |

## Covered Scenarios

1. **`src/tests/domain.test.ts` (Unit Tests)**
   - Exact age calculation (`calculateAge`) and 18+ eligibility boundary (`isAtLeast18`).
   - Haversine approximate kilometer distance calculation (`>= 1 km` privacy floor).
   - Hard discovery filters (`passesHardFilters`): 18+ guard, discovery mode (`date`/`bff`/`bizz`), blocked/excluded sets, gender compatibility, strict age & distance dealbreakers, verification toggle.
   - Profile completeness scoring (`computeProfileCompleteness`) and configurable ranking weights (`DEFAULT_RANKING_WEIGHTS`, sum = `100`).
   - Live expiration countdown formatting (`formatRemainingTime`), opening-move first-message permissions (`canUserSendFirstMessage`), and dynamic plan pricing format (`formatPrice`).
   - Client pre-send respectful message check (`checkMessageRespectfulness`) and timed Snooze duration calculation (`computeSnoozeUntil`).
   - Password strength scorer (`evaluatePasswordStrength`), SHA-256 PIN verifier hashing (`hashSecuritySecret`), and SVG human verification challenge (`generateCaptchaChallenge`).

2. **`src/tests/ui.test.tsx` (Component & Brand Verification — UI suite with mocked `AuthContext`)**
   - `WelcomeScreen` enforces Bumble Empower `#FFC629` honey backdrop, pill CTA, and DUORA tagline `"Where two paths meet."`.
   - `BottomNav` renders all 5 primary tabs (`Discover`, `Likes`, `Matches`, `Chats`, `Profile`) with accessible badges and navigation callbacks.
   - `SubscriptionScreen` renders plans dynamically (`DUORA Free`, `DUORA Premium`, `$19.99`) from context rather than hardcoded prices.
   - `MatchCelebrationScreen` displays match greeting and peer Opening Move prompt.

3. **`src/tests/supabase-security.test.ts` (Live Remote Supabase RLS, RPC & Integration Checks)**
   - Anonymous (`anon`) client denied reads on `profiles`, `user_locations`, `messages`, and admin RPCs while allowing public `interests` reference reads.
   - Authenticated non-admin member (`demo.alex@duora.app`) reads own profile/roles/subscriptions/photos/notifications cleanly, is blocked from `get_admin_overview` and `admin_update_plan_price`, and is blocked from reading another member's `user_locations` coordinates.
   - Live `get_discovery_feed` (with Advanced Filters evaluation) returns PostGIS-ranked compatible candidates while excluding already matched users, and `get_incoming_likes` returns blurred records (`blurred: true`) for `DUORA Free`.
   - Live `record_swipe(..., 'pass')` hides candidate from discovery feed and `backtrack_last_pass` cleanly restores them.
   - Real admin account (`admin@duora.app`) authorized cleanly for `get_admin_overview`.
   - Live `get_profile_insights`, `bff_plans`, `get_likes_sent` queries succeed and `activate_spotlight` enforces paid entitlement gate on server.
   - `user_security_events` enforces anonymous read denial, member `record_security_event` audit logging, and `request_phone_number_recovery`.

## TypeScript & Vite Production Build

Executed `npm run build` (`tsc -b && vite build`) after final code edits:
- Exit code: `0`
- Transformed `1686` modules in `3.21 s`
- Output bundle artifacts:
  - `dist/index.html`: `0.85 kB`
  - `dist/assets/index-Bj6PaHSY.css`: `48.95 kB`
  - `dist/assets/browser-ByjwuzLg.js`: `0.62 kB`
  - `dist/assets/index-DkE7g9Ar.js`: `563.85 kB`

## Live Browser UI & Interaction Verification (`http://localhost:5173/`)

- **Centered Mobile-App Shell:** Verified centered `430px` viewport container (`#duora-app-shell`) without left desktop sidebar, fixed bottom 5-tab bar (`Discover`, `Likes`, `Matches`, `Chats`, `Profile`) mounting immediately post-login without reload.
- **Bumble CardStack & Scrollable Grid:** Verified peeking card underneath, velocity swipe / Pass-button fly-out (`PASS` centered overlay), Backtrack restore, vertical inside-card scrolling (Hero Photo -> About Me -> My Basics chips -> Prompt #1 + Compliment pill -> Secondary Photo #2 -> Interests -> Languages -> Location -> Bottom Pass/SuperSwipe/Like -> Hide & Report), and realistic portrait assets (`/avatars/maya.jpg`, `/avatars/maya-2.jpg`, `/avatars/neha.jpg`, `/avatars/aisha.jpg`, `/avatars/alex.jpg`, HTTP 200).
- **Messaging Composer & Outgoing Bubble:** Verified unclipped 2-row chat composer inside `#duora-app-shell` and live message send with `#FFC629` outgoing bubble.
