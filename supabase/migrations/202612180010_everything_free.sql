-- Migration 10: Unlock all features for everyone (100% free platform)
create or replace function private.has_premium(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user
      and p.account_status <> 'deleted'
  );
$$;

grant execute on function private.has_premium(uuid) to authenticated;

-- Mark free plan as inclusive of all features and disable paid tiers
update public.subscription_plans
set
  name = 'DUORA Free (All Features)',
  description = 'All matching, Likes reveal, Advanced Filters, Travel Mode, Incognito & Spotlight included free.',
  price_cents = 0,
  features = '["See incoming Likes (Beeline)", "All Advanced Filters", "Unlimited Likes & Backtracks", "Travel Mode (any city)", "Incognito Mode", "Rematch & +24h Match Extensions", "30-min Spotlight Boost", "Blocking & Reporting always included"]'::jsonb,
  is_active = true
where code = 'free';

update public.subscription_plans
set is_active = false
where code in ('boost', 'premium', 'premium_plus', 'spotlight');
