# DUORA API & RPC Specification

## 1. Supabase Auth Flows
- **Email Sign Up / Sign In:** `supabase.auth.signUp()`, `signInWithPassword()`, `resetPasswordForEmail()`.
- **Phone OTP:** `supabase.auth.signInWithOtp({ phone })` + `verifyOtp({ phone, token, type: 'sms' })`.
- **OAuth:** `supabase.auth.signInWithOAuth({ provider: 'google' | 'github' })`.
- **18+ Enforcement:** Validated in UI, enforced by DB `CHECK (date_of_birth <= CURRENT_DATE - INTERVAL '18 years')` and Edge validation.

## 2. Database RPCs (PostgreSQL `SECURITY INVOKER` / Controlled `SECURITY DEFINER`)

| RPC | Arguments | Behavior |
| :--- | :--- | :--- |
| `get_discovery_feed` | `p_limit int, p_offset int, p_mode text` | Applies hard filters (18+, gender compatibility, age range, discovery visibility, non-suspended, not blocked either way, not matched, not passed, not already liked, radius via PostGIS `ST_DWithin`) and computes configurable weighted ranking (`30/20/20/15/10/5`). Returns sanitized profiles + `distance_km` (no raw lat/lng). |
| `record_swipe` | `p_target_id uuid, p_action text, p_compliment text, p_target_section text` | Validates daily free like limit (`platform_config` + `subscriptions`), records pass or like/superswipe/compliment, atomically detects mutual like, creates canonical `matches` row + `conversations` row + `notifications`, returns `{ matched, match_id, conversation_id, remaining_likes }`. |
| `backtrack_last_pass` | `p_target_id uuid` | Premium or limited free backtrack: removes pass row so profile re-enters discovery; explicitly rejects backtracking a right-swipe/like (matching Bumble's rule). |
| `extend_match` | `p_match_id uuid` | Extends `expires_at` by +24 hours if match is active and `extended_count` allows (1 free/day or unlimited on Premium). |
| `rematch_expired_match` | `p_match_id uuid` | Premium feature: reopens an expired match with a fresh 24h window. |
| `unmatch_user` | `p_match_id uuid, p_block boolean` | Updates match to `unmatched`, closes conversation, optionally inserts `blocks`. |
| `get_incoming_likes` | `p_limit int` | Returns full sender cards if user has active `premium`/`premium_plus`, or anonymized/blurred count + preview metadata if on `free`. |
| `mark_conversation_read` | `p_conversation_id uuid` | Sets `read_at = now()` on unread messages from peer. |
| `get_admin_overview` | none | Verifies `private.is_admin()`; returns user counts, pending verifications, pending reports, active subscriptions, revenue summary. |

## 3. Supabase Edge Functions

| Function | Method | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `verify-purchase` | `POST` | Bearer JWT | Validates plan/pack against `subscription_plans` (never trusts client price), verifies checkout token/receipt, writes `subscriptions` + `notifications` + `audit_logs`. |
| `admin-moderation` | `POST` | Bearer JWT (Admin/Mod) | Approves/rejects `verifications` and `profile_photos`, resolves `reports`, suspends/unsuspends accounts, processes `moderation_appeals`, updates `platform_config` / `subscription_plans`, logs to `audit_logs`. |
| `process-match-lifecycle` | `POST` | Bearer JWT / Cron | Marks overdue matches `expired`, sends pre-expiration reminders, handles scheduled account deletion grace periods. |

## 4. Realtime Channels
- `postgres_changes` on `messages` filtered by `conversation_id=eq.<id>`
- `postgres_changes` on `matches` and `notifications` for current user
- `broadcast` channel `typing:<conversation_id>` for live typing indicators
