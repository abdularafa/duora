# DUORA PostgreSQL & PostGIS Database Schema

All tables live in `public` (plus private security helpers in `private` schema), have **Row Level Security (RLS) enabled**, explicit `GRANT` privileges per role (accounting for Supabase's 2026 default non-exposure of new `public` tables), foreign key indexes, and check/unique constraints.

## 1. Entity-Relationship Overview

```mermaid
erDiagram
  profiles ||--o{ profile_photos : has
  profiles ||--|| preferences : configures
  profiles ||--|| user_settings : configures
  profiles ||--o{ user_interests : selects
  interests ||--o{ user_interests : tagged_in
  profiles ||--o{ likes : sends_or_receives
  profiles ||--o{ passes : sends_or_receives
  profiles ||--o{ matches : participates
  matches ||--|| conversations : opens
  conversations ||--o{ messages : contains
  profiles ||--o{ blocks : blocks_or_blocked
  profiles ||--o{ reports : files_or_received
  profiles ||--o{ subscriptions : subscribes
  profiles ||--o{ notifications : receives
  profiles ||--o{ verifications : submits
```

## 2. Core Tables (16 Required + Config & Audit Support)

1. **`profiles`** — `id` (`uuid` PK FK -> `auth.users.id`), `display_name`, `date_of_birth` (enforced `>= 18 years`), `bio`, `gender`, `pronouns`, `show_gender`, `occupation`, `education`, `height_cm`, `exercise`, `drinking`, `smoking`, `cannabis`, `politics`, `religion`, `family_plans`, `star_sign`, `languages` (`text[]`), `prompts` (`jsonb`), `opening_move` (`jsonb`), `location` (`geography(Point, 4326)`), `city_display`, `travel_location` (`geography(Point, 4326)`), `travel_city`, `travel_expires_at`, `verification_status`, `account_status` (`active`, `suspended`, `pending_deletion`, `deleted`), `onboarding_completed`, `spotlight_expires_at`, `last_active_at`, `created_at`, `updated_at`.
2. **`profile_photos`** — `id`, `user_id` (FK -> `profiles.id`), `storage_path`, `public_url`, `position` (0..8), `is_primary`, `moderation_status` (`pending`, `approved`, `rejected`), `created_at`.
3. **`preferences`** — `user_id` (PK FK -> `profiles.id`), `min_age` (18..99), `max_age` (18..99), `age_dealbreaker` (`boolean`), `max_distance_km` (1..500), `distance_dealbreaker` (`boolean`), `gender_preferences` (`text[]`), `relationship_intentions` (`text[]`), `verified_only` (`boolean`), `advanced_filters` (`jsonb`), `discovery_mode` (`date`, `bff`, `bizz`), `updated_at`.
4. **`interests`** — `id` (`uuid` PK), `name` (unique), `category`, `icon`.
5. **`user_interests`** — `user_id`, `interest_id`, `is_favorite` (`boolean`), `caption`, PK `(user_id, interest_id)`.
6. **`likes`** — `id`, `sender_id`, `receiver_id`, `like_type` (`like`, `superswipe`, `compliment`), `compliment_text`, `target_section`, `created_at`, unique `(sender_id, receiver_id)`.
7. **`passes`** — `id`, `sender_id`, `receiver_id`, `backtracked_at`, `created_at`, unique `(sender_id, receiver_id)`.
8. **`matches`** — `id`, `user1_id`, `user2_id` (enforced `user1_id < user2_id` canonical order), `status` (`active`, `awaiting_first_move`, `awaiting_reply`, `expired`, `unmatched`), `first_mover_id`, `extended_count`, `created_at`, `expires_at`, `matched_via` (`swipe`, `superswipe`, `compliment`, `instant_qr`, `rematch`).
9. **`conversations`** — `id`, `match_id` (unique FK -> `matches.id`), `status` (`open`, `expired`, `closed`, `blocked`), `first_message_at`, `first_reply_at`, `last_message_at`, `created_at`.
10. **`messages`** — `id`, `conversation_id`, `sender_id`, `content`, `message_type` (`text`, `image`, `gif`, `voice`, `question_game`, `poll`, `share_date`, `system`), `metadata` (`jsonb`), `delivered_at`, `read_at`, `edited_at`, `deleted_at`, `created_at`.
11. **`blocks`** — `id`, `blocker_id`, `blocked_id`, `reason`, `created_at`, unique `(blocker_id, blocked_id)`.
12. **`reports`** — `id`, `reporter_id`, `reported_id`, `conversation_id`, `reason` (`stolen_photo`, `rude_or_abusive`, `scammer`, `spam`, `inappropriate_content`, `underage`, `other`), `details`, `status` (`pending`, `under_review`, `resolved_action_taken`, `dismissed`), `reviewed_by`, `resolution_notes`, `created_at`, `reviewed_at`.
13. **`subscriptions`** — `id`, `user_id`, `plan` (`free`, `boost`, `premium`, `premium_plus`), `status` (`active`, `cancelled`, `expired`, `past_due`), `provider` (`stripe`, `apple`, `google`, `demo_verified`), `provider_transaction_id`, `amount_cents`, `currency`, `started_at`, `expires_at`, `created_at`.
14. **`notifications`** — `id`, `user_id`, `type` (`new_like`, `new_match`, `new_message`, `match_expiring`, `match_expired`, `verification_update`, `subscription_update`, `moderation_notice`), `title`, `body`, `payload` (`jsonb`), `read_at`, `created_at`.
15. **`verifications`** — `id`, `user_id`, `verification_type` (`email`, `phone`, `photo_selfie`, `id_document`), `pose_prompt`, `storage_path`, `status` (`pending`, `approved`, `rejected`), `rejection_reason`, `reviewed_by`, `reviewed_at`, `created_at`.
16. **`user_settings`** — `user_id` (PK FK -> `profiles.id`), `notification_preferences` (`jsonb`), `privacy_settings` (`jsonb` — `incognito`, `snooze_until`, `snooze_status`, `hide_name_initial`, `show_distance`, `show_online_status`), `discovery_visibility` (`boolean`), `updated_at`.

### Supporting Configuration & Governance Tables
- **`subscription_plans`** — Configurable plan catalog (`code`, `name`, `price_cents`, `billing_interval`, `features` `jsonb`, `is_active`) — prevents hardcoded prices.
- **`platform_config`** — Configurable conversation rules (`first_move_mode`, `first_move_hours`, `reply_window_hours`, `daily_free_like_limit`), ranking weights (`mutual_preferences: 30`, `shared_interests: 20`, `distance: 20`, `relationship_intentions: 15`, `profile_completeness: 10`, `recent_activity: 5`).
- **`moderation_appeals`** — User suspension appeals (`id`, `user_id`, `reason`, `status`, `admin_notes`, `created_at`, `reviewed_at`).
- **`audit_logs`** — Immutable administrative & security audit trail (`id`, `actor_id`, `action`, `target_table`, `target_id`, `metadata`, `created_at`).
- **`user_roles`** — Role-based access (`user`, `moderator`, `admin`) separate from `user_metadata`.

## 3. Supabase Postgres Best Practices Applied

- `(select auth.uid())` cached subquery in every RLS policy (`security-rls-performance.md`).
- Private helper `private.is_admin()` (`SECURITY DEFINER`, `set search_path = ''`, revoked from `PUBLIC`/`anon`/`authenticated`) for admin/moderator checks without infinite RLS recursion.
- `CREATE VIEW ... WITH (security_invoker = true)` if any views are exposed.
- Explicit `GRANT` statements for `authenticated` / `anon` (no blanket `GRANT ALL`).
- Indexes on every FK column, `likes(receiver_id, created_at)`, `matches(user1_id)`, `matches(user2_id)`, `messages(conversation_id, created_at)`, and GIST index on `profiles(location)`.
- Exact coordinates (`location`, `travel_location`) protected from direct peer exposure via `discover_candidates` RPC returning computed `distance_km` only.
