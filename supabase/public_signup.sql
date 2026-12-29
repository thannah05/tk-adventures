-- TK Adventure Co.: public sign-up creates a normal Research account.
-- Master and club roles stay under the existing approval / master-admin flow.
-- Apply after schema.sql and account_types.sql. Safe to run more than once.

create or replace function public.tk_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, display_name, account_type)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'username', ''), split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1)),
    'individual'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
