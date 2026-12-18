-- Migration 3: Triggers, Discovery Engine, Atomic Matching, Messaging State Machine, and Admin RPCs

-- Updated_at helper
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();

create trigger preferences_touch_updated_at
  before update on public.preferences
  for each row execute function private.touch_updated_at();

create trigger user_settings_touch_updated_at
  before update on public.user_settings
  for each row execute function private.touch_updated_at();

-- Auto-create preferences, user_settings, user_roles, and free subscription row when profile is created
create or replace function private.on_profile_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.user_settings (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.user_roles (user_id, role) values (new.id, 'user') on conflict (user_id) do nothing;
  insert into public.subscriptions (user_id, plan, status, provider, amount_cents)
  values (new.id, 'free', 'active', 'system', 0);
  return new;
end;
$$;

create trigger profiles_after_insert
  after insert on public.profiles
  for each row execute function private.on_profile_created();

-- Safe location update RPC (coordinates stay in user_locations, never exposed on profiles)
create or replace function public.update_my_location(
  p_lat double precision,
  p_lng double precision,
  p_city_display text,
  p_is_travel boolean default false,
  p_travel_hours integer default 168
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_point extensions.geography;
  v_has_premium boolean;
begin
  if v_uid is null then
    raise exception 'Unauthorized';
  end if;
  if p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'Invalid coordinates';
  end if;

  v_point := extensions.ST_SetSRID(extensions.ST_MakePoint(p_lng, p_lat), 4326)::extensions.geography;

  if p_is_travel then
    v_has_premium := private.has_premium(v_uid);
    if not v_has_premium then
      raise exception 'Travel Mode requires DUORA Premium';
    end if;
    insert into public.user_locations (user_id, travel_point, updated_at)
    values (v_uid, v_point, now())
    on conflict (user_id) do update
      set travel_point = excluded.travel_point, updated_at = now();

    update public.profiles
    set travel_city = coalesce(nullif(trim(p_city_display), ''), travel_city),
        travel_expires_at = now() + make_interval(hours => greatest(1, least(p_travel_hours, 720)))
    where id = v_uid;
  else
    insert into public.user_locations (user_id, point, updated_at)
    values (v_uid, v_point, now())
    on conflict (user_id) do update
      set point = excluded.point, updated_at = now();

    update public.profiles
    set city_display = coalesce(nullif(trim(p_city_display), ''), city_display),
        location = coalesce(nullif(trim(p_city_display), ''), location)
    where id = v_uid;
  end if;

  return jsonb_build_object('ok', true, 'city', p_city_display, 'is_travel', p_is_travel);
end;
$$;

-- Clear Travel Mode
create or replace function public.clear_travel_mode()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  update public.user_locations set travel_point = null where user_id = v_uid;
  update public.profiles set travel_city = '', travel_expires_at = null where id = v_uid;
end;
$$;

-- Discovery Feed RPC: Hard Filters + Configurable Weighted Ranking (without raw coordinate exposure)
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
begin
  if v_uid is null then
    raise exception 'Unauthorized';
  end if;

  select * into v_me from public.profiles where profiles.id = v_uid;
  if not found then
    return;
  end if;

  select * into v_pref from public.preferences where user_id = v_uid;
  v_mode := coalesce(p_mode, v_me.active_mode, 'date');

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
      -- Hard filter 1: active, onboarded, visible, 18+
      and p.account_status = 'active'
      and p.onboarding_completed = true
      and p.date_of_birth <= (current_date - interval '18 years')::date
      and us.discovery_visibility = true
      and (
        (us.privacy_settings ->> 'snooze_until') is null
        or (us.privacy_settings ->> 'snooze_until')::timestamptz <= now()
      )
      -- Mode match
      and p.active_mode = v_mode
      -- Incognito check: only visible if they already liked current user
      and (
        coalesce((us.privacy_settings ->> 'incognito')::boolean, false) = false
        or exists (select 1 from public.likes lk where lk.sender_id = p.id and lk.receiver_id = v_uid)
      )
      -- Hard filter 2: gender compatibility (mutual)
      and (
        coalesce(array_length(v_pref.gender_preferences, 1), 0) = 0
        or p.gender = any(v_pref.gender_preferences)
      )
      and (
        coalesce(array_length(cp.gender_preferences, 1), 0) = 0
        or v_me.gender = any(cp.gender_preferences)
      )
      -- Hard filter 3: age preference (respecting dealbreaker toggle: +/- 2 yrs if relaxed)
      and date_part('year', age(current_date, p.date_of_birth))::integer >=
          (case when coalesce(v_pref.age_dealbreaker, true) then coalesce(v_pref.min_age, 18) else greatest(18, coalesce(v_pref.min_age, 18) - 2) end)
      and date_part('year', age(current_date, p.date_of_birth))::integer <=
          (case when coalesce(v_pref.age_dealbreaker, true) then coalesce(v_pref.max_age, 99) else least(99, coalesce(v_pref.max_age, 99) + 2) end)
      -- Hard filter 4: verified only (if selected)
      and (
        coalesce(v_pref.verified_only, false) = false
        or p.verification_status in ('photo_verified', 'id_verified')
      )
      -- Hard filter 5: blocked either direction
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = v_uid and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = v_uid)
      )
      -- Hard filter 6: exclude already liked, passed, or matched
      and not exists (
        select 1 from public.likes l where l.sender_id = v_uid and l.receiver_id = p.id
      )
      and not exists (
        select 1 from public.passes ps where ps.sender_id = v_uid and ps.receiver_id = p.id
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
            'caption', ui.caption,
            'is_shared', exists(
              select 1 from public.user_interests mui where mui.user_id = v_uid and mui.interest_id = i.id
            )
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
        -- Mutual preference alignment (age & gender)
        (case when date_part('year', age(current_date, v_me.date_of_birth))::integer between s.c_min_age and s.c_max_age then v_w_mutual else v_w_mutual * 0.4 end)
        -- Shared interests
        + (case when greatest(v_my_interests_count, 1) > 0 then least(1.0, s.shared_cnt::numeric / greatest(least(v_my_interests_count, 5), 1)) * v_w_interests else 0 end)
        -- Proximity score
        + (case when s.calc_distance_km is null then v_w_distance * 0.5 else greatest(0, 1.0 - (s.calc_distance_km::numeric / greatest(coalesce(v_pref.max_distance, 50), 1))) * v_w_distance end)
        -- Relationship intention overlap
        + (case when coalesce(array_length(v_pref.relationship_intentions, 1), 0) = 0 or s.c_intentions && v_pref.relationship_intentions then v_w_intent else 0 end)
        -- Profile completeness
        + ((least(1.0, (case when s.bio <> '' then 0.35 else 0 end) + (least(s.photo_cnt, 3) * 0.15) + (case when jsonb_array_length(s.prompts) > 0 then 0.2 else 0 end))) * v_w_complete)
        -- Recent activity (including new-user boost so new profiles aren't buried)
        + (case
            when s.created_at > now() - interval '72 hours' then v_w_activity
            when s.last_active_at > now() - interval '24 hours' then v_w_activity
            when s.last_active_at > now() - interval '7 days' then v_w_activity * 0.6
            else v_w_activity * 0.2
          end)
      )::numeric,
      2
    ) as compatibility_score,
    s.c_liked_me as liked_me
  from scored s
  order by
    (s.spotlight_expires_at is not null and s.spotlight_expires_at > now()) desc,
    compatibility_score desc,
    s.last_active_at desc
  limit greatest(1, least(p_limit, 50))
  offset greatest(0, p_offset);
end;
$$;

-- Atomic Swipe (Like, Pass, SuperSwipe, Compliment) -> Mutual Match + Conversation + Notifications
create or replace function public.record_swipe(
  p_target_id uuid,
  p_action text,
  p_compliment_text text default null,
  p_target_section text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_u1 uuid;
  v_u2 uuid;
  v_has_premium boolean;
  v_daily_limit integer;
  v_used integer;
  v_rules jsonb;
  v_first_move_hours integer;
  v_first_move_mode text;
  v_reverse_like public.likes%rowtype;
  v_match_id uuid;
  v_conv_id uuid;
  v_me public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_first_mover uuid := null;
  v_match_status text := 'active';
  v_expires_at timestamptz := null;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  if p_target_id = v_uid then raise exception 'Cannot swipe on yourself'; end if;
  if p_action not in ('pass', 'like', 'superswipe', 'compliment') then
    raise exception 'Invalid swipe action: %', p_action;
  end if;
  if private.is_blocked(v_uid, p_target_id) then
    raise exception 'User is blocked';
  end if;

  select * into v_me from public.profiles where id = v_uid;
  select * into v_target from public.profiles where id = p_target_id and account_status = 'active';
  if not found then
    raise exception 'Target profile not available';
  end if;

  if p_action = 'pass' then
    insert into public.passes (sender_id, receiver_id)
    values (v_uid, p_target_id)
    on conflict (sender_id, receiver_id) do update set created_at = now();

    return jsonb_build_object('action', 'pass', 'matched', false);
  end if;

  -- Check daily usage limit for free users
  v_has_premium := private.has_premium(v_uid);
  select value into v_rules from public.platform_config where key = 'conversation_rules';
  v_daily_limit := coalesce((v_rules ->> 'daily_free_like_limit')::integer, 25);
  v_first_move_hours := coalesce((v_rules ->> 'first_move_hours')::integer, 24);
  v_first_move_mode := coalesce(v_rules ->> 'first_move_mode', 'opening_move_or_initiator');

  insert into public.daily_usage (user_id, usage_date)
  values (v_uid, current_date)
  on conflict (user_id, usage_date) do nothing;

  select likes_used into v_used from public.daily_usage where user_id = v_uid and usage_date = current_date;

  if not v_has_premium and v_used >= v_daily_limit then
    return jsonb_build_object(
      'action', p_action,
      'matched', false,
      'limit_reached', true,
      'daily_limit', v_daily_limit,
      'remaining_likes', 0
    );
  end if;

  update public.daily_usage
  set likes_used = likes_used + 1,
      superswipes_used = superswipes_used + (case when p_action = 'superswipe' then 1 else 0 end),
      compliments_used = compliments_used + (case when p_action = 'compliment' then 1 else 0 end)
  where user_id = v_uid and usage_date = current_date;

  -- Remove any prior pass if liking via Beeline/Rematch
  delete from public.passes where sender_id = v_uid and receiver_id = p_target_id;

  insert into public.likes (sender_id, receiver_id, like_type, compliment_text, target_section)
  values (v_uid, p_target_id, p_action, nullif(trim(coalesce(p_compliment_text, '')), ''), p_target_section)
  on conflict (sender_id, receiver_id) do update
    set like_type = excluded.like_type,
        compliment_text = coalesce(excluded.compliment_text, public.likes.compliment_text),
        target_section = coalesce(excluded.target_section, public.likes.target_section);

  -- Check for mutual like
  select * into v_reverse_like
  from public.likes
  where sender_id = p_target_id and receiver_id = v_uid;

  if not found then
    insert into public.notifications (user_id, type, payload)
    values (
      p_target_id,
      'new_like',
      jsonb_build_object(
        'like_type', p_action,
        'has_compliment', (p_action = 'compliment' and coalesce(p_compliment_text, '') <> ''),
        'from_user_id', case when private.has_premium(p_target_id) then v_uid else null end
      )
    );

    return jsonb_build_object(
      'action', p_action,
      'matched', false,
      'limit_reached', false,
      'remaining_likes', case when v_has_premium then null else greatest(0, v_daily_limit - (v_used + 1)) end
    );
  end if;

  -- Mutual match! Lock canonical pair order and create match + conversation atomically
  v_u1 := least(v_uid, p_target_id);
  v_u2 := greatest(v_uid, p_target_id);

  -- Conversation initiation policy
  if v_first_move_mode = 'woman_first' then
    if v_me.gender = 'woman' and v_target.gender <> 'woman' then
      v_first_mover := v_me.id;
    elsif v_target.gender = 'woman' and v_me.gender <> 'woman' then
      v_first_mover := v_target.id;
    else
      v_first_mover := null; -- either can message first
    end if;
    v_match_status := 'awaiting_first_move';
    v_expires_at := now() + make_interval(hours => v_first_move_hours);
  elsif v_first_move_mode = 'open' then
    v_first_mover := null;
    v_match_status := 'awaiting_first_move';
    v_expires_at := now() + make_interval(hours => v_first_move_hours);
  else
    -- opening_move_or_initiator: if woman-man and woman has no opening move, woman moves first; if she set an opening move, man can reply to it
    if v_me.gender = 'woman' and v_target.gender <> 'woman' and coalesce((v_me.opening_move ->> 'enabled')::boolean, false) = false then
      v_first_mover := v_me.id;
    elsif v_target.gender = 'woman' and v_me.gender <> 'woman' and coalesce((v_target.opening_move ->> 'enabled')::boolean, false) = false then
      v_first_mover := v_target.id;
    else
      v_first_mover := null;
    end if;
    v_match_status := 'awaiting_first_move';
    v_expires_at := now() + make_interval(hours => v_first_move_hours);
  end if;

  insert into public.matches (user1_id, user2_id, status, first_mover_id, matched_via, expires_at)
  values (
    v_u1,
    v_u2,
    v_match_status,
    v_first_mover,
    case
      when p_action in ('superswipe', 'compliment') then p_action
      when v_reverse_like.like_type in ('superswipe', 'compliment') then v_reverse_like.like_type
      else 'swipe'
    end,
    v_expires_at
  )
  on conflict (user1_id, user2_id) do update
    set status = excluded.status,
        expires_at = excluded.expires_at
  returning id into v_match_id;

  insert into public.conversations (match_id, status)
  values (v_match_id, 'open')
  on conflict (match_id) do update set status = 'open'
  returning id into v_conv_id;

  -- If either user sent a compliment, post it as the initial contextual message
  if v_reverse_like.compliment_text is not null and v_reverse_like.compliment_text <> '' then
    insert into public.messages (conversation_id, sender_id, content, message_type, metadata)
    values (
      v_conv_id,
      v_reverse_like.sender_id,
      v_reverse_like.compliment_text,
      'text',
      jsonb_build_object('is_compliment', true, 'target_section', coalesce(v_reverse_like.target_section, 'profile'))
    );
  elsif p_compliment_text is not null and trim(p_compliment_text) <> '' then
    insert into public.messages (conversation_id, sender_id, content, message_type, metadata)
    values (
      v_conv_id,
      v_uid,
      trim(p_compliment_text),
      'text',
      jsonb_build_object('is_compliment', true, 'target_section', coalesce(p_target_section, 'profile'))
    );
  end if;

  insert into public.notifications (user_id, type, payload)
  values
    (v_uid, 'new_match', jsonb_build_object('match_id', v_match_id, 'conversation_id', v_conv_id, 'peer_id', p_target_id, 'peer_name', v_target.display_name)),
    (p_target_id, 'new_match', jsonb_build_object('match_id', v_match_id, 'conversation_id', v_conv_id, 'peer_id', v_uid, 'peer_name', v_me.display_name));

  return jsonb_build_object(
    'action', p_action,
    'matched', true,
    'match_id', v_match_id,
    'conversation_id', v_conv_id,
    'expires_at', v_expires_at,
    'first_mover_id', v_first_mover,
    'remaining_likes', case when v_has_premium then null else greatest(0, v_daily_limit - (v_used + 1)) end
  );
end;
$$;

-- Backtrack last pass (strictly rejects backtracking right-swipes/likes, matching Bumble)
create or replace function public.backtrack_last_pass(p_target_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_has_premium boolean;
  v_used integer;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  if exists (select 1 from public.likes where sender_id = v_uid and receiver_id = p_target_id) then
    raise exception 'You cannot backtrack someone you already liked';
  end if;

  v_has_premium := private.has_premium(v_uid);
  insert into public.daily_usage (user_id, usage_date) values (v_uid, current_date) on conflict do nothing;
  select backtracks_used into v_used from public.daily_usage where user_id = v_uid and usage_date = current_date;

  if not v_has_premium and v_used >= 3 then
    raise exception 'Daily free backtrack limit reached (3/day). Upgrade to DUORA Premium for unlimited Backtracks.';
  end if;

  delete from public.passes where sender_id = v_uid and receiver_id = p_target_id;
  if not found then
    raise exception 'No pass found to backtrack';
  end if;

  update public.daily_usage set backtracks_used = backtracks_used + 1 where user_id = v_uid and usage_date = current_date;
  return jsonb_build_object('ok', true, 'target_id', p_target_id);
end;
$$;

-- Extend Match (+24h)
create or replace function public.extend_match(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.matches%rowtype;
  v_has_premium boolean;
  v_new_expiry timestamptz;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select * into v_m from public.matches where id = p_match_id and (user1_id = v_uid or user2_id = v_uid);
  if not found then raise exception 'Match not found'; end if;
  if v_m.status not in ('awaiting_first_move', 'awaiting_reply') then
    raise exception 'Only pending matches can be extended';
  end if;

  v_has_premium := private.has_premium(v_uid);
  if not v_has_premium and v_m.extended_count >= 1 then
    raise exception 'Free plan allows 1 match extension. Upgrade to DUORA Premium for unlimited extensions.';
  end if;

  v_new_expiry := greatest(coalesce(v_m.expires_at, now()), now()) + interval '24 hours';
  update public.matches
  set expires_at = v_new_expiry,
      extended_count = extended_count + 1
  where id = p_match_id;

  return jsonb_build_object('ok', true, 'expires_at', v_new_expiry);
end;
$$;

-- Rematch expired match (Premium)
create or replace function public.rematch_expired_match(p_match_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.matches%rowtype;
  v_new_expiry timestamptz := now() + interval '24 hours';
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  if not private.has_premium(v_uid) then
    raise exception 'Rematch requires DUORA Premium';
  end if;

  select * into v_m from public.matches where id = p_match_id and (user1_id = v_uid or user2_id = v_uid);
  if not found then raise exception 'Match not found'; end if;
  if v_m.status <> 'expired' and (v_m.expires_at is null or v_m.expires_at > now()) then
    raise exception 'Match is not expired';
  end if;

  update public.matches
  set status = 'awaiting_first_move',
      matched_via = 'rematch',
      expires_at = v_new_expiry
  where id = p_match_id;

  update public.conversations set status = 'open' where match_id = p_match_id;

  return jsonb_build_object('ok', true, 'expires_at', v_new_expiry);
end;
$$;

-- Unmatch (and optionally block)
create or replace function public.unmatch_user(p_match_id uuid, p_block boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m public.matches%rowtype;
  v_peer uuid;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select * into v_m from public.matches where id = p_match_id and (user1_id = v_uid or user2_id = v_uid);
  if not found then raise exception 'Match not found'; end if;

  v_peer := case when v_m.user1_id = v_uid then v_m.user2_id else v_m.user1_id end;

  update public.matches set status = 'unmatched', expires_at = null where id = p_match_id;
  update public.conversations set status = case when p_block then 'blocked' else 'closed' end where match_id = p_match_id;

  if p_block then
    insert into public.blocks (blocker_id, blocked_id, reason)
    values (v_uid, v_peer, 'unmatch_and_block')
    on conflict (blocker_id, blocked_id) do nothing;
  end if;

  return jsonb_build_object('ok', true, 'blocked', p_block);
end;
$$;

-- Send message enforcing conversation initiation & expiration rules
create or replace function public.send_chat_message(
  p_conversation_id uuid,
  p_content text,
  p_message_type text default 'text',
  p_metadata jsonb default '{}'::jsonb
)
returns public.messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_conv public.conversations%rowtype;
  v_match public.matches%rowtype;
  v_peer uuid;
  v_rules jsonb;
  v_reply_hours integer;
  v_msg public.messages;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  select * into v_conv from public.conversations where id = p_conversation_id;
  if not found then raise exception 'Conversation not found'; end if;
  if v_conv.status <> 'open' then raise exception 'Conversation is closed'; end if;

  select * into v_match from public.matches where id = v_conv.match_id;
  if v_match.user1_id <> v_uid and v_match.user2_id <> v_uid then
    raise exception 'Forbidden';
  end if;
  if v_match.status in ('expired', 'unmatched') then
    raise exception 'Match is no longer active';
  end if;
  if v_match.expires_at is not null and v_match.expires_at <= now() then
    update public.matches set status = 'expired' where id = v_match.id;
    update public.conversations set status = 'expired' where id = v_conv.id;
    raise exception 'This match has expired';
  end if;
  if private.is_blocked(v_match.user1_id, v_match.user2_id) then
    raise exception 'Conversation blocked';
  end if;

  -- Enforce first-mover rule when awaiting_first_move
  if v_match.status = 'awaiting_first_move' and v_match.first_mover_id is not null and v_match.first_mover_id <> v_uid then
    raise exception 'Waiting for your match to make the first move';
  end if;

  v_peer := case when v_match.user1_id = v_uid then v_match.user2_id else v_match.user1_id end;
  select value into v_rules from public.platform_config where key = 'conversation_rules';
  v_reply_hours := coalesce((v_rules ->> 'reply_window_hours')::integer, 24);

  insert into public.messages (conversation_id, sender_id, content, message_type, metadata)
  values (p_conversation_id, v_uid, coalesce(p_content, ''), p_message_type, coalesce(p_metadata, '{}'::jsonb))
  returning * into v_msg;

  if v_conv.first_message_at is null then
    update public.conversations
    set first_message_at = now(), last_message_at = now()
    where id = v_conv.id;

    update public.matches
    set status = 'awaiting_reply',
        expires_at = now() + make_interval(hours => v_reply_hours)
    where id = v_match.id;
  elsif v_match.status = 'awaiting_reply' and exists (
    select 1 from public.messages m0
    where m0.conversation_id = v_conv.id and m0.sender_id <> v_uid
  ) then
    update public.conversations
    set first_reply_at = coalesce(first_reply_at, now()),
        last_message_at = now()
    where id = v_conv.id;

    update public.matches
    set status = 'active',
        expires_at = null
    where id = v_match.id;
  else
    update public.conversations set last_message_at = now() where id = v_conv.id;
  end if;

  insert into public.notifications (user_id, type, payload)
  values (
    v_peer,
    'new_message',
    jsonb_build_object(
      'conversation_id', v_conv.id,
      'match_id', v_match.id,
      'sender_id', v_uid,
      'preview', left(coalesce(p_content, ''), 80)
    )
  );

  return v_msg;
end;
$$;

-- Mark messages read
create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  if not exists (
    select 1 from public.conversations c
    join public.matches m on m.id = c.match_id
    where c.id = p_conversation_id and (m.user1_id = v_uid or m.user2_id = v_uid)
  ) then
    raise exception 'Forbidden';
  end if;

  update public.messages
  set read_at = now()
  where conversation_id = p_conversation_id
    and sender_id <> v_uid
    and read_at is null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Incoming Likes (Beeline): returns full profiles if Premium, else anonymized count & blurred placeholders
create or replace function public.get_incoming_likes(p_limit integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_has_premium boolean;
  v_total integer;
  v_items jsonb;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  v_has_premium := private.has_premium(v_uid);

  select count(*)::integer into v_total
  from public.likes l
  join public.profiles p on p.id = l.sender_id
  where l.receiver_id = v_uid
    and p.account_status = 'active'
    and not private.is_blocked(v_uid, l.sender_id)
    and not exists (
      select 1 from public.matches m
      where m.user1_id = least(v_uid, l.sender_id) and m.user2_id = greatest(v_uid, l.sender_id)
    );

  if v_has_premium then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_items
    from (
      select jsonb_build_object(
        'like_id', l.id,
        'sender_id', p.id,
        'display_name', p.display_name,
        'age', date_part('year', age(current_date, p.date_of_birth))::integer,
        'city_display', p.city_display,
        'bio', p.bio,
        'verification_status', p.verification_status,
        'like_type', l.like_type,
        'compliment_text', l.compliment_text,
        'target_section', l.target_section,
        'created_at', l.created_at,
        'photo_url', (
          select ph.public_url from public.profile_photos ph
          where ph.user_id = p.id and ph.moderation_status = 'approved'
          order by ph.is_primary desc, ph.position asc limit 1
        )
      ) as item
      from public.likes l
      join public.profiles p on p.id = l.sender_id
      where l.receiver_id = v_uid
        and p.account_status = 'active'
        and not private.is_blocked(v_uid, l.sender_id)
        and not exists (
          select 1 from public.matches m
          where m.user1_id = least(v_uid, l.sender_id) and m.user2_id = greatest(v_uid, l.sender_id)
        )
      order by (l.like_type = 'compliment') desc, (l.like_type = 'superswipe') desc, l.created_at desc
      limit greatest(1, least(p_limit, 50))
    ) sub;
  else
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_items
    from (
      select jsonb_build_object(
        'like_id', l.id,
        'blurred', true,
        'like_type', l.like_type,
        'has_compliment', (l.like_type = 'compliment' and coalesce(l.compliment_text, '') <> ''),
        'created_at', l.created_at
      ) as item
      from public.likes l
      join public.profiles p on p.id = l.sender_id
      where l.receiver_id = v_uid
        and p.account_status = 'active'
        and not private.is_blocked(v_uid, l.sender_id)
        and not exists (
          select 1 from public.matches m
          where m.user1_id = least(v_uid, l.sender_id) and m.user2_id = greatest(v_uid, l.sender_id)
        )
      order by l.created_at desc
      limit greatest(1, least(p_limit, 12))
    ) sub;
  end if;

  return jsonb_build_object(
    'unlocked', v_has_premium,
    'total_count', v_total,
    'items', v_items
  );
end;
$$;

-- Admin overview & moderation RPCs (all enforce private.is_admin() + write audit_logs)
create or replace function public.get_admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_admin() then
    raise exception 'Admin privileges required';
  end if;

  return jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'active_users', (select count(*) from public.profiles where account_status = 'active'),
    'suspended_users', (select count(*) from public.profiles where account_status = 'suspended'),
    'pending_reports', (select count(*) from public.reports where status in ('pending', 'under_review')),
    'pending_verifications', (select count(*) from public.verifications where status = 'pending'),
    'pending_appeals', (select count(*) from public.moderation_appeals where status = 'pending'),
    'active_matches', (select count(*) from public.matches where status in ('awaiting_first_move', 'awaiting_reply', 'active')),
    'total_messages', (select count(*) from public.messages),
    'paid_subscriptions', (select count(*) from public.subscriptions where plan in ('boost', 'premium', 'premium_plus') and status = 'active')
  );
end;
$$;

create or replace function public.admin_resolve_report(
  p_report_id uuid,
  p_status text,
  p_notes text default '',
  p_suspend_user boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.reports%rowtype;
begin
  if v_uid is null or not private.is_admin() then raise exception 'Admin privileges required'; end if;
  if p_status not in ('under_review', 'resolved_action_taken', 'dismissed') then raise exception 'Invalid status'; end if;

  update public.reports
  set status = p_status,
      resolution_notes = coalesce(p_notes, ''),
      reviewed_by = v_uid,
      reviewed_at = now()
  where id = p_report_id
  returning * into v_r;

  if not found then raise exception 'Report not found'; end if;

  if p_suspend_user then
    update public.profiles set account_status = 'suspended' where id = v_r.reported_id;
    insert into public.notifications (user_id, type, payload)
    values (v_r.reported_id, 'moderation_notice', jsonb_build_object('status', 'suspended', 'reason', v_r.reason));
  end if;

  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'resolve_report', 'reports', p_report_id::text, jsonb_build_object('status', p_status, 'suspended', p_suspend_user));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_review_verification(
  p_verification_id uuid,
  p_approved boolean,
  p_rejection_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_v public.verifications%rowtype;
  v_new_profile_status text;
begin
  if v_uid is null or not private.is_admin() then raise exception 'Admin privileges required'; end if;

  update public.verifications
  set status = case when p_approved then 'approved' else 'rejected' end,
      rejection_reason = case when p_approved then '' else coalesce(p_rejection_reason, 'Photo did not match pose') end,
      reviewed_by = v_uid,
      reviewed_at = now()
  where id = p_verification_id
  returning * into v_v;

  if not found then raise exception 'Verification not found'; end if;

  v_new_profile_status := case
    when not p_approved then 'rejected'
    when v_v.verification_type = 'id_document' then 'id_verified'
    else 'photo_verified'
  end;

  update public.profiles set verification_status = v_new_profile_status where id = v_v.user_id;

  insert into public.notifications (user_id, type, payload)
  values (v_v.user_id, 'verification_update', jsonb_build_object('approved', p_approved, 'status', v_new_profile_status, 'reason', p_rejection_reason));

  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'review_verification', 'verifications', p_verification_id::text, jsonb_build_object('approved', p_approved, 'user_id', v_v.user_id));

  return jsonb_build_object('ok', true, 'verification_status', v_new_profile_status);
end;
$$;

create or replace function public.admin_set_account_status(
  p_target_user_id uuid,
  p_account_status text,
  p_appeal_id uuid default null,
  p_notes text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_admin() then raise exception 'Admin privileges required'; end if;
  if p_account_status not in ('active', 'snoozed', 'suspended', 'pending_deletion') then
    raise exception 'Invalid account status';
  end if;

  update public.profiles set account_status = p_account_status where id = p_target_user_id;

  if p_appeal_id is not null then
    update public.moderation_appeals
    set status = case when p_account_status = 'active' then 'approved' else 'rejected' end,
        admin_notes = coalesce(p_notes, ''),
        reviewed_by = v_uid,
        reviewed_at = now()
    where id = p_appeal_id;
  end if;

  insert into public.notifications (user_id, type, payload)
  values (p_target_user_id, 'moderation_notice', jsonb_build_object('account_status', p_account_status, 'notes', p_notes));

  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'set_account_status', 'profiles', p_target_user_id::text, jsonb_build_object('status', p_account_status, 'appeal_id', p_appeal_id));

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function
  public.update_my_location(double precision, double precision, text, boolean, integer),
  public.clear_travel_mode(),
  public.get_discovery_feed(integer, integer, text),
  public.record_swipe(uuid, text, text, text),
  public.backtrack_last_pass(uuid),
  public.extend_match(uuid),
  public.rematch_expired_match(uuid),
  public.unmatch_user(uuid, boolean),
  public.send_chat_message(uuid, text, text, jsonb),
  public.mark_conversation_read(uuid),
  public.get_incoming_likes(integer),
  public.get_admin_overview(),
  public.admin_resolve_report(uuid, text, text, boolean),
  public.admin_review_verification(uuid, boolean, text),
  public.admin_set_account_status(uuid, text, uuid, text)
to authenticated;
