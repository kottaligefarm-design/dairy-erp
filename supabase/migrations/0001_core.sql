-- 0001_core.sql
-- Tenancy, roles/permissions, profiles, code counters, audit log, helpers.
-- Every business table carries farm_id so multiple farms can be hosted later.

-- gen_random_uuid() is built in (PostgreSQL 13+), no extension needed.

-- ---------------------------------------------------------------- farms
create table farms (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  address       text,
  timezone      text not null default 'Asia/Kolkata',
  currency      text not null default 'INR',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

-- ---------------------------------------------------------------- roles / permissions
create table permissions (
  key         text primary key,
  description text not null
);

create table roles (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references farms(id),
  code        text not null,                  -- owner | manager | worker | accountant | custom
  name        text not null,
  is_system   boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (farm_id, code)
);

create table role_permissions (
  role_id        uuid not null references roles(id) on delete cascade,
  permission_key text not null references permissions(key),
  primary key (role_id, permission_key)
);

-- ---------------------------------------------------------------- users (profiles)
-- id equals auth.users.id (Supabase Auth). No FK to auth.users here so the
-- schema can also be tested on plain PostgreSQL; the app layer creates both.
create table profiles (
  id            uuid primary key,
  farm_id       uuid not null references farms(id),
  role_id       uuid not null references roles(id),
  full_name     text not null,
  phone         text,
  whatsapp_no   text,
  language      text not null default 'kn' check (language in ('kn','en')),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index profiles_farm_idx on profiles(farm_id);

-- ---------------------------------------------------------------- helpers
create or replace function auth_uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- On Supabase, auth.uid() exists; auth_uid() above is a portable fallback.
create or replace function current_user_id() returns uuid
language plpgsql stable as $$
declare v uuid;
begin
  begin
    execute 'select auth.uid()' into v;
  exception when others then
    v := auth_uid();
  end;
  return coalesce(v, auth_uid());
end $$;

create or replace function auth_farm_id() returns uuid
language sql stable security definer set search_path = public as $$
  select farm_id from profiles
  where id = current_user_id() and is_active and deleted_at is null
$$;

create or replace function has_perm(perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from profiles p
    join role_permissions rp on rp.role_id = p.role_id
    where p.id = current_user_id()
      and p.is_active and p.deleted_at is null
      and rp.permission_key = perm
  )
$$;

create or replace function touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- code counters (COW-001 ...)
create table code_counters (
  farm_id  uuid not null references farms(id),
  key      text not null,
  last_no  integer not null default 0,
  primary key (farm_id, key)
);

create or replace function next_code(p_farm uuid, p_key text, p_prefix text)
returns text language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  -- signed-in users may only draw numbers for their own farm; service/cron (no user) may draw for any
  if current_user_id() is not null and p_farm is distinct from auth_farm_id() then
    raise exception 'farm mismatch';
  end if;
  insert into code_counters(farm_id, key, last_no) values (p_farm, p_key, 1)
  on conflict (farm_id, key) do update set last_no = code_counters.last_no + 1
  returning last_no into n;
  return p_prefix || lpad(n::text, 3, '0');
end $$;

-- ---------------------------------------------------------------- audit log
create table audit_logs (
  id          bigint generated always as identity primary key,
  farm_id     uuid,
  user_id     uuid,
  table_name  text not null,
  record_id   text,
  action      text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_values  jsonb,
  new_values  jsonb,
  reason      text,
  created_at  timestamptz not null default now()
);
create index audit_logs_farm_time_idx on audit_logs(farm_id, created_at desc);
create index audit_logs_record_idx on audit_logs(table_name, record_id);

create or replace function audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb; v_new jsonb; v_farm uuid; v_id text;
begin
  if tg_op = 'INSERT' then v_new := to_jsonb(new);
  elsif tg_op = 'UPDATE' then v_old := to_jsonb(old); v_new := to_jsonb(new);
    if v_old = v_new then return new; end if;
  else v_old := to_jsonb(old); end if;
  v_farm := coalesce((coalesce(v_new, v_old)->>'farm_id')::uuid, null);
  v_id   := coalesce(v_new, v_old)->>'id';
  insert into audit_logs(farm_id, user_id, table_name, record_id, action, old_values, new_values, reason)
  values (v_farm, current_user_id(), tg_table_name, v_id, tg_op, v_old, v_new,
          nullif(current_setting('app.change_reason', true), ''));
  return coalesce(new, old);
end $$;

-- audit_logs is append-only
create or replace function block_mutation() returns trigger
language plpgsql as $$
begin
  raise exception '% on % is not allowed: table is append-only', tg_op, tg_table_name;
end $$;

create trigger audit_logs_no_update before update or delete on audit_logs
for each row execute function block_mutation();

-- ---------------------------------------------------------------- permission catalogue
insert into permissions(key, description) values
 ('cows.view','View cows and calves'),
 ('cows.write','Add/edit cows and calves'),
 ('milk.view','View milk production'),
 ('milk.write','Enter milk production'),
 ('feed.view','View feed items and consumption'),
 ('feed.consume','Enter feed consumption'),
 ('inventory.view','View inventory stock'),
 ('inventory.write','Manage inventory items, assets and adjustments'),
 ('inventory.ledger','View inventory ledger with costs'),
 ('health.write','Record health observations'),
 ('breeding.view','View breeding records'),
 ('breeding.write','Record insemination, pregnancy, calving'),
 ('expenses.view','View expenses'),
 ('expenses.write','Record expenses'),
 ('purchases.view','View purchases and suppliers'),
 ('purchases.write','Record purchases and suppliers'),
 ('sales.view','View milk sales and customers'),
 ('sales.write','Record milk sales and customers'),
 ('finance.view','View profitability and cost data'),
 ('reports.view','View operational reports'),
 ('notifications.manage','Configure WhatsApp notifications'),
 ('users.manage','Manage users and roles'),
 ('settings.manage','Manage master data and settings'),
 ('audit.view','View audit log');

-- ---------------------------------------------------------------- seed roles for each new farm
create or replace function seed_farm_roles() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r_owner uuid; r_mgr uuid; r_wrk uuid; r_acc uuid;
begin
  insert into roles(farm_id, code, name, is_system) values (new.id,'owner','Farm Owner',true) returning id into r_owner;
  insert into roles(farm_id, code, name, is_system) values (new.id,'manager','Farm Manager',true) returning id into r_mgr;
  insert into roles(farm_id, code, name, is_system) values (new.id,'worker','Farm Worker',true) returning id into r_wrk;
  insert into roles(farm_id, code, name, is_system) values (new.id,'accountant','Accountant',true) returning id into r_acc;

  insert into role_permissions(role_id, permission_key) select r_owner, key from permissions;

  insert into role_permissions(role_id, permission_key)
  select r_mgr, k from unnest(array[
    'cows.view','cows.write','milk.view','milk.write','feed.view','feed.consume',
    'inventory.view','inventory.write','inventory.ledger','health.write',
    'breeding.view','breeding.write','expenses.view','expenses.write',
    'purchases.view','purchases.write','sales.view','sales.write','reports.view']) k;

  insert into role_permissions(role_id, permission_key)
  select r_wrk, k from unnest(array[
    'cows.view','milk.view','milk.write','feed.view','feed.consume',
    'inventory.view','health.write','breeding.view']) k;

  insert into role_permissions(role_id, permission_key)
  select r_acc, k from unnest(array[
    'cows.view','milk.view','inventory.view','inventory.ledger',
    'expenses.view','expenses.write','purchases.view','purchases.write',
    'sales.view','sales.write','finance.view','reports.view']) k;
  return new;
end $$;

create trigger farms_seed_roles after insert on farms
for each row execute function seed_farm_roles();
create trigger farms_touch before update on farms
for each row execute function touch_updated_at();
create trigger profiles_touch before update on profiles
for each row execute function touch_updated_at();
create trigger profiles_audit after insert or update on profiles
for each row execute function audit_trigger();
