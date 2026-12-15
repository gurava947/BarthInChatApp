-- Phone accounts have no email. The profile row gets "<digits>@phone.invalid", the same form the app uses,
-- so the not-null email column no longer refuses a phone sign-up.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := coalesce(nullif(new.email, ''), regexp_replace(coalesce(new.phone, ''), '\D', '', 'g') || '@phone.invalid');
begin
  insert into public.profiles (id, email, name)
  values (
    new.id,
    addr,
    coalesce(
      nullif(left(trim(new.raw_user_meta_data ->> 'name'), 60), ''),
      case when new.email is null or new.email = '' then 'User ' || right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 4)
           else left(split_part(new.email, '@', 1), 60) end
    )
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;
