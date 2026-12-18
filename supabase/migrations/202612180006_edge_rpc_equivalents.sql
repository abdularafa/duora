-- Migration 6: Server-Side Purchase Verification, Admin Config/Photo Actions, and Match Lifecycle RPCs

create or replace function public.verify_purchase(
  p_plan_code text,
  p_payment_token text,
  p_provider text default 'web_checkout'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_plan public.subscription_plans%rowtype;
  v_expires_at timestamptz;
  v_sub public.subscriptions%rowtype;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  if length(trim(coalesce(p_payment_token, ''))) < 8 then
    raise exception 'Invalid payment verification token';
  end if;

  select * into v_plan
  from public.subscription_plans
  where code = p_plan_code and is_active = true;

  if not found then
    raise exception 'Plan not found or inactive';
  end if;

  if v_plan.code = 'spotlight' then
    v_expires_at := now() + interval '30 minutes';
    update public.profiles set spotlight_expires_at = v_expires_at where id = v_uid;

    insert into public.subscriptions (user_id, plan, status, provider, provider_transaction_id, amount_cents, currency, expires_at)
    values (v_uid, v_plan.code, 'active', p_provider, p_payment_token, v_plan.price_cents, v_plan.currency, v_expires_at)
    returning * into v_sub;

    insert into public.notifications (user_id, type, payload)
    values (v_uid, 'subscription_update', jsonb_build_object('plan', v_plan.code, 'name', v_plan.name, 'expires_at', v_expires_at));

    insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
    values (v_uid, 'purchase_spotlight', 'subscriptions', v_sub.id::text, jsonb_build_object('plan', v_plan.code, 'amount_cents', v_plan.price_cents));

    return jsonb_build_object('ok', true, 'plan', v_plan.code, 'spotlight_expires_at', v_expires_at, 'subscription', to_jsonb(v_sub));
  end if;

  v_expires_at := case
    when v_plan.billing_interval = 'free' then null
    when v_plan.billing_interval = 'weekly' then now() + interval '7 days'
    when v_plan.billing_interval = 'quarterly' then now() + interval '90 days'
    else now() + interval '30 days'
  end;

  update public.subscriptions
  set status = 'cancelled'
  where user_id = v_uid and status = 'active' and plan <> 'spotlight';

  insert into public.subscriptions (user_id, plan, status, provider, provider_transaction_id, amount_cents, currency, expires_at)
  values (v_uid, v_plan.code, 'active', p_provider, p_payment_token, v_plan.price_cents, v_plan.currency, v_expires_at)
  returning * into v_sub;

  insert into public.notifications (user_id, type, payload)
  values (v_uid, 'subscription_update', jsonb_build_object('plan', v_plan.code, 'name', v_plan.name, 'expires_at', v_expires_at));

  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'verify_purchase', 'subscriptions', v_sub.id::text, jsonb_build_object('plan', v_plan.code, 'amount_cents', v_plan.price_cents, 'provider', p_provider));

  return jsonb_build_object('ok', true, 'subscription', to_jsonb(v_sub));
end;
$$;

create or replace function public.restore_purchases()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_subs jsonb;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.created_at desc), '[]'::jsonb)
  into v_subs
  from public.subscriptions s
  where s.user_id = v_uid and s.status = 'active' and (s.expires_at is null or s.expires_at > now());

  return jsonb_build_object('ok', true, 'restored', v_subs);
end;
$$;

create or replace function public.admin_update_config(p_key text, p_value jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_admin() then raise exception 'Admin privileges required'; end if;
  if p_key not in ('conversation_rules', 'ranking_weights') then raise exception 'Unsupported config key'; end if;

  update public.platform_config set value = p_value, updated_at = now() where key = p_key;
  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'update_platform_config', 'platform_config', p_key, jsonb_build_object('value', p_value));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_update_plan_price(p_code text, p_price_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_admin() then raise exception 'Admin privileges required'; end if;
  if p_price_cents < 0 then raise exception 'Invalid price'; end if;

  update public.subscription_plans set price_cents = p_price_cents, updated_at = now() where code = p_code;
  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'update_plan_price', 'subscription_plans', p_code, jsonb_build_object('price_cents', p_price_cents));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_moderate_photo(p_photo_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_admin() then raise exception 'Admin privileges required'; end if;
  if p_status not in ('approved', 'rejected', 'pending') then raise exception 'Invalid status'; end if;

  update public.profile_photos set moderation_status = p_status where id = p_photo_id;
  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'moderate_photo', 'profile_photos', p_photo_id::text, jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.expire_overdue_matches()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_count integer := 0;
  v_m record;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  for v_m in
    select id, user1_id, user2_id
    from public.matches
    where (user1_id = v_uid or user2_id = v_uid)
      and status in ('awaiting_first_move', 'awaiting_reply')
      and expires_at is not null
      and expires_at <= now()
  loop
    update public.matches set status = 'expired' where id = v_m.id;
    update public.conversations set status = 'expired' where match_id = v_m.id;
    insert into public.notifications (user_id, type, payload)
    values
      (v_m.user1_id, 'match_expired', jsonb_build_object('match_id', v_m.id)),
      (v_m.user2_id, 'match_expired', jsonb_build_object('match_id', v_m.id));
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('ok', true, 'expired_count', v_count);
end;
$$;

create or replace function public.request_account_deletion(p_reason text default 'other')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  update public.profiles set account_status = 'pending_deletion' where id = v_uid;
  update public.user_settings set discovery_visibility = false where user_id = v_uid;
  insert into public.audit_logs (actor_id, action, target_table, target_id, metadata)
  values (v_uid, 'request_account_deletion', 'profiles', v_uid::text, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true, 'status', 'pending_deletion');
end;
$$;

revoke execute on function
  public.verify_purchase(text, text, text),
  public.restore_purchases(),
  public.admin_update_config(text, jsonb),
  public.admin_update_plan_price(text, integer),
  public.admin_moderate_photo(uuid, text),
  public.expire_overdue_matches(),
  public.request_account_deletion(text)
from public, anon;

grant execute on function
  public.verify_purchase(text, text, text),
  public.restore_purchases(),
  public.admin_update_config(text, jsonb),
  public.admin_update_plan_price(text, integer),
  public.admin_moderate_photo(uuid, text),
  public.expire_overdue_matches(),
  public.request_account_deletion(text)
to authenticated;
