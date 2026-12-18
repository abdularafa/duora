# DUORA — Where two paths meet.

DUORA is an original full-stack dating and social discovery platform inspired by publicly observable workflows and reverse-engineered product capabilities of mobile dating apps (documented in `BUMBLE_RESEARCH.md`), implemented from scratch using **React, TypeScript, Tailwind CSS, Vite**, and **Supabase** (`PostgreSQL`, `PostGIS`, `Auth`, `Storage`, `Realtime`, `Edge Functions` / `SECURITY DEFINER` RPCs).

## Brand System

| Role | Name | Hex | Usage |
| :--- | :--- | :--- | :--- |
| Primary | Red Orange | `#F42902` | Discovery backdrop, headers, pass button icon |
| Secondary | Snowy White | `#FDFDFF` | Profile cards, card surfaces, pass button circle |
| Action | Yellow Punk | `#CCFF00` | Like Heart button, primary CTAs, verified badges |
| Text | Charcoal / Slate | `#171717` / `#777777` | Primary & secondary text on Snowy White |
| On Primary | Off-White | `#FDFDFF` | Text on Red Orange surfaces |

## Architecture & Modules

1. **Authentication & 18+ Onboarding**: Email, Password Reset, Magic Link, Phone OTP, Age verification (`18+`), 3-step onboarding, multi-category favorite interests, drag/reorder Supabase Storage photo gallery (`profile-photos`), and Opening Move setup.
2. **Discovery & PostGIS Ranking Engine**: Multi-mode (`Date`, `BFF`, `Bizz`), swipeable pointer-drag & keyboard cards, photo galleries, profile detail drawer, Backtrack pass rewind, SuperSwipe, Compliments, distance/age dealbreakers, and Travel Mode.
3. **Atomic Matching & Configurable Conversation Rules**: Mutual match detection, duplicate match prevention, `24h` countdown timers, `+24h` extend, expired Rematch, Opening Move policy enforcement, and Instant Meet QR code.
4. **Realtime Messaging & Safety**: Supabase Realtime `postgres_changes` + Broadcast typing indicators, `chat-media` photo uploads, read receipts, Question Game cards, Inline Polls, Share-My-Date safety check-ins, Block, Unmatch, and Reporting.
5. **Verification, Freemium Subscriptions & Admin Console**: Pose selfie verification (`verification-selfies`), blurred Incoming Likes (`DUORA Free`) vs unlocked (`DUORA Premium`), dynamic database-driven pricing (`subscription_plans`), backend purchase verification (`verify_purchase` / `restore_purchases`), and a role-guarded Admin & Moderation Dashboard (`user_roles`, reports queue, verification review, photo moderation, dynamic rule/pricing configuration, audit logs).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env.local` (copy `.env.example`):
   ```env
   VITE_SUPABASE_URL=https://qwpztsryweupaiylbegl.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-supabase-publishable-key>
   ```
3. Run database migrations & seed script (`scripts/seed-demo.sql`) on your Supabase project.
4. Start the localhost development server:
   ```bash
   npm run dev -- --port 5173
   ```
   Open [http://localhost:5173](http://localhost:5173).

## Seeded Test Accounts (Live Supabase Auth)

- **Member Account**: `demo.alex@duora.app` / `DuoraDemo2026!` (Bengaluru profile, pre-seeded discovery feed, incoming likes from Maya & Neha, active match/chat with Aisha)
- **Admin Account**: `admin@duora.app` / `DuoraAdmin2026!` (Full access to the Admin & Moderation Dashboard)

## Scripts

- `npm run dev` — Start Vite dev server on port `5173`
- `npm test` — Run unit, UI, integration, and live Supabase RLS security tests (`vitest run`)
- `npm run build` — Run TypeScript check (`tsc -b`) and production Vite bundle (`vite build`)
