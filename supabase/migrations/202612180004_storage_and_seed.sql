-- Migration 4: Storage Buckets/Policies, Realtime Publication, and Reference Seed Data

-- Storage buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-photos', 'profile-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('chat-media', 'chat-media', false, 15728640, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/webm', 'audio/mp4']),
  ('verification-selfies', 'verification-selfies', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Profile photos policies (upsert requires INSERT + SELECT + UPDATE)
create policy profile_photos_bucket_select on storage.objects
  for select to public
  using (bucket_id = 'profile-photos');

create policy profile_photos_bucket_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy profile_photos_bucket_update on storage.objects
  for update to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy profile_photos_bucket_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Chat media policies (scoped to user folder + authenticated match participants)
create policy chat_media_bucket_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-media'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1 from public.conversations c
        join public.matches m on m.id = c.match_id
        where c.id::text = (storage.foldername(name))[2]
          and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
      )
    )
  );

create policy chat_media_bucket_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy chat_media_bucket_update on storage.objects
  for update to authenticated
  using (bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'chat-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Verification selfies (private: owner + admin)
create policy verification_bucket_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'verification-selfies'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

create policy verification_bucket_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'verification-selfies' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy verification_bucket_update on storage.objects
  for update to authenticated
  using (bucket_id = 'verification-selfies' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'verification-selfies' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Enable Realtime on messages, matches, notifications
do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'matches'
  ) then
    alter publication supabase_realtime add table public.matches;
  end if;
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

-- Seed Interests (diverse dating/lifestyle categories)
insert into public.interests (name, category, icon) values
  ('Coffee & Cafes', 'Food & Drink', 'coffee'),
  ('Cooking', 'Food & Drink', 'utensils'),
  ('Street Food', 'Food & Drink', 'flame'),
  ('Wine & Cocktails', 'Food & Drink', 'wine'),
  ('Hiking', 'Outdoors', 'mountain'),
  ('Running', 'Sports & Fitness', 'activity'),
  ('Yoga & Pilates', 'Sports & Fitness', 'heart'),
  ('Gym & Lifting', 'Sports & Fitness', 'dumbbell'),
  ('Cycling', 'Sports & Fitness', 'bike'),
  ('Photography', 'Creativity', 'camera'),
  ('Design & Art', 'Creativity', 'palette'),
  ('Live Music', 'Music', 'music'),
  ('Indie & Vinyl', 'Music', 'disc'),
  ('Festivals', 'Music', 'sparkles'),
  ('Film & Cinema', 'Entertainment', 'film'),
  ('Reading', 'Entertainment', 'book-open'),
  ('Board Games', 'Entertainment', 'dice'),
  ('Gaming', 'Entertainment', 'gamepad'),
  ('Solo Travel', 'Travel', 'plane'),
  ('Road Trips', 'Travel', 'compass'),
  ('Beaches', 'Travel', 'sun'),
  ('Dog Lover', 'Pets', 'paw-print'),
  ('Cat Lover', 'Pets', 'cat'),
  ('Startups & Tech', 'Career', 'cpu'),
  ('Volunteering', 'Values', 'hand-heart'),
  ('Sustainability', 'Values', 'leaf'),
  ('Astrology', 'Lifestyle', 'moon'),
  ('Meditation', 'Lifestyle', 'wind'),
  ('Thrifting', 'Creativity', 'shopping-bag'),
  ('Stand-up Comedy', 'Entertainment', 'mic')
on conflict (name) do nothing;

-- Seed Configurable Subscription Plans (prices never hardcoded in UI)
insert into public.subscription_plans (code, name, description, price_cents, currency, billing_interval, features, sort_order) values
  ('free', 'DUORA FREE', 'Core discovery, mutual matching, real-time messaging, and full safety tools.', 0, 'USD', 'free', '["Core discovery feed", "25 daily likes", "3 daily Backtracks", "Mutual matching & 24h Opening Moves", "Real-time chat, Question Game & Polls", "Full blocking, reporting, verification & safety tools"]'::jsonb, 1),
  ('boost', 'DUORA Boost', 'Unlimited Backtracks, match extensions, and 1 weekly Spotlight boost.', 1499, 'USD', 'monthly', '["Unlimited Likes", "Unlimited Backtracks", "Extend matches +24h anytime", "1 Spotlight per week", "5 SuperSwipes per week"]'::jsonb, 2),
  ('premium', 'DUORA PREMIUM', 'See everyone who liked you, unlock all Advanced Filters, Travel Mode & Incognito.', 2999, 'USD', 'monthly', '["See incoming Likes (Beeline)", "All Advanced Filters", "Unlimited Likes & Backtracks", "Travel Mode (any city)", "Incognito Mode", "Rematch expired connections", "1 Spotlight & 5 SuperSwipes weekly"]'::jsonb, 3),
  ('premium_plus', 'DUORA PREMIUM+', 'VIP discovery priority, profile photo insights, and 2x weekly Spotlights.', 4499, 'USD', 'monthly', '["Everything in DUORA PREMIUM", "Priority placement in Discovery", "Profile Photo Insights", "2 Spotlights per week", "2 Compliments per day"]'::jsonb, 4),
  ('spotlight', 'Spotlight 30m', 'Get seen by up to 14x more people nearby for 30 minutes.', 499, 'USD', 'consumable', '["30-minute Discovery priority placement"]'::jsonb, 5)
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description,
      price_cents = excluded.price_cents,
      features = excluded.features,
      sort_order = excluded.sort_order;

-- Seed Configurable Platform Policies (Conversation Rules & Recommendation Weights)
insert into public.platform_config (key, value, description) values
  (
    'conversation_rules',
    '{"first_move_mode": "opening_move_or_initiator", "first_move_hours": 24, "reply_window_hours": 24, "daily_free_like_limit": 25}'::jsonb,
    'Configurable conversation initiation mode (open, opening_move_or_initiator, woman_first), match expiration timers, and daily free likes.'
  ),
  (
    'ranking_weights',
    '{"mutual_preferences": 30, "shared_interests": 20, "distance": 20, "relationship_intentions": 15, "profile_completeness": 10, "recent_activity": 5}'::jsonb,
    'Configurable DUORA discovery ranking signal weights.'
  )
on conflict (key) do nothing;
