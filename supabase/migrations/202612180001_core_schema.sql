-- Migration 1: DUORA Core Schema, Extensions, Constraints, and Indexes
-- Applies PostGIS for geospatial discovery and defines all 16 core tables plus
-- supporting configuration, location privacy, moderation, and audit tables.

create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 1. Profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 60),
  date_of_birth date not null check (date_of_birth <= (current_date - interval '18 years')::date),
  bio text not null default '' check (char_length(bio) <= 500),
  gender text not null default 'nonbinary',
  pronouns text not null default '',
  show_gender boolean not null default true,
  occupation text not null default '',
  education text not null default '',
  height_cm integer check (height_cm is null or (height_cm between 100 and 250)),
  exercise text not null default '',
  drinking text not null default '',
  smoking text not null default '',
  cannabis text not null default '',
  politics text not null default '',
  religion text not null default '',
  family_plans text not null default '',
  star_sign text not null default '',
  languages text[] not null default '{}',
  prompts jsonb not null default '[]'::jsonb,
  opening_move jsonb not null default '{"enabled": false, "question": "", "type": "text"}'::jsonb,
  location text not null default '', -- Display city/neighborhood label only; exact coordinates live in user_locations
  city_display text not null default '',
  travel_city text not null default '',
  travel_expires_at timestamptz,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'pending', 'photo_verified', 'id_verified', 'rejected')),
  account_status text not null default 'active'
    check (account_status in ('active', 'snoozed', 'suspended', 'pending_deletion', 'deleted')),
  active_mode text not null default 'date'
    check (active_mode in ('date', 'bff', 'bizz')),
  onboarding_completed boolean not null default false,
  spotlight_expires_at timestamptz,
  last_active_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_discovery_idx
  on public.profiles (account_status, onboarding_completed, active_mode, last_active_at desc);
create index profiles_gender_dob_idx
  on public.profiles (gender, date_of_birth);

-- Exact coordinates stored separately so peer SELECTs on profiles never leak lat/lng
create table public.user_locations (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  point extensions.geography(Point, 4326),
  travel_point extensions.geography(Point, 4326),
  updated_at timestamptz not null default now()
);

create index user_locations_point_gist_idx on public.user_locations using gist (point);
create index user_locations_travel_point_gist_idx on public.user_locations using gist (travel_point);

-- 2. Profile Photos
create table public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  public_url text not null,
  position integer not null default 0 check (position between 0 and 8),
  is_primary boolean not null default false,
  moderation_status text not null default 'approved'
    check (moderation_status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index profile_photos_user_pos_idx on public.profile_photos (user_id, position);

-- 3. Preferences
create table public.preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  min_age integer not null default 18 check (min_age >= 18 and min_age <= 99),
  max_age integer not null default 45 check (max_age >= 18 and max_age <= 99),
  age_dealbreaker boolean not null default true,
  max_distance integer not null default 50 check (max_distance between 1 and 500),
  distance_dealbreaker boolean not null default true,
  gender_preferences text[] not null default array['woman', 'man', 'nonbinary'],
  relationship_intentions text[] not null default '{}',
  verified_only boolean not null default false,
  advanced_filters jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint preferences_age_order_check check (min_age <= max_age)
);

-- 4. Interests
create table public.interests (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  category text not null default 'General',
  icon text not null default 'sparkles'
);

-- 5. User Interests
create table public.user_interests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  interest_id uuid not null references public.interests(id) on delete cascade,
  is_favorite boolean not null default false,
  caption text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, interest_id)
);

create index user_interests_interest_idx on public.user_interests (interest_id);

-- 6. Likes (includes regular likes, SuperSwipes, and Compliments)
create table public.likes (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  like_type text not null default 'like' check (like_type in ('like', 'superswipe', 'compliment')),
  compliment_text text,
  target_section text,
  created_at timestamptz not null default now(),
  constraint likes_no_self_check check (sender_id <> receiver_id),
  constraint likes_unique_pair unique (sender_id, receiver_id)
);

create index likes_receiver_created_idx on public.likes (receiver_id, created_at desc);
create index likes_sender_created_idx on public.likes (sender_id, created_at desc);

-- 7. Passes
create table public.passes (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint passes_no_self_check check (sender_id <> receiver_id),
  constraint passes_unique_pair unique (sender_id, receiver_id)
);

create index passes_sender_created_idx on public.passes (sender_id, created_at desc);
create index passes_receiver_idx on public.passes (receiver_id);

-- 8. Matches
create table public.matches (
  id uuid primary key default gen_random_uuid(),
  user1_id uuid not null references public.profiles(id) on delete cascade,
  user2_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'awaiting_first_move'
    check (status in ('awaiting_first_move', 'awaiting_reply', 'active', 'expired', 'unmatched')),
  first_mover_id uuid references public.profiles(id) on delete set null,
  matched_via text not null default 'swipe'
    check (matched_via in ('swipe', 'superswipe', 'compliment', 'instant_qr', 'rematch')),
  extended_count integer not null default 0 check (extended_count >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint matches_canonical_order check (user1_id < user2_id),
  constraint matches_unique_pair unique (user1_id, user2_id)
);

create index matches_user1_status_idx on public.matches (user1_id, status, expires_at);
create index matches_user2_status_idx on public.matches (user2_id, status, expires_at);

-- 9. Conversations
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.matches(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'expired', 'closed', 'blocked')),
  first_message_at timestamptz,
  first_reply_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);

create index conversations_last_message_idx on public.conversations (last_message_at desc nulls last);

-- 10. Messages
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content) <= 4000),
  message_type text not null default 'text'
    check (message_type in ('text', 'image', 'gif', 'voice', 'question_game', 'poll', 'share_date', 'system')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  delivered_at timestamptz not null default now(),
  read_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz
);

create index messages_conversation_created_idx on public.messages (conversation_id, created_at asc);
create index messages_sender_idx on public.messages (sender_id);

-- 11. Blocks
create table public.blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null default '',
  created_at timestamptz not null default now(),
  constraint blocks_no_self_check check (blocker_id <> blocked_id),
  constraint blocks_unique_pair unique (blocker_id, blocked_id)
);

create index blocks_blocker_idx on public.blocks (blocker_id);
create index blocks_blocked_idx on public.blocks (blocked_id);

-- 12. Reports
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_id uuid not null references public.profiles(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  reason text not null check (reason in ('stolen_photo', 'rude_or_abusive', 'scammer', 'spam', 'inappropriate_content', 'underage', 'other')),
  details text not null default '',
  status text not null default 'pending' check (status in ('pending', 'under_review', 'resolved_action_taken', 'dismissed')),
  reviewed_by uuid references public.profiles(id) on delete set null,
  resolution_notes text not null default '',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint reports_no_self_check check (reporter_id <> reported_id)
);

create index reports_status_created_idx on public.reports (status, created_at desc);
create index reports_reported_idx on public.reports (reported_id);
create index reports_reporter_idx on public.reports (reporter_id);

-- 13. Subscriptions & Configurable Plans
create table public.subscription_plans (
  code text primary key,
  name text not null,
  description text not null default '',
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'USD',
  billing_interval text not null check (billing_interval in ('free', 'weekly', 'monthly', 'quarterly', 'consumable')),
  features jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan text not null references public.subscription_plans(code),
  status text not null default 'active' check (status in ('active', 'cancelled', 'expired', 'past_due')),
  provider text not null default 'web_checkout',
  provider_transaction_id text,
  amount_cents integer not null default 0,
  currency text not null default 'USD',
  started_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index subscriptions_user_status_idx on public.subscriptions (user_id, status, expires_at desc);

-- 14. Notifications
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('new_like', 'new_match', 'new_message', 'match_expiring', 'match_expired', 'verification_update', 'subscription_update', 'moderation_notice')),
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- 15. Verifications
create table public.verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  verification_type text not null check (verification_type in ('email', 'phone', 'photo_selfie', 'id_document')),
  pose_prompt text not null default '',
  storage_path text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index verifications_user_idx on public.verifications (user_id, created_at desc);
create index verifications_status_idx on public.verifications (status, created_at desc);

-- 16. User Settings
create table public.user_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  notification_preferences jsonb not null default '{"new_likes": true, "new_matches": true, "new_messages": true, "match_expiring": true, "push_enabled": false, "email_enabled": true}'::jsonb,
  privacy_settings jsonb not null default '{"incognito": false, "snooze_until": null, "snooze_status": "", "hide_name_initial": false, "show_distance": true, "show_online_status": true}'::jsonb,
  discovery_visibility boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Supporting Governance, Policy, Safety & Daily Quota Tables
create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'user' check (role in ('user', 'moderator', 'admin')),
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.platform_config (
  key text primary key,
  value jsonb not null,
  description text not null default '',
  updated_at timestamptz not null default now()
);

create table public.moderation_appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 5 and 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_notes text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index moderation_appeals_user_idx on public.moderation_appeals (user_id, created_at desc);
create index moderation_appeals_status_idx on public.moderation_appeals (status, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_table text not null default '',
  target_id text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create table public.share_dates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  match_id uuid not null references public.matches(id) on delete cascade,
  trusted_contact_name text not null,
  trusted_contact_info text not null,
  venue_name text not null,
  scheduled_at timestamptz not null,
  notes text not null default '',
  share_token text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  created_at timestamptz not null default now()
);

create index share_dates_user_idx on public.share_dates (user_id, scheduled_at desc);

create table public.daily_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  usage_date date not null default current_date,
  likes_used integer not null default 0,
  superswipes_used integer not null default 0,
  compliments_used integer not null default 0,
  backtracks_used integer not null default 0,
  primary key (user_id, usage_date)
);
