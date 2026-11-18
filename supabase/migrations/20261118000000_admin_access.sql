-- Administrators with separate Shop / People rights and personal passwords.
--
-- Passwords and session tokens exist in plain text only in the moment they are
-- handed out; the database keeps SHA-256 hashes. Both are long random values,
-- so a fast hash is enough. Neither table is reachable through the anon key:
-- the browser only calls the functions granted at the end of this file.
--
-- After running this migration, get the super administrator's password once
-- in the SQL editor:
--   select public.admin_bootstrap_password();

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_access (
  phone text primary key,
  is_super boolean not null default false,
  can_shop boolean not null default false,
  can_people boolean not null default false,
  password_hash text unique,
  password_set_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_access_phone_format_check check (phone ~ '^[+]380[0-9]{9}$')
);

create table if not exists public.admin_sessions (
  token_hash text primary key,
  phone text not null references public.admin_access (phone) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists admin_sessions_phone_idx on public.admin_sessions (phone);
create index if not exists admin_sessions_expires_at_idx on public.admin_sessions (expires_at);

alter table public.admin_access enable row level security;
alter table public.admin_sessions enable row level security;
revoke all on public.admin_access, public.admin_sessions from public, anon, authenticated;

insert into public.admin_access (phone, is_super, can_shop, can_people)
values ('+380501026527', true, true, true)
on conflict (phone) do update
set is_super = true, can_shop = true, can_people = true, updated_at = now();

-- ─── Internal helpers (not callable from the browser) ──────────────────────

create or replace function public.admin_hash(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_value, 'UTF8'), 'sha256'), 'hex');
$$;

-- 16 characters of a-z0-9, about 82 bits. Bytes above 251 are skipped so every
-- character stays equally likely.
create or replace function public.admin_generate_password()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'abcdefghijklmnopqrstuvwxyz0123456789';
  result text := '';
  bytes bytea;
  value int;
  i int;
begin
  while length(result) < 16 loop
    bytes := extensions.gen_random_bytes(32);
    for i in 0 .. 31 loop
      value := get_byte(bytes, i);
      if value < 252 and length(result) < 16 then
        result := result || substr(alphabet, value % 36 + 1, 1);
      end if;
    end loop;
  end loop;
  return result;
end;
$$;

create or replace function public.admin_by_token(p_token text)
returns public.admin_access
language sql
stable
security definer
set search_path = ''
as $$
  select access.*
  from public.admin_sessions session
  join public.admin_access access on access.phone = session.phone
  where session.token_hash = public.admin_hash(coalesce(p_token, ''))
    and session.expires_at > now();
$$;

create or replace function public.admin_require_super(p_token text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce((public.admin_by_token(p_token)).is_super, false) then
    raise exception 'admin_forbidden' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.admin_rights_json(p_admin public.admin_access)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'phone', p_admin.phone,
    'isSuper', p_admin.is_super,
    'canShop', p_admin.is_super or p_admin.can_shop,
    'canPeople', p_admin.is_super or p_admin.can_people
  );
$$;

-- ─── Super administrator's password (SQL editor only) ──────────────────────

create or replace function public.admin_bootstrap_password()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  password text := public.admin_generate_password();
begin
  update public.admin_access
  set password_hash = public.admin_hash(password), password_set_at = now(), updated_at = now()
  where is_super;
  delete from public.admin_sessions
  where phone in (select phone from public.admin_access where is_super);
  return password;
end;
$$;

-- ─── Sign-in ───────────────────────────────────────────────────────────────

create or replace function public.admin_login(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin public.admin_access;
  token text;
begin
  select * into admin
  from public.admin_access
  where password_hash = public.admin_hash(lower(trim(coalesce(p_password, ''))));

  if admin.phone is null then
    perform pg_sleep(0.3);
    return null;
  end if;

  delete from public.admin_sessions where expires_at <= now();
  token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.admin_sessions (token_hash, phone, expires_at)
  values (public.admin_hash(token), admin.phone, now() + interval '30 days');

  return public.admin_rights_json(admin) || jsonb_build_object('token', token);
end;
$$;

-- Rights are read on every call, so switching one off applies at once.
create or replace function public.admin_session(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  admin public.admin_access := public.admin_by_token(p_token);
begin
  if admin.phone is null then
    return null;
  end if;
  return public.admin_rights_json(admin);
end;
$$;

create or replace function public.admin_logout(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.admin_sessions
  where token_hash = public.admin_hash(coalesce(p_token, ''));
$$;

-- Lets the shop offer the password prompt to this phone. Reveals nothing beyond
-- what the public admin list in app_settings already did.
create or replace function public.admin_has_access(p_phone text, p_area text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select is_super or case p_area when 'shop' then can_shop when 'people' then can_people else false end
    from public.admin_access
    where phone = p_phone and password_hash is not null
  ), false);
$$;

-- ─── Management (super administrator) ──────────────────────────────────────

create or replace function public.admin_list(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.admin_require_super(p_token);
  return coalesce((
    select jsonb_agg(
      public.admin_rights_json(access) || jsonb_build_object(
        'hasPassword', access.password_hash is not null,
        'passwordSetAt', access.password_set_at
      )
      order by access.is_super desc, access.created_at
    )
    from public.admin_access access
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_set_access(
  p_token text,
  p_phone text,
  p_can_shop boolean,
  p_can_people boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.admin_require_super(p_token);
  if coalesce(p_phone, '') !~ '^[+]380[0-9]{9}$' then
    raise exception 'admin_bad_phone' using errcode = '22023';
  end if;
  if exists (select 1 from public.admin_access where phone = p_phone and is_super) then
    raise exception 'admin_super_locked' using errcode = '42501';
  end if;

  insert into public.admin_access (phone, can_shop, can_people)
  values (p_phone, coalesce(p_can_shop, false), coalesce(p_can_people, false))
  on conflict (phone) do update
  set can_shop = excluded.can_shop, can_people = excluded.can_people, updated_at = now();

  -- A shop administrator has to get past the shop's own phone gate. A blocked
  -- account stays blocked.
  if p_can_shop then
    insert into public.catalog_users (phone, last_name, is_approved)
    values (p_phone, 'Адміністратор', true)
    on conflict (phone) do update
    set is_approved = true
    where not public.catalog_users.is_blocked;
  end if;
end;
$$;

-- Returns the new password once. Earlier sign-ins of this person stop working.
create or replace function public.admin_new_password(p_token text, p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  password text := public.admin_generate_password();
begin
  perform public.admin_require_super(p_token);
  update public.admin_access
  set password_hash = public.admin_hash(password), password_set_at = now(), updated_at = now()
  where phone = p_phone and not is_super;
  if not found then
    raise exception 'admin_not_found' using errcode = 'P0002';
  end if;
  delete from public.admin_sessions where phone = p_phone;
  return password;
end;
$$;

create or replace function public.admin_remove(p_token text, p_phone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.admin_require_super(p_token);
  delete from public.admin_access where phone = p_phone and not is_super;
end;
$$;

-- ─── People: the company structure is now written only through this ────────

create or replace function public.save_company_structure(p_token text, p_doc jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin public.admin_access := public.admin_by_token(p_token);
begin
  if not coalesce(admin.is_super or admin.can_people, false) then
    raise exception 'admin_forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_doc -> 'nodes') is distinct from 'array' then
    raise exception 'admin_bad_document' using errcode = '22023';
  end if;
  insert into public.app_settings (key, value)
  values ('company_structure', p_doc)
  on conflict (key) do update set value = excluded.value;
end;
$$;

drop policy if exists "Company structure is publicly insertable" on public.app_settings;
drop policy if exists "Company structure is publicly updatable" on public.app_settings;

-- ─── Who may call what ─────────────────────────────────────────────────────

revoke all on function public.admin_hash(text) from public, anon, authenticated;
revoke all on function public.admin_generate_password() from public, anon, authenticated;
revoke all on function public.admin_by_token(text) from public, anon, authenticated;
revoke all on function public.admin_require_super(text) from public, anon, authenticated;
revoke all on function public.admin_rights_json(public.admin_access) from public, anon, authenticated;
revoke all on function public.admin_bootstrap_password() from public, anon, authenticated;

revoke all on function public.admin_login(text) from public;
revoke all on function public.admin_session(text) from public;
revoke all on function public.admin_logout(text) from public;
revoke all on function public.admin_has_access(text, text) from public;
revoke all on function public.admin_list(text) from public;
revoke all on function public.admin_set_access(text, text, boolean, boolean) from public;
revoke all on function public.admin_new_password(text, text) from public;
revoke all on function public.admin_remove(text, text) from public;
revoke all on function public.save_company_structure(text, jsonb) from public;

grant execute on function public.admin_login(text) to anon, authenticated;
grant execute on function public.admin_session(text) to anon, authenticated;
grant execute on function public.admin_logout(text) to anon, authenticated;
grant execute on function public.admin_has_access(text, text) to anon, authenticated;
grant execute on function public.admin_list(text) to anon, authenticated;
grant execute on function public.admin_set_access(text, text, boolean, boolean) to anon, authenticated;
grant execute on function public.admin_new_password(text, text) to anon, authenticated;
grant execute on function public.admin_remove(text, text) to anon, authenticated;
grant execute on function public.save_company_structure(text, jsonb) to anon, authenticated;
