-- TK Adventure Co.: V2 Phase 3 account types. Idempotent.
-- Adds public.profiles.account_type: 'individual' (research individual, the default),
-- 'club' (club/company account) or 'master' (site owner, full access).
-- Signed-in users can never change an account type directly; the master account changes
-- types through public.tk_set_account_type(). The SQL editor / service role can too.

-- ---------------------------------------------------------------- account_type on profiles
alter table public.profiles add column if not exists account_type text not null default 'individual';
do $$ begin
  alter table public.profiles add constraint profiles_account_type_check
    check (account_type in ('individual', 'club', 'master'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- is the caller the master account?
create or replace function public.tk_is_master()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = (select auth.uid())
       and p.account_type = 'master'
  );
$$;
revoke all on function public.tk_is_master() from public, anon;
grant execute on function public.tk_is_master() to authenticated, service_role;

-- ---------------------------------------------------------------- guard: account_type changes
-- Mirrors tk_profiles_guard_tier, but raises an error instead of silently reverting.
-- API requests (authenticated / anon) may not change account_type unless the caller is master.
-- Requests without a signed-in user (SQL editor as postgres, service role) are allowed.
-- Master changes made through the API should go through tk_set_account_type(), which also
-- protects the last master account.
create or replace function public.tk_profiles_guard_account_type()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (select auth.uid()) is not null
     and not public.tk_is_master() then
    if tg_op = 'INSERT' then
      if new.account_type is distinct from 'individual' then
        raise exception 'Only the master account can set an account type.' using errcode = '42501';
      end if;
    elsif new.account_type is distinct from old.account_type then
      raise exception 'Only the master account can change an account type.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tk_profiles_guard_account_type() from public, anon, authenticated;

drop trigger if exists profiles_guard_account_type on public.profiles;
create trigger profiles_guard_account_type before insert or update on public.profiles
  for each row execute function public.tk_profiles_guard_account_type();

-- ---------------------------------------------------------------- RPC: master sets an account type
create or replace function public.tk_set_account_type(target_user_id uuid, new_account_type text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cur text;
  masters int;
begin
  if not public.tk_is_master() then
    raise exception 'Only the master account can change account types.' using errcode = '42501';
  end if;
  if new_account_type is null or new_account_type not in ('individual', 'club', 'master') then
    raise exception 'Account type must be individual, club or master.' using errcode = '22023';
  end if;

  -- Serialize master changes so two demotions cannot race past the last-master check.
  perform pg_advisory_xact_lock(hashtextextended('tk_account_type_master', 11));

  select account_type into cur from public.profiles where id = target_user_id for update;
  if not found then
    raise exception 'No profile found for that user.' using errcode = 'P0002';
  end if;

  if cur = 'master' and new_account_type <> 'master' then
    select count(*) into masters from public.profiles where account_type = 'master';
    if masters <= 1 then
      raise exception 'Cannot demote the last master account.' using errcode = '42501';
    end if;
  end if;

  update public.profiles set account_type = new_account_type where id = target_user_id;
  return jsonb_build_object('id', target_user_id, 'account_type', new_account_type);
end;
$$;
revoke all on function public.tk_set_account_type(uuid, text) from public, anon;
grant execute on function public.tk_set_account_type(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------- promote the owner
-- tylerjeep (Tyler Jeep, the only 'pro' test account) is Tyler's account.
update public.profiles p
   set account_type = 'master'
  from auth.users u
 where u.id = p.id
   and u.email = 'tylerjeep@tkadventures.test'
   and p.username = 'tylerjeep'
   and p.account_type <> 'master';
