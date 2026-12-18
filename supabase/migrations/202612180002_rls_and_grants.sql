-- Migration 2: Private Security Helpers, Row Level Security (RLS), and Explicit Role Grants

-- Private helper functions (revoked from PUBLIC/anon/authenticated; called inside RLS policies)
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid())
      and role in ('admin', 'moderator')
  )
  or coalesce(((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin', 'moderator'), false);
$$;

create or replace function private.is_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.blocks
    where (blocker_id = p_a and blocked_id = p_b)
       or (blocker_id = p_b and blocked_id = p_a)
  );
$$;

create or replace function private.is_matched(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.matches
    where ((user1_id = p_a and user2_id = p_b) or (user1_id = p_b and user2_id = p_a))
      and status <> 'unmatched'
  );
$$;

create or replace function private.has_premium(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.subscriptions
    where user_id = p_user
      and plan in ('premium', 'premium_plus')
      and status = 'active'
      and (expires_at is null or expires_at > now())
  );
$$;

revoke execute on function private.is_admin() from public, anon, authenticated;
revoke execute on function private.is_blocked(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.is_matched(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.has_premium(uuid) from public, anon, authenticated;

-- Enable RLS on ALL public tables
alter table public.profiles enable row level security;
alter table public.user_locations enable row level security;
alter table public.profile_photos enable row level security;
alter table public.preferences enable row level security;
alter table public.interests enable row level security;
alter table public.user_interests enable row level security;
alter table public.likes enable row level security;
alter table public.passes enable row level security;
alter table public.matches enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.notifications enable row level security;
alter table public.verifications enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_roles enable row level security;
alter table public.platform_config enable row level security;
alter table public.moderation_appeals enable row level security;
alter table public.audit_logs enable row level security;
alter table public.share_dates enable row level security;
alter table public.daily_usage enable row level security;

-- Explicit grants (required since Supabase 2026 default does not auto-expose new public tables)
grant usage on schema public to anon, authenticated;

grant select on public.interests, public.subscription_plans, public.platform_config to anon, authenticated;

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.user_locations to authenticated;
grant select, insert, update, delete on public.profile_photos to authenticated;
grant select, insert, update, delete on public.preferences to authenticated;
grant select, insert, update, delete on public.user_interests to authenticated;
grant select, insert, delete on public.likes to authenticated;
grant select, insert, delete on public.passes to authenticated;
grant select, update on public.matches to authenticated;
grant select, update on public.conversations to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select, insert on public.reports to authenticated;
grant select on public.subscriptions to authenticated;
grant select, update on public.notifications to authenticated;
grant select, insert on public.verifications to authenticated;
grant select, insert, update on public.user_settings to authenticated;
grant select on public.user_roles to authenticated;
grant select, insert on public.moderation_appeals to authenticated;
grant select on public.audit_logs to authenticated;
grant select, insert, delete on public.share_dates to authenticated;
grant select on public.daily_usage to authenticated;

-- 1. Profiles policies (own profile, matched users, or admins; discovery goes through get_discovery_feed RPC)
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
    or (
      account_status <> 'deleted'
      and not (select private.is_blocked((select auth.uid()), id))
      and (
        (select private.is_matched((select auth.uid()), id))
        or (
          (select private.has_premium((select auth.uid())))
          and exists (
            select 1 from public.likes l
            where l.sender_id = id and l.receiver_id = (select auth.uid())
          )
        )
      )
    )
  );

create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

create policy profiles_delete on public.profiles
  for delete to authenticated
  using (id = (select auth.uid()));

-- 2. User Locations (strictly owner-only)
create policy user_locations_owner on public.user_locations
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 3. Profile Photos
create policy profile_photos_select on public.profile_photos
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or (
      moderation_status = 'approved'
      and not (select private.is_blocked((select auth.uid()), user_id))
      and (
        (select private.is_matched((select auth.uid()), user_id))
        or (
          (select private.has_premium((select auth.uid())))
          and exists (
            select 1 from public.likes l
            where l.sender_id = user_id and l.receiver_id = (select auth.uid())
          )
        )
      )
    )
  );

create policy profile_photos_write on public.profile_photos
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy profile_photos_update on public.profile_photos
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

create policy profile_photos_delete on public.profile_photos
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- 4. Preferences (owner only)
create policy preferences_owner on public.preferences
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 5. Interests (public catalog read, admin write)
create policy interests_read on public.interests
  for select to anon, authenticated
  using (true);

create policy interests_admin_write on public.interests
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 6. User Interests
create policy user_interests_select on public.user_interests
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or (
      not (select private.is_blocked((select auth.uid()), user_id))
      and (select private.is_matched((select auth.uid()), user_id))
    )
  );

create policy user_interests_write on public.user_interests
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 7. Likes (sender sees own outgoing likes; receiver sees incoming likes ONLY if they have Premium, or count via RPC)
create policy likes_select on public.likes
  for select to authenticated
  using (
    sender_id = (select auth.uid())
    or (
      receiver_id = (select auth.uid())
      and (select private.has_premium((select auth.uid())))
    )
    or (select private.is_admin())
  );

create policy likes_insert on public.likes
  for insert to authenticated
  with check (sender_id = (select auth.uid()));

create policy likes_delete on public.likes
  for delete to authenticated
  using (sender_id = (select auth.uid()));

-- 8. Passes (sender only)
create policy passes_owner on public.passes
  for all to authenticated
  using (sender_id = (select auth.uid()))
  with check (sender_id = (select auth.uid()));

-- 9. Matches (participants or admin)
create policy matches_select on public.matches
  for select to authenticated
  using (
    user1_id = (select auth.uid())
    or user2_id = (select auth.uid())
    or (select private.is_admin())
  );

create policy matches_update on public.matches
  for update to authenticated
  using (user1_id = (select auth.uid()) or user2_id = (select auth.uid()) or (select private.is_admin()))
  with check (user1_id = (select auth.uid()) or user2_id = (select auth.uid()) or (select private.is_admin()));

-- 10. Conversations (participants or admin)
create policy conversations_select on public.conversations
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1 from public.matches m
      where m.id = match_id
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
    )
  );

create policy conversations_update on public.conversations
  for update to authenticated
  using (
    exists (
      select 1 from public.matches m
      where m.id = match_id
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
    )
  )
  with check (
    exists (
      select 1 from public.matches m
      where m.id = match_id
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
    )
  );

-- 11. Messages (strictly conversation participants; sender must be auth.uid(); no unauthorized reads)
create policy messages_select on public.messages
  for select to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1
      from public.conversations c
      join public.matches m on m.id = c.match_id
      where c.id = conversation_id
        and m.status <> 'unmatched'
        and c.status not in ('closed', 'blocked')
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
        and not (select private.is_blocked(m.user1_id, m.user2_id))
    )
  );

create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1
      from public.conversations c
      join public.matches m on m.id = c.match_id
      where c.id = conversation_id
        and c.status = 'open'
        and m.status in ('awaiting_first_move', 'awaiting_reply', 'active')
        and (m.expires_at is null or m.expires_at > now())
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
        and not (select private.is_blocked(m.user1_id, m.user2_id))
    )
  );

create policy messages_update on public.messages
  for update to authenticated
  using (
    exists (
      select 1
      from public.conversations c
      join public.matches m on m.id = c.match_id
      where c.id = conversation_id
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
    )
  )
  with check (
    exists (
      select 1
      from public.conversations c
      join public.matches m on m.id = c.match_id
      where c.id = conversation_id
        and (m.user1_id = (select auth.uid()) or m.user2_id = (select auth.uid()))
    )
  );

-- 12. Blocks (blocker manages own blocks; admin can view)
create policy blocks_select on public.blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()) or (select private.is_admin()));

create policy blocks_insert on public.blocks
  for insert to authenticated
  with check (blocker_id = (select auth.uid()));

create policy blocks_delete on public.blocks
  for delete to authenticated
  using (blocker_id = (select auth.uid()));

-- 13. Reports (reporter sees own reports; admin sees and updates all)
create policy reports_select on public.reports
  for select to authenticated
  using (reporter_id = (select auth.uid()) or (select private.is_admin()));

create policy reports_insert on public.reports
  for insert to authenticated
  with check (reporter_id = (select auth.uid()));

create policy reports_admin_update on public.reports
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 14. Subscription Plans (public read, admin write)
create policy subscription_plans_read on public.subscription_plans
  for select to anon, authenticated
  using (true);

create policy subscription_plans_admin_write on public.subscription_plans
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 15. Subscriptions (owner reads own; writes restricted to backend/service_role or admin)
create policy subscriptions_select on public.subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- 16. Notifications (owner reads & marks read)
create policy notifications_owner_select on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy notifications_owner_update on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 17. Verifications (owner submits & views; admin reviews)
create policy verifications_select on public.verifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy verifications_insert on public.verifications
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');

create policy verifications_admin_update on public.verifications
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 18. User Settings (owner only)
create policy user_settings_owner on public.user_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 19. User Roles (user can read own role; only admin/service_role can inspect all)
create policy user_roles_select on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- 20. Platform Config (readable by all, writable by admins only)
create policy platform_config_read on public.platform_config
  for select to anon, authenticated
  using (true);

create policy platform_config_admin_write on public.platform_config
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 21. Moderation Appeals
create policy appeals_select on public.moderation_appeals
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy appeals_insert on public.moderation_appeals
  for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');

create policy appeals_admin_update on public.moderation_appeals
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- 22. Audit Logs (admin read only)
create policy audit_logs_admin_select on public.audit_logs
  for select to authenticated
  using ((select private.is_admin()));

-- 23. Share Dates (owner only)
create policy share_dates_owner on public.share_dates
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 24. Daily Usage (owner read)
create policy daily_usage_select on public.daily_usage
  for select to authenticated
  using (user_id = (select auth.uid()));
