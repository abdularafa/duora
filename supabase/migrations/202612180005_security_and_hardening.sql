-- Migration 5: Address Supabase Security & Performance Advisor Lints
-- 1. Revoke PUBLIC and anon EXECUTE on all SECURITY DEFINER RPCs
-- 2. Add covering indexes on remaining 8 foreign keys
-- 3. Split FOR ALL policies to eliminate multiple permissive SELECT policies

revoke execute on function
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
from public, anon;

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

create index if not exists matches_first_mover_id_idx on public.matches (first_mover_id);
create index if not exists moderation_appeals_reviewed_by_idx on public.moderation_appeals (reviewed_by);
create index if not exists reports_conversation_id_idx on public.reports (conversation_id);
create index if not exists reports_reviewed_by_idx on public.reports (reviewed_by);
create index if not exists share_dates_match_id_idx on public.share_dates (match_id);
create index if not exists subscriptions_plan_idx on public.subscriptions (plan);
create index if not exists user_roles_assigned_by_idx on public.user_roles (assigned_by);
create index if not exists verifications_reviewed_by_idx on public.verifications (reviewed_by);

drop policy if exists interests_admin_write on public.interests;
create policy interests_admin_insert on public.interests for insert to authenticated with check ((select private.is_admin()));
create policy interests_admin_update on public.interests for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy interests_admin_delete on public.interests for delete to authenticated using ((select private.is_admin()));

drop policy if exists platform_config_admin_write on public.platform_config;
create policy platform_config_admin_insert on public.platform_config for insert to authenticated with check ((select private.is_admin()));
create policy platform_config_admin_update on public.platform_config for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy platform_config_admin_delete on public.platform_config for delete to authenticated using ((select private.is_admin()));

drop policy if exists subscription_plans_admin_write on public.subscription_plans;
create policy subscription_plans_admin_insert on public.subscription_plans for insert to authenticated with check ((select private.is_admin()));
create policy subscription_plans_admin_update on public.subscription_plans for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy subscription_plans_admin_delete on public.subscription_plans for delete to authenticated using ((select private.is_admin()));

drop policy if exists user_interests_write on public.user_interests;
create policy user_interests_insert on public.user_interests for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_interests_update on public.user_interests for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_interests_delete on public.user_interests for delete to authenticated using (user_id = (select auth.uid()));
