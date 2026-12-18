-- DUORA Real Supabase Community Seed (idempotent)
do $$
declare
  v_instance uuid := '00000000-0000-0000-0000-000000000000';
  v_pw_user text := extensions.crypt('DuoraDemo2026!', extensions.gen_salt('bf'));
  v_pw_admin text := extensions.crypt('DuoraAdmin2026!', extensions.gen_salt('bf'));
  v_match_id uuid := '22222222-2222-4222-8222-222222222201';
  v_conv_id uuid := '33333333-3333-4333-8333-333333333301';
begin
  -- Insert confirmed auth users
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, confirmation_token, recovery_token, email_change, email_change_token_new,
    is_super_admin, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
    (v_instance, '11111111-1111-4111-8111-111111111101', 'authenticated', 'authenticated', 'demo.alex@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Alex"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111102', 'authenticated', 'authenticated', 'maya@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Maya"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111103', 'authenticated', 'authenticated', 'rohan@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Rohan"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111104', 'authenticated', 'authenticated', 'aisha@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Aisha"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111105', 'authenticated', 'authenticated', 'kabir@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Kabir"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111106', 'authenticated', 'authenticated', 'neha@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Neha"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111107', 'authenticated', 'authenticated', 'vikram@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Vikram"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111108', 'authenticated', 'authenticated', 'tara@duora.app', v_pw_user, now(), '', '', '', '', false, '{"provider":"email","providers":["email"]}'::jsonb, '{"display_name":"Tara"}'::jsonb, now(), now()),
    (v_instance, '11111111-1111-4111-8111-111111111109', 'authenticated', 'authenticated', 'admin@duora.app', v_pw_admin, now(), '', '', '', '', false, '{"provider":"email","providers":["email"],"role":"admin"}'::jsonb, '{"display_name":"Dev"}'::jsonb, now(), now())
  on conflict (id) do nothing;

  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email), 'email', now(), now(), now()
  from auth.users u
  where u.id::text like '11111111-1111-4111-8111-11111111110%'
    and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email');

  -- Profiles
  insert into public.profiles (
    id, display_name, date_of_birth, bio, gender, pronouns, occupation, education,
    height_cm, exercise, drinking, smoking, family_plans, star_sign, prompts, opening_move,
    city_display, verification_status, active_mode, onboarding_completed
  ) values
    ('11111111-1111-4111-8111-111111111101', 'Alex', '1998-05-14', 'Product builder exploring espresso spots, long bike rides around Cubbon Park, and thoughtful conversations.', 'man', 'he/him', 'Product Engineer', 'Bachelor''s', 178, 'Active', 'Socially', 'Never', 'Undecided', 'Taurus', '[{"question":"On a free Saturday afternoon you will find me...","answer":"Browsing indie bookshops and trying new pour-over cafes."}]'::jsonb, '{"enabled":true,"question":"What is a neighborhood spot you always recommend to friends?","type":"text"}'::jsonb, 'Bengaluru, IN', 'photo_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111102', 'Maya', '1999-09-21', 'Architect who sketches city corners, hosts board-game nights, and hikes Nandi Hills at dawn.', 'woman', 'she/her', 'Urban Architect', 'Master''s', 166, 'Active', 'Socially', 'Never', 'Want someday', 'Virgo', '[{"question":"One city or trail I want to explore next...","answer":"Kyoto alleys by bicycle."}]'::jsonb, '{"enabled":true,"question":"Coffee walk, gallery visit, or street food for a first hello?","type":"text"}'::jsonb, 'Bengaluru, IN', 'photo_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111103', 'Rohan', '1996-11-03', 'Sound designer and marathon runner. Always building a playlist for rainy evenings.', 'man', 'he/him', 'Audio Director', 'Bachelor''s', 181, 'Active', 'Rarely', 'Never', 'Undecided', 'Scorpio', '[{"question":"A small routine that makes my week better...","answer":"Early morning 8k runs followed by filter coffee."}]'::jsonb, '{"enabled":true,"question":"What skill or hobby pulled you in faster than you expected?","type":"text"}'::jsonb, 'Bengaluru, IN', 'photo_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111104', 'Aisha', '2000-02-18', 'Botanical illustrator, ceramicist, and weekend baker looking for warm humor and curiosity.', 'woman', 'she/her', 'Illustrator', 'Bachelor''s', 163, 'Sometimes', 'Socially', 'Never', 'Want someday', 'Aquarius', '[{"question":"A dish I can cook from scratch...","answer":"Hand-rolled sourdough flatbread with roasted garlic."}]'::jsonb, '{"enabled":true,"question":"If we had an afternoon to explore your city, where would we start?","type":"text"}'::jsonb, 'Bengaluru, IN', 'id_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111105', 'Kabir', '1997-07-30', 'Climate-tech researcher into climbing walls, street photography, and documentary festivals.', 'man', 'he/him', 'Research Lead', 'Master''s', 175, 'Active', 'Rarely', 'Never', 'Undecided', 'Leo', '[{"question":"What I value most in a connection...","answer":"Easy laughter and showing up honestly."}]'::jsonb, '{"enabled":false,"question":"","type":"text"}'::jsonb, 'Bengaluru, IN', 'photo_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111106', 'Neha', '1998-12-09', 'Software founder who unwinds with pottery, jazz vinyls, and dog-friendly brunch spots.', 'woman', 'she/her', 'Engineering Lead', 'Master''s', 168, 'Sometimes', 'Socially', 'Never', 'Want someday', 'Sagittarius', '[{"question":"I get disproportionately excited talking about...","answer":"Great urban parks and handmade ceramics."}]'::jsonb, '{"enabled":true,"question":"What is a neighborhood spot you always recommend to friends?","type":"text"}'::jsonb, 'Bengaluru, IN', 'photo_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111107', 'Vikram', '1995-04-12', 'Wildlife photographer always up for weekend treks and cozy trivia nights.', 'man', 'he/him', 'Photographer', 'Bachelor''s', 180, 'Active', 'Socially', 'Never', 'Want someday', 'Aries', '[{"question":"Ask me about the story behind...","answer":"Getting caught in a monsoon while photographing hornbills."}]'::jsonb, '{"enabled":false,"question":"","type":"text"}'::jsonb, 'Bengaluru, IN', 'unverified', 'bff', true),
    ('11111111-1111-4111-8111-111111111108', 'Tara', '1999-08-25', 'UX researcher and amateur astronomer organizing stargazing trips outside the city.', 'nonbinary', 'they/them', 'UX Researcher', 'Master''s', 170, 'Sometimes', 'Rarely', 'Never', 'Undecided', 'Virgo', '[{"question":"My favorite way to unwind after work...","answer":"Cycling down tree-lined avenues with a camera."}]'::jsonb, '{"enabled":true,"question":"Coffee walk, gallery visit, or street food for a first hello?","type":"text"}'::jsonb, 'Bengaluru, IN', 'photo_verified', 'date', true),
    ('11111111-1111-4111-8111-111111111109', 'Dev', '1994-01-19', 'DUORA Trust & Safety Administrator.', 'man', 'he/him', 'Trust & Safety Lead', 'Master''s', 176, 'Active', 'Never', 'Never', 'Undecided', 'Capricorn', '[]'::jsonb, '{"enabled":false,"question":"","type":"text"}'::jsonb, 'Bengaluru, IN', 'id_verified', 'bizz', true)
  on conflict (id) do nothing;

  -- Ensure Admin role on Dev
  insert into public.user_roles (user_id, role)
  values ('11111111-1111-4111-8111-111111111109', 'admin')
  on conflict (user_id) do update set role = 'admin';

  -- Preferences
  update public.preferences
  set min_age = 21, max_age = 38, max_distance = 60,
      gender_preferences = array['woman', 'nonbinary', 'man'],
      relationship_intentions = array['Long-term relationship', 'Life partner', 'Exploring connections']
  where user_id::text like '11111111-1111-4111-8111-11111111110%';

  -- Locations around Bengaluru (slightly offset within 1-10 km)
  insert into public.user_locations (user_id, point) values
    ('11111111-1111-4111-8111-111111111101', extensions.st_setsrid(extensions.st_makepoint(77.5946, 12.9716), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111102', extensions.st_setsrid(extensions.st_makepoint(77.6101, 12.9784), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111103', extensions.st_setsrid(extensions.st_makepoint(77.6412, 12.9719), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111104', extensions.st_setsrid(extensions.st_makepoint(77.5806, 12.9352), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111105', extensions.st_setsrid(extensions.st_makepoint(77.6245, 12.9344), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111106', extensions.st_setsrid(extensions.st_makepoint(77.6001, 12.9901), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111107', extensions.st_setsrid(extensions.st_makepoint(77.5712, 13.0068), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111108', extensions.st_setsrid(extensions.st_makepoint(77.6305, 12.9612), 4326)::extensions.geography),
    ('11111111-1111-4111-8111-111111111109', extensions.st_setsrid(extensions.st_makepoint(77.5946, 12.9716), 4326)::extensions.geography)
  on conflict (user_id) do update set point = excluded.point;

  -- Photos (photorealistic studio & lifestyle portraits)
  insert into public.profile_photos (user_id, storage_path, public_url, position, is_primary, moderation_status)
  select v.uid, v.path, v.url, v.pos, (v.pos = 0), 'approved'
  from (values
    ('11111111-1111-4111-8111-111111111101'::uuid, 'seed/alex.jpg', '/avatars/alex.jpg', 0),
    ('11111111-1111-4111-8111-111111111102'::uuid, 'seed/maya.jpg', '/avatars/maya.jpg', 0),
    ('11111111-1111-4111-8111-111111111102'::uuid, 'seed/maya-2.jpg', '/avatars/maya-2.jpg', 1),
    ('11111111-1111-4111-8111-111111111103'::uuid, 'seed/rohan.jpg', '/avatars/rohan.jpg', 0),
    ('11111111-1111-4111-8111-111111111104'::uuid, 'seed/aisha.jpg', '/avatars/aisha.jpg', 0),
    ('11111111-1111-4111-8111-111111111104'::uuid, 'seed/aisha-2.jpg', '/avatars/aisha-2.jpg', 1),
    ('11111111-1111-4111-8111-111111111105'::uuid, 'seed/kabir.jpg', '/avatars/kabir.jpg', 0),
    ('11111111-1111-4111-8111-111111111106'::uuid, 'seed/neha.jpg', '/avatars/neha.jpg', 0),
    ('11111111-1111-4111-8111-111111111106'::uuid, 'seed/neha-2.jpg', '/avatars/neha-2.jpg', 1),
    ('11111111-1111-4111-8111-111111111107'::uuid, 'seed/vikram.jpg', '/avatars/vikram.jpg', 0),
    ('11111111-1111-4111-8111-111111111108'::uuid, 'seed/tara.jpg', '/avatars/tara.jpg', 0),
    ('11111111-1111-4111-8111-111111111108'::uuid, 'seed/tara-2.jpg', '/avatars/tara-2.jpg', 1),
    ('11111111-1111-4111-8111-111111111109'::uuid, 'seed/dev.jpg', '/avatars/dev.jpg', 0)
  ) as v(uid, path, url, pos)
  where not exists (
    select 1 from public.profile_photos p where p.user_id = v.uid and p.position = v.pos
  );

  -- Shared interests
  insert into public.user_interests (user_id, interest_id, is_favorite)
  select p.id, i.id, true
  from public.profiles p
  join public.interests i on i.name in ('Coffee', 'Hiking', 'Photography', 'Music', 'Travel')
  where p.id::text like '11111111-1111-4111-8111-11111111110%'
  on conflict (user_id, interest_id) do nothing;

  -- Incoming likes for Alex (Maya & Neha) so Beeline + instant mutual matches work immediately
  insert into public.likes (sender_id, receiver_id, like_type, compliment_text, target_section)
  values
    ('11111111-1111-4111-8111-111111111102', '11111111-1111-4111-8111-111111111101', 'compliment', 'Loved your Cubbon Park weekend routine!', 'prompt'),
    ('11111111-1111-4111-8111-111111111106', '11111111-1111-4111-8111-111111111101', 'like', null, null)
  on conflict (sender_id, receiver_id) do nothing;

  -- One active match + conversation between Alex and Aisha
  insert into public.likes (sender_id, receiver_id, like_type)
  values
    ('11111111-1111-4111-8111-111111111101', '11111111-1111-4111-8111-111111111104', 'like'),
    ('11111111-1111-4111-8111-111111111104', '11111111-1111-4111-8111-111111111101', 'like')
  on conflict (sender_id, receiver_id) do nothing;

  insert into public.matches (id, user1_id, user2_id, status, first_mover_id, matched_via, expires_at)
  values (
    v_match_id,
    '11111111-1111-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111104',
    'active',
    '11111111-1111-4111-8111-111111111101',
    'swipe',
    null
  ) on conflict (user1_id, user2_id) do nothing;

  insert into public.conversations (id, match_id, status, first_message_at, first_reply_at, last_message_at)
  values (v_conv_id, v_match_id, 'open', now() - interval '2 hours', now() - interval '1 hour', now() - interval '1 hour')
  on conflict (match_id) do nothing;

  insert into public.messages (conversation_id, sender_id, content, message_type, created_at)
  select v_conv_id, '11111111-1111-4111-8111-111111111104', 'Hey Alex! Would definitely start at Third Wave Coffee in Indiranagar, then walk through the bookshop nearby.', 'text', now() - interval '1 hour'
  where not exists (select 1 from public.messages where conversation_id = v_conv_id);
end $$;
