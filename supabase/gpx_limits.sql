-- TK Adventures: GPX upload/download limits by plan tier. Idempotent.
-- Free: 1 upload and 1 download per profile (lifetime). Pro: unlimited (price TBD, no payment yet).
-- To change the free limits, update public.tk_plan_limits (see the bottom) and the fallback
-- GPX_FREE_UPLOADS / GPX_FREE_DOWNLOADS values in js/config.js (display only).

-- ---------------------------------------------------------------- tier on profiles
alter table public.profiles add column if not exists tier text not null default 'free';
do $$ begin
  alter table public.profiles add constraint profiles_tier_check check (tier in ('free', 'pro'));
exception when duplicate_object then null; end $$;

-- Signed-in users can never set or change their own tier (API roles only; the SQL editor / service role can).
create or replace function public.tk_profiles_guard_tier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.tier := 'free';
    else
      new.tier := old.tier;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_guard_tier on public.profiles;
create trigger profiles_guard_tier before insert or update on public.profiles
  for each row execute function public.tk_profiles_guard_tier();

-- ---------------------------------------------------------------- limits (null = unlimited)
create table if not exists public.tk_plan_limits (
  tier           text primary key check (tier in ('free', 'pro')),
  gpx_uploads    integer check (gpx_uploads is null or gpx_uploads >= 0),
  gpx_downloads  integer check (gpx_downloads is null or gpx_downloads >= 0)
);
alter table public.tk_plan_limits enable row level security;
drop policy if exists "plan_limits_read" on public.tk_plan_limits;
create policy "plan_limits_read" on public.tk_plan_limits for select to anon, authenticated using (true);
revoke all on public.tk_plan_limits from anon, authenticated;
grant select on public.tk_plan_limits to anon, authenticated;
insert into public.tk_plan_limits (tier, gpx_uploads, gpx_downloads) values ('free', 1, 1), ('pro', null, null)
  on conflict (tier) do nothing;   -- change free later with: update public.tk_plan_limits set gpx_uploads = 3, gpx_downloads = 3 where tier = 'free';

-- ---------------------------------------------------------------- usage (one row per counted event)
create table if not exists public.gpx_usage (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('upload', 'download')),
  label       text check (label is null or char_length(label) <= 120),
  created_at  timestamptz not null default now()
);
create index if not exists gpx_usage_user_kind_idx on public.gpx_usage (user_id, kind);
alter table public.gpx_usage enable row level security;
drop policy if exists "gpx_usage_select_own" on public.gpx_usage;
create policy "gpx_usage_select_own" on public.gpx_usage for select to authenticated using ((select auth.uid()) = user_id);
-- no insert/update/delete policies: rows are written only by the security-definer function below
revoke all on public.gpx_usage from anon, authenticated;
grant select on public.gpx_usage to authenticated;

-- ---------------------------------------------------------------- RPCs
create or replace function public.tk_gpx_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t text; lim public.tk_plan_limits; up int; dn int;
begin
  if uid is null then raise exception 'sign in required' using errcode = '28000'; end if;
  select coalesce((select tier from public.profiles where id = uid), 'free') into t;
  select * into lim from public.tk_plan_limits where tier = t;
  select count(*) filter (where kind = 'upload'), count(*) filter (where kind = 'download') into up, dn
    from public.gpx_usage where user_id = uid;
  return jsonb_build_object('tier', t,
    'uploads_used', up, 'uploads_limit', lim.gpx_uploads,
    'downloads_used', dn, 'downloads_limit', lim.gpx_downloads);
end;
$$;

-- Check the limit and, if allowed, record one upload or download. Returns { ok, ...status }.
create or replace function public.tk_gpx_record(p_kind text, p_label text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t text; lim public.tk_plan_limits; used int; cap int; st jsonb;
begin
  if uid is null then raise exception 'sign in required' using errcode = '28000'; end if;
  if p_kind not in ('upload', 'download') then raise exception 'bad kind'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 7));   -- serialize one user's checks
  select coalesce((select tier from public.profiles where id = uid), 'free') into t;
  select * into lim from public.tk_plan_limits where tier = t;
  cap := case when p_kind = 'upload' then lim.gpx_uploads else lim.gpx_downloads end;
  select count(*) into used from public.gpx_usage where user_id = uid and kind = p_kind;
  if cap is not null and used >= cap then
    st := public.tk_gpx_status();
    return st || jsonb_build_object('ok', false, 'kind', p_kind);
  end if;
  insert into public.gpx_usage (user_id, kind, label) values (uid, p_kind, left(p_label, 120));
  st := public.tk_gpx_status();
  return st || jsonb_build_object('ok', true, 'kind', p_kind);
end;
$$;

revoke all on function public.tk_gpx_status() from public, anon;
revoke all on function public.tk_gpx_record(text, text) from public, anon;
grant execute on function public.tk_gpx_status() to authenticated;
grant execute on function public.tk_gpx_record(text, text) to authenticated;
