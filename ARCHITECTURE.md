# DUORA System Architecture

> *"Where two paths meet."* — Original full-stack dating and social discovery platform informed by Bumble `v5.496.0` reverse-engineering research.

## 1. High-Level Architecture

```mermaid
flowchart TB
  subgraph Client["Frontend (React 19 + TypeScript + Tailwind CSS + Vite)"]
    UI["27 Screens & 5 Primary Tabs (Discover, Likes, Matches, Chats, Profile)"]
    Store["Auth / Profile / Realtime State Hooks"]
    SupaJS["@supabase/supabase-js (Anon / Publishable Key Only)"]
    UI --> Store --> SupaJS
  end

  subgraph Supabase["Supabase Platform (PostgreSQL + PostGIS + Auth + Storage + Realtime + Edge Functions)"]
    Auth["Supabase Auth (Email, Phone OTP, OAuth)"]
    DB["PostgreSQL 17 + PostGIS (16 Core Tables + Audit Logs + Config)"]
    RLS["Row Level Security + Explicit Role Grants"]
    RPC["Atomic SQL RPCs (record_swipe, get_discovery_feed, extend_match, rematch_expired, mark_messages_read)"]
    RT["Supabase Realtime (Postgres Changes + Presence/Typing Broadcast)"]
    Storage["Supabase Storage (profile-photos, chat-media, verification-selfies)"]
    Edge["Supabase Edge Functions (verify-purchase, moderate-content, expire-matches, admin-actions)"]
  end

  SupaJS -->|"JWT Session"| Auth
  SupaJS -->|"Data API (RLS Enforced)"| DB
  SupaJS -->|"Signed Uploads / Public & Private Buckets"| Storage
  SupaJS -->|"WebSocket Subscriptions"| RT
  SupaJS -->|"HTTPS + JWT"| Edge
  Edge -->|"Service Role (Server-Only)"| DB
  DB --> RLS
  DB --> RPC
```

## 2. Core Architectural Principles

1. **Strict Client/Server Security Boundary:**
   - The browser client uses ONLY `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable key). Service-role keys are NEVER embedded in Vite/browser bundles.
   - All privileged mutations (payment/subscription verification, admin moderation/suspensions/appeals, configurable policy updates, verification approvals) execute either via RLS-checked admin functions or Supabase Edge Functions that verify the caller's JWT and `app_metadata.role`.
   - `raw_user_meta_data` is never trusted for authorization (`role`, `is_admin`, `subscription_plan`).
2. **Atomic Matching & Anti-Duplicate Guarantees:**
   - `record_swipe` runs inside a single PostgreSQL transaction with row-level ordering/unique constraints on `(least(user1_id, user2_id), greatest(user1_id, user2_id))` so concurrent mutual likes create exactly one `matches` row and one `conversations` row without race conditions.
3. **Geospatial Privacy:**
   - Exact latitude/longitude (`location` PostGIS `geography(Point, 4326)`) is stored in a restricted column / never returned directly to other users via discovery queries. Discovery RPC returns only rounded approximate distance in kilometers (`distance_km`) and city/region display name.
4. **Configurable Conversation Policy & Recommendation Engine:**
   - `conversation_policies` and `ranking_weights` tables allow administrators to configure conversation modes (e.g., 24h first-move window, Opening Moves enabled, 24h reply window) and recommendation weights (`30 / 20 / 20 / 15 / 10 / 5`) without code deploys.
5. **Realtime Messaging & Match Timers:**
   - `messages` and `notifications` broadcast via Supabase Realtime `postgres_changes`. Typing indicators use ephemeral Supabase Realtime Broadcast channels per conversation. Match expiration timestamps (`expires_at`) drive live client countdowns and server-side status transitions.
6. **Freemium Business Model Integrity:**
   - `DUORA FREE` includes all essential safety features (reporting, blocking, unmatching, appeal, verification, account deletion).
   - `DUORA PREMIUM` unlocks incoming likes reveal (`likes`), advanced filters, unlimited daily likes, backtrack on passes, Travel Mode, Incognito Mode, and visibility boosts. Pricing is loaded from `subscription_plans` (never hardcoded in UI).

## 3. Directory Structure

```text
duora/
├── docs & tracking: BUMBLE_RESEARCH.md, ARCHITECTURE.md, DATABASE_SCHEMA.md,
│                    API_DOCUMENTATION.md, DUORA_ROADMAP.md, PROJECT_PROGRESS.md, TEST_REPORT.md
├── supabase/
│   ├── config.toml
│   ├── migrations/
│   │   ├── 202612180001_core_schema.sql
│   │   ├── 202612180002_rls_and_grants.sql
│   │   ├── 202612180003_functions_and_matching.sql
│   │   ├── 202612180004_storage_and_seed.sql
│   │   └── 202612180005_security_and_hardening.sql
│   └── functions/
│       ├── verify-purchase/index.ts
│       ├── admin-moderation/index.ts
│       └── process-match-lifecycle/index.ts
├── src/
│   ├── styles/ (Tailwind v4 / tokens for #F42902, #FDFDFF, #CCFF00)
│   ├── types/ (Database & domain TypeScript models)
│   ├── lib/ (supabase client, recommendation scoring, distance, age, validation)
│   ├── contexts/ (AuthContext, AppStateContext, Toast/NotificationContext)
│   ├── components/ (Reusable cards, buttons, modals, countdowns, badges, bottom nav)
│   ├── screens/ (All 27 screens organized by module)
│   └── tests/ (Unit, integration, RLS/security, and UI tests via Vitest + Testing Library)
└── package.json, vite.config.ts, tsconfig.json, .env.example, README.md, DEPLOYMENT.md
```
