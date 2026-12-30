-- TK Adventure Co.: privacy-friendly visitor and event counts.
-- Apply after schema.sql and account_types.sql. Safe to run more than once.
-- Do not apply from the app. Paste into the SQL editor after Tyler approves.
--
-- What is stored
--   Daily aggregates only: UTC day, page path, page views, unique visitors,
--   and named event totals. No cookies, IP addresses, user agents, raw visitor
--   IDs, or fingerprints.
--
-- Who can do what
--   anon / authenticated: EXECUTE the increment RPCs only. No table access.
--   master account: read stats through tk_admin_visitor_stats (and SELECT
--   under RLS). Everyone else is denied.
--
-- Unique visitors
--   The browser keeps a random ID in localStorage and sends only a once-per-day
--   boolean. The raw ID never leaves the device and is never stored here.

-- ---------------------------------------------------------------- tables
create table if not exists public.tk_visitor_daily (
  day              date not null,
  path             text not null,
  page_views       bigint not null default 0,
  unique_visitors  bigint not null default 0,
  primary key (day, path),
  constraint tk_visitor_daily_path_len check (char_length(path) between 1 and 80),
  constraint tk_visitor_daily_counts check (
    page_views >= 0 and unique_visitors >= 0 and unique_visitors <= page_views
  )
);

create table if not exists public.tk_event_daily (
  day          date not null,
  event        text not null,
  event_count  bigint not null default 0,
  primary key (day, event),
  constraint tk_event_daily_event_len check (char_length(event) between 1 and 40),
  constraint tk_event_daily_count check (event_count >= 0)
);

-- Coarse global throttle. One row per UTC minute, no client identity.
create table if not exists public.tk_stats_rate (
  bucket  timestamptz primary key,
  hits    integer not null default 0,
  constraint tk_stats_rate_hits check (hits >= 0)
);

create index if not exists tk_visitor_daily_day_idx on public.tk_visitor_daily (day desc);
create index if not exists tk_event_daily_day_idx on public.tk_event_daily (day desc);

alter table public.tk_visitor_daily enable row level security;
alter table public.tk_event_daily enable row level security;
alter table public.tk_stats_rate enable row level security;

revoke all on public.tk_visitor_daily from public, anon, authenticated;
revoke all on public.tk_event_daily from public, anon, authenticated;
revoke all on public.tk_stats_rate from public, anon, authenticated;

grant select on public.tk_visitor_daily to authenticated;
grant select on public.tk_event_daily to authenticated;

drop policy if exists "tk_visitor_daily_select_master" on public.tk_visitor_daily;
create policy "tk_visitor_daily_select_master" on public.tk_visitor_daily
  for select to authenticated
  using ((select public.tk_is_master()));

drop policy if exists "tk_event_daily_select_master" on public.tk_event_daily;
create policy "tk_event_daily_select_master" on public.tk_event_daily
  for select to authenticated
  using ((select public.tk_is_master()));

-- No policies on tk_stats_rate: only SECURITY DEFINER functions touch it.

-- ---------------------------------------------------------------- helpers
create or replace function public.tk_stats_utc_day()
returns date
language sql
stable
set search_path = public, pg_temp
as $$
  select (timezone('utc', now()))::date;
$$;
revoke all on function public.tk_stats_utc_day() from public, anon, authenticated;

create or replace function public.tk_stats_normalize_path(p_path text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  s text;
begin
  s := lower(trim(both from coalesce(p_path, '')));
  if s = '' then
    return null;
  end if;
  -- Drop query / hash if a caller sent a full URL path by mistake.
  s := split_part(split_part(s, '?', 1), '#', 1);
  if char_length(s) > 80 then
    return null;
  end if;
  if s !~ '^/[a-z0-9._/-]*$' then
    return null;
  end if;
  if s in ('/', '/index.html', '/tk-adventures', '/tk-adventures/', '/tk-adventures/index.html') then
    return '/';
  end if;
  if s in ('/privacy.html', '/tk-adventures/privacy.html') then
    return '/privacy.html';
  end if;
  if s in ('/terms.html', '/tk-adventures/terms.html') then
    return '/terms.html';
  end if;
  if s in ('/404.html', '/tk-adventures/404.html') then
    return '/404.html';
  end if;
  return null;
end;
$$;
revoke all on function public.tk_stats_normalize_path(text) from public, anon, authenticated;

create or replace function public.tk_stats_allow_event(p_event text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p_event in ('signup', 'saved_area', 'rating', 'offline_save', 'gpx_export');
$$;
revoke all on function public.tk_stats_allow_event(text) from public, anon, authenticated;

-- Returns true when this call may increment. Caps the whole site at 400 hits
-- per UTC minute so a flood cannot grow the tables without bound. No IP or
-- visitor key is stored.
create or replace function public.tk_stats_take_slot()
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  b timestamptz;
  n integer;
begin
  b := date_trunc('minute', timezone('utc', now()));
  insert into public.tk_stats_rate (bucket, hits)
  values (b, 1)
  on conflict (bucket) do update
    set hits = public.tk_stats_rate.hits + 1
    where public.tk_stats_rate.hits < 400
  returning hits into n;

  delete from public.tk_stats_rate
   where bucket < b - interval '2 hours';

  return n is not null;
end;
$$;
revoke all on function public.tk_stats_take_slot() from public, anon, authenticated;

-- ---------------------------------------------------------------- increment RPCs (anon + signed-in)
create or replace function public.tk_record_visit(
  p_path text,
  p_new_visitor boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_path text;
  v_day date;
  v_new boolean;
begin
  v_path := public.tk_stats_normalize_path(p_path);
  if v_path is null then
    raise exception 'Invalid path' using errcode = '22023';
  end if;

  -- Each call may add at most one page view and one unique visitor.
  v_new := coalesce(p_new_visitor, false);
  v_day := public.tk_stats_utc_day();

  if not public.tk_stats_take_slot() then
    return jsonb_build_object('ok', true, 'counted', false, 'reason', 'rate_limited');
  end if;

  insert into public.tk_visitor_daily (day, path, page_views, unique_visitors)
  values (v_day, v_path, 1, case when v_new then 1 else 0 end)
  on conflict (day, path) do update
    set page_views = public.tk_visitor_daily.page_views + 1,
        unique_visitors = public.tk_visitor_daily.unique_visitors
          + case
              when v_new and public.tk_visitor_daily.unique_visitors < public.tk_visitor_daily.page_views + 1
              then 1 else 0
            end
    where public.tk_visitor_daily.page_views < 1000000;

  return jsonb_build_object('ok', true, 'counted', true, 'path', v_path, 'day', v_day);
end;
$$;
revoke all on function public.tk_record_visit(text, boolean) from public;
grant execute on function public.tk_record_visit(text, boolean) to anon, authenticated, service_role;

create or replace function public.tk_record_event(p_event text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_event text;
  v_day date;
begin
  v_event := lower(trim(both from coalesce(p_event, '')));
  if not public.tk_stats_allow_event(v_event) then
    raise exception 'Invalid event' using errcode = '22023';
  end if;

  v_day := public.tk_stats_utc_day();

  if not public.tk_stats_take_slot() then
    return jsonb_build_object('ok', true, 'counted', false, 'reason', 'rate_limited');
  end if;

  insert into public.tk_event_daily (day, event, event_count)
  values (v_day, v_event, 1)
  on conflict (day, event) do update
    set event_count = public.tk_event_daily.event_count + 1
    where public.tk_event_daily.event_count < 1000000;

  return jsonb_build_object('ok', true, 'counted', true, 'event', v_event, 'day', v_day);
end;
$$;
revoke all on function public.tk_record_event(text) from public;
grant execute on function public.tk_record_event(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- master read RPC
create or replace function public.tk_admin_visitor_stats(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer;
  v_today date;
  v_from date;
  v_from7 date;
  v_from30 date;
begin
  if not public.tk_is_master() then
    raise exception 'Forbidden: master account required' using errcode = '42501';
  end if;

  v_days := coalesce(p_days, 30);
  if v_days < 1 then v_days := 1; end if;
  if v_days > 90 then v_days := 90; end if;

  v_today := public.tk_stats_utc_day();
  v_from := v_today - (v_days - 1);
  v_from7 := v_today - 6;
  v_from30 := v_today - 29;

  return jsonb_build_object(
    'today', v_today,
    'days', v_days,
    'totals', jsonb_build_object(
      'page_views', coalesce((select sum(page_views) from public.tk_visitor_daily), 0),
      'unique_visitors', coalesce((select sum(unique_visitors) from public.tk_visitor_daily), 0),
      'events', coalesce((select sum(event_count) from public.tk_event_daily), 0)
    ),
    'last_7', jsonb_build_object(
      'page_views', coalesce((select sum(page_views) from public.tk_visitor_daily where day >= v_from7), 0),
      'unique_visitors', coalesce((select sum(unique_visitors) from public.tk_visitor_daily where day >= v_from7), 0),
      'events', coalesce((select sum(event_count) from public.tk_event_daily where day >= v_from7), 0)
    ),
    'last_30', jsonb_build_object(
      'page_views', coalesce((select sum(page_views) from public.tk_visitor_daily where day >= v_from30), 0),
      'unique_visitors', coalesce((select sum(unique_visitors) from public.tk_visitor_daily where day >= v_from30), 0),
      'events', coalesce((select sum(event_count) from public.tk_event_daily where day >= v_from30), 0)
    ),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'page_views', coalesce(v.page_views, 0),
        'unique_visitors', coalesce(v.unique_visitors, 0),
        'events', coalesce(e.event_count, 0)
      ) order by d.day)
      from generate_series(v_from, v_today, interval '1 day') as g(day)
      cross join lateral (select g.day::date as day) d
      left join (
        select day, sum(page_views) as page_views, sum(unique_visitors) as unique_visitors
          from public.tk_visitor_daily
         where day >= v_from
         group by day
      ) v on v.day = d.day
      left join (
        select day, sum(event_count) as event_count
          from public.tk_event_daily
         where day >= v_from
         group by day
      ) e on e.day = d.day
    ), '[]'::jsonb),
    'top_pages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'path', t.path,
        'page_views', t.page_views,
        'unique_visitors', t.unique_visitors
      ) order by t.page_views desc, t.path)
      from (
        select path, sum(page_views) as page_views, sum(unique_visitors) as unique_visitors
          from public.tk_visitor_daily
         where day >= v_from
         group by path
         order by sum(page_views) desc, path
         limit 10
      ) t
    ), '[]'::jsonb),
    'top_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'event', t.event,
        'event_count', t.event_count
      ) order by t.event_count desc, t.event)
      from (
        select event, sum(event_count) as event_count
          from public.tk_event_daily
         where day >= v_from
         group by event
         order by sum(event_count) desc, event
         limit 10
      ) t
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.tk_admin_visitor_stats(integer) from public, anon;
grant execute on function public.tk_admin_visitor_stats(integer) to authenticated, service_role;
