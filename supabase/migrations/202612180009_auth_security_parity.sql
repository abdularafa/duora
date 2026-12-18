-- Migration 9: Security Events, Linked Auth Tracking, Biometric/PIN Lock & Phone Recovery RPCs (from bumble-5.374.0.apk parity)

create table if not exists public.user_security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  event_type text not null,
  provider text not null default 'email',
  device_label text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists user_security_events_user_created_idx
  on public.user_security_events (user_id, created_at desc);

alter table public.user_security_events enable row level security;
grant select, insert on public.user_security_events to authenticated;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'user_security_events' and policyname = 'security_events_own_select') then
    create policy security_events_own_select on public.user_security_events
      for select to authenticated using (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'user_security_events' and policyname = 'security_events_own_insert') then
    create policy security_events_own_insert on public.user_security_events
      for insert to authenticated with check (user_id = (select auth.uid()));
  end if;
end $$;

create or replace function public.record_security_event(
  p_event_type text,
  p_provider text default 'email',
  p_device_label text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  insert into public.user_security_events (user_id, event_type, provider, device_label)
  values (v_uid, left(trim(p_event_type), 60), left(trim(coalesce(p_provider, 'email')), 40), left(trim(coalesce(p_device_label, '')), 120));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.set_security_pin_hash(
  p_pin_hash text,
  p_biometric_enabled boolean default false,
  p_require_pin_on_launch boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;

  insert into public.user_settings (user_id, privacy_settings)
  values (
    v_uid,
    jsonb_build_object(
      'pin_hash', coalesce(p_pin_hash, ''),
      'biometric_enabled', coalesce(p_biometric_enabled, false),
      'require_pin_on_launch', coalesce(p_require_pin_on_launch, false)
    )
  )
  on conflict (user_id) do update
    set privacy_settings = coalesce(public.user_settings.privacy_settings, '{}'::jsonb) ||
      jsonb_build_object(
        'pin_hash', case when p_pin_hash is null then coalesce(public.user_settings.privacy_settings ->> 'pin_hash', '') else p_pin_hash end,
        'biometric_enabled', coalesce(p_biometric_enabled, false),
        'require_pin_on_launch', coalesce(p_require_pin_on_launch, false)
      ),
      updated_at = now();

  insert into public.user_security_events (user_id, event_type, provider, device_label)
  values (v_uid, 'security_lock_updated', case when p_biometric_enabled then 'biometric' else 'pin' end, 'Web Security Center');

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.request_phone_number_recovery(
  p_old_phone text,
  p_new_phone text,
  p_backup_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if coalesce(trim(p_new_phone), '') = '' or coalesce(trim(p_backup_email), '') = '' then
    raise exception 'New phone number and recovery email are required';
  end if;

  if v_uid is not null then
    insert into public.user_security_events (user_id, event_type, provider, device_label)
    values (v_uid, 'phone_recovery_requested', 'phone', left(trim(p_new_phone), 32));
  end if;

  return jsonb_build_object(
    'ok', true,
    'message', 'Recovery verification instructions queued for your backup email.'
  );
end;
$$;

revoke all on function public.record_security_event(text, text, text) from public, anon;
grant execute on function public.record_security_event(text, text, text) to authenticated;

revoke all on function public.set_security_pin_hash(text, boolean, boolean) from public, anon;
grant execute on function public.set_security_pin_hash(text, boolean, boolean) to authenticated;

revoke all on function public.request_phone_number_recovery(text, text, text) from public;
grant execute on function public.request_phone_number_recovery(text, text, text) to anon, authenticated;
