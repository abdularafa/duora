-- Migration 8: Complete Bumble Product Parity (Advanced Filters, BFF Plans, Chat Reactions/Polls/Question Reveal, Insights, Spotlight, Likes Sent, Student Verification)

alter table public.profiles
  add column if not exists work_history jsonb not null default '[]'::jsonb,
  add column if not exists hometown text not null default '',
  add column if not exists ethnicity text not null default '',
  add column if not exists opening_moves jsonb not null default '[]'::jsonb,
  add column if not exists best_photo_enabled boolean not null default false,
  add column if not exists spotify_artists jsonb not null default '[]'::jsonb,
  add column if not exists student_verified boolean not null default false,
  add column if not exists student_school text not null default '';

-- BFF Plans & Hangouts
create table if not exists public.bff_plans (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 3 and 120),
  description text not null default '' check (char_length(description) <= 500),
  category text not null default 'Coffee & Hangout',
  city_display text not null default 'Bengaluru, IN',
  scheduled_for timestamptz not null default (now() + interval '2 days'),
  max_attendees integer not null default 6 check (max_attendees between 2 and 30),
  status text not null default 'open' check (status in ('open', 'cancelled', 'completed')),
  created_at timestamptz not null default now()
);

create index if not exists bff_plans_creator_idx on public.bff_plans (creator_id);
create index if not exists bff_plans_status_sched_idx on public.bff_plans (status, scheduled_for asc);

create table if not exists public.bff_plan_rsvps (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.bff_plans(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'going' check (status in ('going', 'interested', 'left')),
  created_at timestamptz not null default now(),
  constraint bff_plan_rsvps_unique unique (plan_id, user_id)
);

create index if not exists bff_plan_rsvps_user_idx on public.bff_plan_rsvps (user_id);

-- Contact Block List (Privacy contact blocking)
create table if not exists public.blocked_contacts (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  contact_label text not null check (char_length(trim(contact_label)) between 2 and 120),
  contact_hash text not null,
  created_at timestamptz not null default now(),
  constraint blocked_contacts_unique unique (blocker_id, contact_hash)
);

-- Enable RLS & grant explicit authenticated privileges
alter table public.bff_plans enable row level security;
alter table public.bff_plan_rsvps enable row level security;
alter table public.blocked_contacts enable row level security;

grant select, insert, update, delete on public.bff_plans to authenticated;
grant select, insert, update, delete on public.bff_plan_rsvps to authenticated;
grant select, insert, delete on public.blocked_contacts to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'bff_plans' and policyname = 'bff_plans_select_open') then
    create policy bff_plans_select_open on public.bff_plans for select to authenticated using (status = 'open' or creator_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'bff_plans' and policyname = 'bff_plans_insert_own') then
    create policy bff_plans_insert_own on public.bff_plans for insert to authenticated with check (creator_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'bff_plans' and policyname = 'bff_plans_update_own') then
    create policy bff_plans_update_own on public.bff_plans for update to authenticated using (creator_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'bff_plan_rsvps' and policyname = 'bff_rsvps_select') then
    create policy bff_rsvps_select on public.bff_plan_rsvps for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'bff_plan_rsvps' and policyname = 'bff_rsvps_manage_own') then
    create policy bff_rsvps_manage_own on public.bff_plan_rsvps for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'blocked_contacts' and policyname = 'blocked_contacts_own') then
    create policy blocked_contacts_own on public.blocked_contacts for all to authenticated using (blocker_id = (select auth.uid())) with check (blocker_id = (select auth.uid()));
  end if;
end $$;

-- Upgrade get_discovery_feed to evaluate advanced_filters JSONB + return full lifestyle & artists
create or replace function public.get_discovery_feed(
  p_limit integer default 20,
  p_offset integer default 0,
  p_mode text default null
)
returns table (
  id uuid,
  display_name text,
  age integer,
  bio text,
  gender text,
  pronouns text,
  show_gender boolean,
  occupation text,
  education text,
  height_cm integer,
  exercise text,
  drinking text,
  smoking text,
  cannabis text,
  politics text,
  religion text,
  family_plans text,
  star_sign text,
  languages text[],
  prompts jsonb,
  opening_move jsonb,
  city_display text,
  is_traveling boolean,
  verification_status text,
  active_mode text,
  is_spotlight boolean,
  distance_km integer,
  photos jsonb,
  interests jsonb,
  shared_interests_count integer,
  compatibility_score numeric,
  liked_me boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_me public.profiles%rowtype;
  v_pref public.preferences%rowtype;
  v_my_point extensions.geography;
  v_mode text;
  v_weights jsonb;
  v_w_mutual numeric;
  v_w_interests numeric;
  v_w_distance numeric;
  v_w_intent numeric;
  v_w_complete numeric;
  v_w_activity numeric;
  v_my_interests_count integer;
  v_adv jsonb;
  v_adv_min_h integer;
  v_adv_max_h integer;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  select * into v_me from public.profiles where profiles.id = v_uid;
  if not found then return; end if;

  select * into v_pref from public.preferences where user_id = v_uid;
  v_mode := coalesce(p_mode, v_me.active_mode, 'date');
  v_adv := coalesce(v_pref.advanced_filters, '{}'::jsonb);
  v_adv_min_h := nullif(v_adv ->> 'min_height_cm', '')::integer;
  v_adv_max_h := nullif(v_adv ->> 'max_height_cm', '')::integer;

  select
    case
      when v_me.travel_expires_at is not null and v_me.travel_expires_at > now() and ul.travel_point is not null
        then ul.travel_point
      else ul.point
    end
  into v_my_point
  from public.user_locations ul
  where ul.user_id = v_uid;

  select value into v_weights from public.platform_config where key = 'ranking_weights';
  v_w_mutual := coalesce((v_weights ->> 'mutual_preferences')::numeric, 30);
  v_w_interests := coalesce((v_weights ->> 'shared_interests')::numeric, 20);
  v_w_distance := coalesce((v_weights ->> 'distance')::numeric, 20);
  v_w_intent := coalesce((v_weights ->> 'relationship_intentions')::numeric, 15);
  v_w_complete := coalesce((v_weights ->> 'profile_completeness')::numeric, 10);
  v_w_activity := coalesce((v_weights ->> 'recent_activity')::numeric, 5);

  select count(*) into v_my_interests_count from public.user_interests where user_id = v_uid;

  return query
  with candidate_base as (
    select
      p.*,
      date_part('year', age(current_date, p.date_of_birth))::integer as calc_age,
      cp.min_age as c_min_age,
      cp.max_age as c_max_age,
      cp.gender_preferences as c_gender_prefs,
      cp.relationship_intentions as c_intentions,
      us.privacy_settings as c_privacy,
      case
        when p.travel_expires_at is not null and p.travel_expires_at > now() and ul.travel_point is not null
          then ul.travel_point
        else ul.point
      end as c_point,
      (p.travel_expires_at is not null and p.travel_expires_at > now() and ul.travel_point is not null) as c_is_traveling,
      exists (
        select 1 from public.likes lk where lk.sender_id = p.id and lk.receiver_id = v_uid
      ) as c_liked_me
    from public.profiles p
    join public.preferences cp on cp.user_id = p.id
    join public.user_settings us on us.user_id = p.id
    left join public.user_locations ul on ul.user_id = p.id
    where p.id <> v_uid
      and p.account_status = 'active'
      and p.onboarding_completed = true
      and p.date_of_birth <= (current_date - interval '18 years')::date
      and us.discovery_visibility = true
      and (
        (us.privacy_settings ->> 'snooze_until') is null
        or (us.privacy_settings ->> 'snooze_until')::timestamptz <= now()
      )
      and p.active_mode = v_mode
      and (
        coalesce((us.privacy_settings ->> 'incognito')::boolean, false) = false
        or exists (select 1 from public.likes lk where lk.sender_id = p.id and lk.receiver_id = v_uid)
      )
      and (
        coalesce(array_length(v_pref.gender_preferences, 1), 0) = 0
        or p.gender = any(v_pref.gender_preferences)
      )
      and (
        coalesce(array_length(cp.gender_preferences, 1), 0) = 0
        or v_me.gender = any(cp.gender_preferences)
      )
      and date_part('year', age(current_date, p.date_of_birth))::integer >=
          (case when coalesce(v_pref.age_dealbreaker, true) then coalesce(v_pref.min_age, 18) else greatest(18, coalesce(v_pref.min_age, 18) - 2) end)
      and date_part('year', age(current_date, p.date_of_birth))::integer <=
          (case when coalesce(v_pref.age_dealbreaker, true) then coalesce(v_pref.max_age, 99) else least(99, coalesce(v_pref.max_age, 99) + 2) end)
      and (
        coalesce(v_pref.verified_only, false) = false
        or p.verification_status in ('photo_verified', 'id_verified')
      )
      -- Advanced Filters (evaluated when set in preferences.advanced_filters)
      and (v_adv_min_h is null or (p.height_cm is not null and p.height_cm >= v_adv_min_h))
      and (v_adv_max_h is null or (p.height_cm is not null and p.height_cm <= v_adv_max_h))
      and (coalesce(v_adv ->> 'exercise', '') = '' or p.exercise = (v_adv ->> 'exercise'))
      and (coalesce(v_adv ->> 'drinking', '') = '' or p.drinking = (v_adv ->> 'drinking'))
      and (coalesce(v_adv ->> 'smoking', '') = '' or p.smoking = (v_adv ->> 'smoking'))
      and (coalesce(v_adv ->> 'cannabis', '') = '' or p.cannabis = (v_adv ->> 'cannabis'))
      and (coalesce(v_adv ->> 'education', '') = '' or p.education = (v_adv ->> 'education'))
      and (coalesce(v_adv ->> 'family_plans', '') = '' or p.family_plans = (v_adv ->> 'family_plans'))
      and (coalesce(v_adv ->> 'politics', '') = '' or p.politics = (v_adv ->> 'politics'))
      and (coalesce(v_adv ->> 'religion', '') = '' or p.religion = (v_adv ->> 'religion'))
      and (coalesce(v_adv ->> 'star_sign', '') = '' or p.star_sign = (v_adv ->> 'star_sign'))
      and (coalesce(v_adv ->> 'language', '') = '' or (v_adv ->> 'language') = any(p.languages))
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = v_uid and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = v_uid)
      )
      and not exists (
        select 1 from public.likes l where l.sender_id = v_uid and l.receiver_id = p.id
      )
      and not exists (
        select 1 from public.passes ps where ps.sender_id = v_uid and ps.receiver_id = p.id and ps.backtracked_at is null
      )
      and not exists (
        select 1 from public.matches m
        where (m.user1_id = least(v_uid, p.id) and m.user2_id = greatest(v_uid, p.id))
      )
  ),
  with_distances as (
    select
      cb.*,
      case
        when v_my_point is not null and cb.c_point is not null
          then greatest(1, round(extensions.ST_Distance(v_my_point, cb.c_point) / 1000.0)::integer)
        else null
      end as calc_distance_km
    from candidate_base cb
  ),
  filtered_distance as (
    select *
    from with_distances wd
    where wd.calc_distance_km is null
       or wd.calc_distance_km <= (
            case
              when coalesce(v_pref.distance_dealbreaker, true) then coalesce(v_pref.max_distance, 50)
              else least(500, coalesce(v_pref.max_distance, 50) + 25)
            end
          )
  ),
  scored as (
    select
      fd.*,
      (
        select count(*)::integer
        from public.user_interests ui1
        join public.user_interests ui2 on ui1.interest_id = ui2.interest_id
        where ui1.user_id = v_uid and ui2.user_id = fd.id
      ) as shared_cnt,
      (
        select count(*)::integer
        from public.profile_photos ph
        where ph.user_id = fd.id and ph.moderation_status = 'approved'
      ) as photo_cnt
    from filtered_distance fd
  )
  select
    s.id,
    case
      when coalesce((s.c_privacy ->> 'hide_name_initial')::boolean, false)
        then left(s.display_name, 1) || '.'
      else s.display_name
    end as display_name,
    s.calc_age as age,
    s.bio,
    s.gender,
    s.pronouns,
    s.show_gender,
    s.occupation,
    s.education,
    s.height_cm,
    s.exercise,
    s.drinking,
    s.smoking,
    s.cannabis,
    s.politics,
    s.religion,
    s.family_plans,
    s.star_sign,
    s.languages,
    s.prompts,
    s.opening_move,
    case
      when s.c_is_traveling and s.travel_city <> '' then s.travel_city
      when coalesce((s.c_privacy ->> 'show_distance')::boolean, true) then s.city_display
      else 'Nearby'
    end as city_display,
    s.c_is_traveling as is_traveling,
    s.verification_status,
    s.active_mode,
    (s.spotlight_expires_at is not null and s.spotlight_expires_at > now()) as is_spotlight,
    case
      when coalesce((s.c_privacy ->> 'show_distance')::boolean, true) then s.calc_distance_km
      else null
    end as distance_km,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', ph.id,
            'public_url', ph.public_url,
            'position', ph.position,
            'is_primary', ph.is_primary
          ) order by ph.position asc
        )
        from public.profile_photos ph
        where ph.user_id = s.id and ph.moderation_status = 'approved'
      ),
      '[]'::jsonb
    ) as photos,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', i.id,
            'name', i.name,
            'category', i.category,
            'icon', i.icon,
            'is_favorite', ui.is_favorite,
            'is_shared', exists (select 1 from public.user_interests uim where uim.user_id = v_uid and uim.interest_id = i.id)
          ) order by ui.is_favorite desc, i.name asc
        )
        from public.user_interests ui
        join public.interests i on i.id = ui.interest_id
        where ui.user_id = s.id
      ),
      '[]'::jsonb
    ) as interests,
    s.shared_cnt as shared_interests_count,
    round(
      (
        v_w_mutual
        + (least(1.0, s.shared_cnt::numeric / greatest(1, least(5, greatest(v_my_interests_count, 1)))) * v_w_interests)
        + ((1.0 - least(1.0, coalesce(s.calc_distance_km, 10)::numeric / greatest(1, coalesce(v_pref.max_distance, 50)))) * v_w_distance)
        + (case
            when coalesce(array_length(v_pref.relationship_intentions, 1), 0) = 0 then v_w_intent * 0.6
            when s.c_intentions && v_pref.relationship_intentions then v_w_intent
            else 0
          end)
        + (least(1.0, ((case when s.bio <> '' then 0.4 else 0 end) + (least(3, s.photo_cnt) * 0.2))) * v_w_complete)
        + (case
            when s.last_active_at >= now() - interval '24 hours' then v_w_activity
            when s.last_active_at >= now() - interval '7 days' then v_w_activity * 0.6
            else v_w_activity * 0.2
          end)
      )::numeric,
      2
    ) as compatibility_score,
    s.c_liked_me as liked_me
  from scored s
  where v_me.date_of_birth is null
     or (
       date_part('year', age(current_date, v_me.date_of_birth))::integer >= coalesce(s.c_min_age, 18) - 2
       and date_part('year', age(current_date, v_me.date_of_birth))::integer <= coalesce(s.c_max_age, 99) + 2
     )
  order by
    (s.spotlight_expires_at is not null and s.spotlight_expires_at > now()) desc,
    compatibility_score desc,
    s.last_active_at desc
  limit greatest(1, least(p_limit, 50))
  offset greatest(0, p_offset);
end;
$$;

-- Likes Sent history RPC
create or replace function public.get_likes_sent(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_items jsonb;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  select coalesce(jsonb_agg(item), '[]'::jsonb) into v_items
  from (
    select jsonb_build_object(
      'like_id', l.id,
      'receiver_id', p.id,
      'display_name', p.display_name,
      'age', date_part('year', age(current_date, p.date_of_birth))::integer,
      'city_display', p.city_display,
      'verification_status', p.verification_status,
      'like_type', l.like_type,
      'compliment_text', l.compliment_text,
      'created_at', l.created_at,
      'photo_url', (
        select ph.public_url from public.profile_photos ph
        where ph.user_id = p.id and ph.moderation_status = 'approved'
        order by ph.position asc limit 1
      )
    ) as item
    from public.likes l
    join public.profiles p on p.id = l.receiver_id
    where l.sender_id = v_uid
      and not exists (
        select 1 from public.matches m
        where m.user1_id = least(v_uid, p.id) and m.user2_id = greatest(v_uid, p.id)
      )
    order by l.created_at desc
    limit greatest(1, least(p_limit, 50))
  ) sub;

  return v_items;
end;
$$;

-- Profile Insights RPC
create or replace function public.get_profile_insights()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_likes_received integer;
  v_likes_sent integer;
  v_matches_cnt integer;
  v_active_chats integer;
  v_photos_cnt integer;
  v_interests_cnt integer;
  v_compliments_cnt integer;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  select count(*)::integer into v_likes_received from public.likes where receiver_id = v_uid;
  select count(*)::integer into v_compliments_cnt from public.likes where receiver_id = v_uid and like_type = 'compliment';
  select count(*)::integer into v_likes_sent from public.likes where sender_id = v_uid;
  select count(*)::integer into v_matches_cnt from public.matches where user1_id = v_uid or user2_id = v_uid;
  select count(*)::integer into v_active_chats
  from public.matches m
  where (m.user1_id = v_uid or m.user2_id = v_uid) and m.status = 'active';
  select count(*)::integer into v_photos_cnt from public.profile_photos where user_id = v_uid;
  select count(*)::integer into v_interests_cnt from public.user_interests where user_id = v_uid;

  return jsonb_build_object(
    'likes_received', v_likes_received,
    'compliments_received', v_compliments_cnt,
    'likes_sent', v_likes_sent,
    'total_matches', v_matches_cnt,
    'active_conversations', v_active_chats,
    'photo_count', v_photos_cnt,
    'interest_count', v_interests_cnt
  );
end;
$$;

-- Spotlight Activation RPC
create or replace function public.activate_spotlight(p_minutes integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_until timestamptz := now() + make_interval(mins => greatest(15, least(p_minutes, 180)));
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  if not private.has_premium(v_uid) then
    raise exception 'Spotlight requires DUORA Premium or a Spotlight pack';
  end if;

  update public.profiles
  set spotlight_expires_at = v_until
  where id = v_uid;

  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'activate_spotlight', 'profiles', v_uid::text, jsonb_build_object('until', v_until));

  return jsonb_build_object('ok', true, 'spotlight_expires_at', v_until);
end;
$$;

-- Student verification submission
create or replace function public.submit_student_verification(p_edu_email text, p_school_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  if coalesce(trim(p_edu_email), '') !~* '\.(edu|ac\.[a-z]{2})$' then
    raise exception 'Please enter a valid academic (.edu or .ac.*) email address';
  end if;

  update public.profiles
  set student_verified = true,
      student_school = trim(p_school_name)
  where id = v_uid;

  insert into public.verifications (user_id, verification_type, pose_prompt, storage_path, status, reviewed_at)
  values (v_uid, 'email', trim(p_school_name), trim(p_edu_email), 'approved', now());

  return jsonb_build_object('ok', true, 'student_school', trim(p_school_name));
end;
$$;

-- Rich Chat Interactions: Edit, Unsend, Emoji React, Poll Vote, Dual-Blind Question Game Answer
create or replace function public.edit_chat_message(p_message_id uuid, p_content text)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.messages;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  update public.messages
  set content = trim(p_content), edited_at = now()
  where id = p_message_id and sender_id = v_uid and deleted_at is null
  returning * into v_msg;
  if not found then raise exception 'Message not editable'; end if;
  return v_msg;
end;
$$;

create or replace function public.unsend_chat_message(p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  update public.messages
  set deleted_at = now(), content = '[Message removed]'
  where id = p_message_id and sender_id = v_uid;
  if not found then raise exception 'Message not found or forbidden'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.react_to_message(p_message_id uuid, p_emoji text)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.messages;
  v_reactions jsonb;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select m.* into v_msg from public.messages m
  join public.conversations c on c.id = m.conversation_id
  join public.matches mt on mt.id = c.match_id
  where m.id = p_message_id and (mt.user1_id = v_uid or mt.user2_id = v_uid);
  if not found then raise exception 'Forbidden'; end if;

  v_reactions := coalesce(v_msg.metadata -> 'reactions', '{}'::jsonb) || jsonb_build_object(v_uid::text, p_emoji);

  update public.messages
  set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('reactions', v_reactions)
  where id = p_message_id
  returning * into v_msg;
  return v_msg;
end;
$$;

create or replace function public.vote_chat_poll(p_message_id uuid, p_option_index integer)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.messages;
  v_votes jsonb;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select m.* into v_msg from public.messages m
  join public.conversations c on c.id = m.conversation_id
  join public.matches mt on mt.id = c.match_id
  where m.id = p_message_id and m.message_type = 'poll' and (mt.user1_id = v_uid or mt.user2_id = v_uid);
  if not found then raise exception 'Poll not found'; end if;

  v_votes := coalesce(v_msg.metadata -> 'votes', '{}'::jsonb) || jsonb_build_object(v_uid::text, p_option_index);

  update public.messages
  set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('votes', v_votes)
  where id = p_message_id
  returning * into v_msg;
  return v_msg;
end;
$$;

create or replace function public.answer_question_game(p_message_id uuid, p_answer text)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_msg public.messages;
  v_answers jsonb;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select m.* into v_msg from public.messages m
  join public.conversations c on c.id = m.conversation_id
  join public.matches mt on mt.id = c.match_id
  where m.id = p_message_id and m.message_type = 'question_game' and (mt.user1_id = v_uid or mt.user2_id = v_uid);
  if not found then raise exception 'Question Game not found'; end if;

  v_answers := coalesce(v_msg.metadata -> 'answers', '{}'::jsonb) || jsonb_build_object(v_uid::text, trim(p_answer));

  update public.messages
  set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('answers', v_answers)
  where id = p_message_id
  returning * into v_msg;
  return v_msg;
end;
$$;

-- Restrict RPC execute to authenticated (never anon)
revoke all on function public.get_likes_sent(integer) from public, anon;
grant execute on function public.get_likes_sent(integer) to authenticated;

revoke all on function public.get_profile_insights() from public, anon;
grant execute on function public.get_profile_insights() to authenticated;

revoke all on function public.activate_spotlight(integer) from public, anon;
grant execute on function public.activate_spotlight(integer) to authenticated;

revoke all on function public.submit_student_verification(text, text) from public, anon;
grant execute on function public.submit_student_verification(text, text) to authenticated;

revoke all on function public.edit_chat_message(uuid, text) from public, anon;
grant execute on function public.edit_chat_message(uuid, text) to authenticated;

revoke all on function public.unsend_chat_message(uuid) from public, anon;
grant execute on function public.unsend_chat_message(uuid) to authenticated;

revoke all on function public.react_to_message(uuid, text) from public, anon;
grant execute on function public.react_to_message(uuid, text) to authenticated;

revoke all on function public.vote_chat_poll(uuid, integer) from public, anon;
grant execute on function public.vote_chat_poll(uuid, integer) to authenticated;

revoke all on function public.answer_question_game(uuid, text) from public, anon;
grant execute on function public.answer_question_game(uuid, text) to authenticated;
