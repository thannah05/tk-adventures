-- TK Adventure Co.: user-submitted map pin suggestions with master approval.
-- Apply after custom_places.sql, account_types.sql, and club_join_notify.sql.
-- Safe to run more than once.
--
-- * public.place_suggestions: signed-in users submit pending pins. Anon/public
--   never see this table. Submitters read only their own rows. Master reads,
--   updates, and deletes all rows.
-- * Approving a suggestion inserts a published public.custom_places pin.
-- * Rate limits: 5 pending per user, 8 submissions per rolling 24 hours.
-- * US-only coordinates, same bounds as custom_places.
-- * Approve/reject writes an in-site notification for the submitter.

-- ---------------------------------------------------------------- extra custom place kinds
-- Trail hazard/closure and Other reuse the existing overlay categories.
alter table public.custom_places drop constraint if exists custom_places_kind;
alter table public.custom_places add constraint custom_places_kind check (kind in (
  'campground', 'dispersed', 'rv',
  'ohv_park', 'ohv_trail', 'boh',
  'emergency', 'mustsee', 'hiking',
  'hazard', 'other'
));

create or replace function public.custom_places_set_derived()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.cell_x := floor(new.lon / 0.25);
  new.cell_y := floor(new.lat / 0.25);
  new.updated_at := now();
  if new.kind = 'campground' then
    new.category := 'camp'; new.camp_kind := 'camp'; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Campground');
  elsif new.kind = 'dispersed' then
    new.category := 'camp'; new.camp_kind := 'dispersed'; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Dispersed camping');
  elsif new.kind = 'rv' then
    new.category := 'camp'; new.camp_kind := 'rv'; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'RV park');
  elsif new.kind = 'ohv_park' then
    new.category := 'ohv'; new.camp_kind := null; new.ohv_kind := 'park'; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Off-Road Park');
  elsif new.kind = 'ohv_trail' then
    new.category := 'ohv'; new.camp_kind := null; new.ohv_kind := 'trail'; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Off-road trail');
  elsif new.kind = 'boh' then
    new.category := 'ohv'; new.camp_kind := null; new.ohv_kind := 'trail'; new.place_kind := 'boh';
    new.subtype := coalesce(nullif(new.subtype, ''), 'Jeep Badge of Honor');
  elsif new.kind = 'emergency' then
    new.category := 'emergency'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Emergency services');
  elsif new.kind = 'mustsee' then
    new.category := 'mustsee'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Must-see site');
  elsif new.kind = 'hiking' then
    new.category := 'hiking'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Hiking trail');
  elsif new.kind = 'hazard' then
    new.category := 'emergency'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Trail hazard / closure');
  elsif new.kind = 'other' then
    new.category := 'mustsee'; new.camp_kind := null; new.ohv_kind := null; new.place_kind := null;
    new.subtype := coalesce(nullif(new.subtype, ''), 'Other');
  end if;
  if tg_op = 'INSERT' and new.created_by is null then
    new.created_by := (select auth.uid());
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- suggestions table
create table if not exists public.place_suggestions (
  id                   uuid primary key default gen_random_uuid(),
  submitted_by         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  submitter_username   text,
  name                 text not null,
  kind                 text not null,
  note                 text,
  url                  text,
  lat                  double precision not null,
  lon                  double precision not null,
  cell_x               integer not null,
  cell_y               integer not null,
  status               text not null default 'pending',
  review_note          text,
  reviewed_by          uuid references auth.users (id) on delete set null,
  reviewed_at          timestamptz,
  published_place_id   uuid references public.custom_places (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint place_suggestions_name_len check (char_length(name) between 1 and 120),
  constraint place_suggestions_kind check (kind in (
    'campground', 'dispersed', 'rv',
    'ohv_park', 'ohv_trail', 'boh',
    'emergency', 'mustsee', 'hiking',
    'hazard', 'other'
  )),
  constraint place_suggestions_note_len check (note is null or char_length(note) <= 500),
  constraint place_suggestions_url check (
    url is null or (char_length(url) <= 500 and url ~* '^https?://')
  ),
  constraint place_suggestions_username_len check (
    submitter_username is null or char_length(submitter_username) <= 60
  ),
  constraint place_suggestions_review_note_len check (
    review_note is null or char_length(review_note) <= 500
  ),
  constraint place_suggestions_status check (status in ('pending', 'approved', 'rejected')),
  constraint place_suggestions_lat check (lat between 17.5 and 72.5),
  constraint place_suggestions_lon check (lon between -180 and -64.5),
  constraint place_suggestions_cell check (
    cell_x between -720 and -261 and cell_y between 72 and 287
  )
);

comment on table public.place_suggestions is
  'User-submitted US map pin suggestions. Hidden until master approval. Submitters see only their own rows.';

create index if not exists place_suggestions_submitted_by_idx
  on public.place_suggestions (submitted_by, created_at desc);
create index if not exists place_suggestions_pending_idx
  on public.place_suggestions (created_at desc)
  where status = 'pending';
create index if not exists place_suggestions_reviewed_by_idx
  on public.place_suggestions (reviewed_by);
create index if not exists place_suggestions_published_place_idx
  on public.place_suggestions (published_place_id);

-- ---------------------------------------------------------------- insert / update guards
create or replace function public.place_suggestions_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_pending integer;
  v_day integer;
  v_username text;
begin
  new.cell_x := floor(new.lon / 0.25);
  new.cell_y := floor(new.lat / 0.25);
  new.updated_at := now();
  new.name := btrim(new.name);
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.url := nullif(btrim(coalesce(new.url, '')), '');
  new.review_note := nullif(btrim(coalesce(new.review_note, '')), '');

  if tg_op = 'INSERT' then
    if v_uid is null then
      raise exception 'Sign in to suggest a pin' using errcode = '42501';
    end if;
    new.submitted_by := v_uid;
    new.status := 'pending';
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.published_place_id := null;

    perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 42));

    select count(*) into v_pending
      from public.place_suggestions s
     where s.submitted_by = v_uid
       and s.status = 'pending';
    if v_pending >= 5 then
      raise exception 'You already have 5 pin suggestions waiting for review.' using errcode = 'P0001';
    end if;

    select count(*) into v_day
      from public.place_suggestions s
     where s.submitted_by = v_uid
       and s.created_at > (now() - interval '24 hours');
    if v_day >= 8 then
      raise exception 'You can send 8 pin suggestions per day. Try again tomorrow.' using errcode = 'P0001';
    end if;

    select p.username into v_username
      from public.profiles p
     where p.id = v_uid;
    new.submitter_username := nullif(btrim(coalesce(v_username, '')), '');
  elsif tg_op = 'UPDATE' then
    new.submitted_by := old.submitted_by;
    new.submitter_username := old.submitter_username;
    new.created_at := old.created_at;
    if not (select public.tk_is_master()) then
      raise exception 'Only the master account can review pin suggestions.' using errcode = '42501';
    end if;
    if old.status is distinct from 'pending' and new.status is distinct from old.status then
      raise exception 'That suggestion has already been reviewed.' using errcode = 'P0001';
    end if;
    if new.status in ('approved', 'rejected') and new.reviewed_at is null then
      new.reviewed_by := v_uid;
      new.reviewed_at := now();
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists place_suggestions_before_write on public.place_suggestions;
create trigger place_suggestions_before_write
  before insert or update on public.place_suggestions
  for each row execute function public.place_suggestions_before_write();

-- ---------------------------------------------------------------- RLS
alter table public.place_suggestions enable row level security;

revoke all on table public.place_suggestions from public, anon, authenticated;
grant select, insert on table public.place_suggestions to authenticated;
grant update, delete on table public.place_suggestions to authenticated;
grant all on table public.place_suggestions to service_role;

drop policy if exists place_suggestions_select_own_or_master on public.place_suggestions;
create policy place_suggestions_select_own_or_master on public.place_suggestions
  for select to authenticated
  using (
    submitted_by = (select auth.uid())
    or (select public.tk_is_master())
  );

drop policy if exists place_suggestions_insert_own_pending on public.place_suggestions;
create policy place_suggestions_insert_own_pending on public.place_suggestions
  for insert to authenticated
  with check (
    submitted_by = (select auth.uid())
    and status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and published_place_id is null
    and review_note is null
  );

drop policy if exists place_suggestions_master_update on public.place_suggestions;
create policy place_suggestions_master_update on public.place_suggestions
  for update to authenticated
  using ((select public.tk_is_master()))
  with check ((select public.tk_is_master()));

drop policy if exists place_suggestions_master_delete on public.place_suggestions;
create policy place_suggestions_master_delete on public.place_suggestions
  for delete to authenticated
  using ((select public.tk_is_master()));

-- ---------------------------------------------------------------- notifications kinds
alter table public.notifications drop constraint if exists notifications_kind;
alter table public.notifications add constraint notifications_kind check (kind in (
  'activity_published', 'activity_updated',
  'place_suggestion_approved', 'place_suggestion_rejected'
));

create or replace function public.tk_notify_place_suggestion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_body text;
begin
  if new.submitted_by is null then
    return new;
  end if;
  if new.status = 'approved' and old.status is distinct from 'approved' then
    v_title := left('Pin approved: ' || new.name, 200);
    v_body := 'Your suggested pin is now on the public map.';
  elsif new.status = 'rejected' and old.status is distinct from 'rejected' then
    v_title := left('Pin not added: ' || new.name, 200);
    v_body := coalesce(new.review_note, 'Your suggested pin was not added to the map.');
  else
    return new;
  end if;

  insert into public.notifications (user_id, kind, title, body)
  values (
    new.submitted_by,
    case when new.status = 'approved' then 'place_suggestion_approved' else 'place_suggestion_rejected' end,
    v_title,
    left(v_body, 500)
  );
  return new;
end;
$$;

revoke all on function public.tk_notify_place_suggestion() from public, anon, authenticated;

drop trigger if exists tk_notify_place_suggestion on public.place_suggestions;
create trigger tk_notify_place_suggestion
  after update on public.place_suggestions
  for each row execute function public.tk_notify_place_suggestion();

-- ---------------------------------------------------------------- master review RPCs
create or replace function public.tk_approve_place_suggestion(
  p_id uuid,
  p_name text default null,
  p_kind text default null,
  p_lat double precision default null,
  p_lon double precision default null,
  p_note text default null,
  p_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.place_suggestions%rowtype;
  v_name text;
  v_kind text;
  v_lat double precision;
  v_lon double precision;
  v_note text;
  v_url text;
  v_place uuid;
begin
  if not (select public.tk_is_master()) then
    raise exception 'Only the master account can approve pin suggestions.' using errcode = '42501';
  end if;

  select * into s from public.place_suggestions where id = p_id for update;
  if not found then
    raise exception 'That suggestion was not found.' using errcode = 'P0002';
  end if;
  if s.status is distinct from 'pending' then
    raise exception 'That suggestion has already been reviewed.' using errcode = 'P0001';
  end if;

  v_name := btrim(coalesce(nullif(p_name, ''), s.name));
  v_kind := coalesce(nullif(p_kind, ''), s.kind);
  v_lat := coalesce(p_lat, s.lat);
  v_lon := coalesce(p_lon, s.lon);
  v_note := nullif(btrim(coalesce(p_note, s.note, '')), '');
  v_url := nullif(btrim(coalesce(p_url, s.url, '')), '');

  insert into public.custom_places (
    name, kind, category, lat, lon, cell_x, cell_y, description, url, published, created_by
  ) values (
    v_name, v_kind, 'mustsee', v_lat, v_lon,
    floor(v_lon / 0.25), floor(v_lat / 0.25),
    v_note, v_url, true, s.submitted_by
  )
  returning id into v_place;

  update public.place_suggestions
     set name = v_name,
         kind = v_kind,
         lat = v_lat,
         lon = v_lon,
         note = v_note,
         url = v_url,
         status = 'approved',
         published_place_id = v_place,
         reviewed_by = (select auth.uid()),
         reviewed_at = now()
   where id = p_id;

  return jsonb_build_object('id', p_id, 'status', 'approved', 'place_id', v_place);
end;
$$;

create or replace function public.tk_reject_place_suggestion(
  p_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.place_suggestions%rowtype;
begin
  if not (select public.tk_is_master()) then
    raise exception 'Only the master account can reject pin suggestions.' using errcode = '42501';
  end if;

  select * into s from public.place_suggestions where id = p_id for update;
  if not found then
    raise exception 'That suggestion was not found.' using errcode = 'P0002';
  end if;
  if s.status is distinct from 'pending' then
    raise exception 'That suggestion has already been reviewed.' using errcode = 'P0001';
  end if;

  update public.place_suggestions
     set status = 'rejected',
         review_note = nullif(btrim(coalesce(p_reason, '')), ''),
         reviewed_by = (select auth.uid()),
         reviewed_at = now()
   where id = p_id;

  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

revoke all on function public.tk_approve_place_suggestion(uuid, text, text, double precision, double precision, text, text) from public, anon;
revoke all on function public.tk_reject_place_suggestion(uuid, text) from public, anon;
grant execute on function public.tk_approve_place_suggestion(uuid, text, text, double precision, double precision, text, text) to authenticated, service_role;
grant execute on function public.tk_reject_place_suggestion(uuid, text) to authenticated, service_role;
