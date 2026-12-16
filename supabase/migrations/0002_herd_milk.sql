-- 0002_herd_milk.sql
-- Cows, calves, status history, customers (milk buyers), milk production and sales.
-- Offline sync: ids are client-generated UUIDs, so retried uploads are idempotent upserts.

create type cow_status as enum
  ('lactating','dry','pregnant','heifer','calf','sold','deceased','inactive');

create table cows (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references farms(id),
  cow_code         text not null,                         -- auto: COW-001
  name             text,
  photo_path       text,
  breed            text,
  date_of_birth    date,
  acquisition_date date,
  acquisition_type text not null default 'born' check (acquisition_type in ('purchase','born')),
  ear_tag          text,
  status           cow_status not null default 'lactating',
  lactation_no     integer not null default 0 check (lactation_no >= 0),
  weight_kg        numeric(7,2) check (weight_kg is null or weight_kg > 0),
  mother_cow_id    uuid references cows(id),
  sire_details     text,
  notes            text,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,                           -- archive; rows are never removed
  unique (farm_id, cow_code)
);
create unique index cows_ear_tag_uq on cows(farm_id, ear_tag) where ear_tag is not null and deleted_at is null;
create index cows_farm_status_idx on cows(farm_id, status);

-- Purchase price is kept apart so workers (no finance access) cannot read it.
create table cow_acquisitions (
  cow_id        uuid primary key references cows(id),
  farm_id       uuid not null references farms(id),
  price         numeric(12,2) not null check (price >= 0),
  seller        text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create or replace function cows_before_insert() returns trigger
language plpgsql as $$
begin
  if new.cow_code is null or new.cow_code = '' then
    new.cow_code := next_code(new.farm_id, 'cow', 'COW-');
  end if;
  new.created_by := coalesce(new.created_by, current_user_id());
  return new;
end $$;
-- cow_code NOT NULL is satisfied because BEFORE trigger fills it; allow omission from clients:
alter table cows alter column cow_code set default '';
create trigger cows_bi before insert on cows for each row execute function cows_before_insert();

create table cow_status_history (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references farms(id),
  cow_id      uuid not null references cows(id),
  old_status  cow_status,
  new_status  cow_status not null,
  changed_by  uuid,
  changed_at  timestamptz not null default now(),
  note        text
);
create index cow_status_history_cow_idx on cow_status_history(cow_id, changed_at desc);

create or replace function cows_status_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into cow_status_history(farm_id, cow_id, old_status, new_status, changed_by)
    values (new.farm_id, new.id, case when tg_op='UPDATE' then old.status end, new.status, current_user_id());
  end if;
  return new;
end $$;
create trigger cows_status_hist after insert or update on cows
for each row execute function cows_status_history();

create table calves (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references farms(id),
  calf_code      text not null default '',
  photo_path     text,
  date_of_birth  date not null,
  gender         text not null check (gender in ('female','male')),
  mother_cow_id  uuid references cows(id),
  sire_details   text,
  birth_weight_kg numeric(6,2) check (birth_weight_kg is null or birth_weight_kg > 0),
  health_status  text,
  vaccination_notes text,
  feeding_notes  text,
  origin         text not null default 'born' check (origin in ('born','purchase')),
  status         text not null default 'active' check (status in ('active','sold','deceased','promoted','archived')),
  promoted_cow_id uuid references cows(id),
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  unique (farm_id, calf_code)
);
create index calves_mother_idx on calves(mother_cow_id);

create or replace function calves_before_insert() returns trigger
language plpgsql as $$
begin
  if new.calf_code is null or new.calf_code = '' then
    new.calf_code := next_code(new.farm_id, 'calf', 'CALF-');
  end if;
  return new;
end $$;
create trigger calves_bi before insert on calves for each row execute function calves_before_insert();

create table calf_growth_records (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references farms(id),
  calf_id     uuid not null references calves(id),
  recorded_on date not null,
  weight_kg   numeric(6,2) not null check (weight_kg > 0),
  notes       text,
  created_at  timestamptz not null default now()
);

-- Transfer a calf into the adult cow register (heifer by default).
create or replace function promote_calf(p_calf uuid, p_status cow_status default 'heifer')
returns uuid language plpgsql security definer set search_path = public as $$
declare c calves%rowtype; new_cow uuid;
begin
  if not has_perm('cows.write') then raise exception 'permission denied'; end if;
  select * into c from calves where id = p_calf and farm_id = auth_farm_id() and deleted_at is null for update;
  if not found then raise exception 'calf not found'; end if;
  if c.promoted_cow_id is not null then raise exception 'calf already promoted'; end if;
  insert into cows(farm_id, date_of_birth, acquisition_date, acquisition_type, status,
                   mother_cow_id, sire_details, photo_path, notes)
  values (c.farm_id, c.date_of_birth, c.date_of_birth, 'born', p_status,
          c.mother_cow_id, c.sire_details, c.photo_path, c.notes)
  returning id into new_cow;
  update calves set status = 'promoted', promoted_cow_id = new_cow where id = p_calf;
  return new_cow;
end $$;

-- ---------------------------------------------------------------- customers (milk buyers)
create table customers (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references farms(id),
  customer_code   text not null default '',
  name            text not null,
  kind            text not null default 'other' check (kind in ('home','collection_centre','other')),
  contact_person  text,
  phone           text,
  address         text,
  default_price_per_litre numeric(8,2) check (default_price_per_litre is null or default_price_per_litre >= 0),
  delivery_frequency text,
  payment_terms   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (farm_id, customer_code)
);
create or replace function customers_before_insert() returns trigger
language plpgsql as $$
begin
  if new.customer_code is null or new.customer_code = '' then
    new.customer_code := next_code(new.farm_id, 'customer', 'CUS-');
  end if;
  return new;
end $$;
create trigger customers_bi before insert on customers for each row execute function customers_before_insert();

-- ---------------------------------------------------------------- milk production
create table milk_production (
  id              uuid primary key default gen_random_uuid(),   -- client-generated when offline
  farm_id         uuid not null references farms(id),
  cow_id          uuid not null references cows(id),
  production_date date not null,
  morning_litres  numeric(7,2) not null default 0 check (morning_litres >= 0 and morning_litres < 100),
  evening_litres  numeric(7,2) not null default 0 check (evening_litres >= 0 and evening_litres < 100),
  extra_litres    numeric(7,2) not null default 0 check (extra_litres  >= 0 and extra_litres  < 100),
  total_litres    numeric(8,2) generated always as (morning_litres + evening_litres + extra_litres) stored,
  recorded_by     uuid,
  remarks         text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
);
-- one live row per cow per day; offline duplicates collapse via upsert on (cow_id, production_date)
create unique index milk_production_cow_day_uq on milk_production(cow_id, production_date) where deleted_at is null;
create index milk_production_farm_date_idx on milk_production(farm_id, production_date);

create or replace function milk_before_write() returns trigger
language plpgsql as $$
begin
  new.recorded_by := coalesce(new.recorded_by, current_user_id());
  return new;
end $$;
create trigger milk_bw before insert on milk_production for each row execute function milk_before_write();

-- ---------------------------------------------------------------- milk sales
create table milk_sales (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references farms(id),
  customer_id      uuid not null references customers(id),
  sale_date        date not null,
  litres           numeric(8,2) not null check (litres > 0),
  price_per_litre  numeric(8,2) not null check (price_per_litre >= 0),
  gross_amount     numeric(12,2) generated always as (round(litres * price_per_litre, 2)) stored,
  transport_charges numeric(10,2) not null default 0 check (transport_charges >= 0),
  other_deductions  numeric(10,2) not null default 0 check (other_deductions >= 0),
  net_amount       numeric(12,2) generated always as
                   (round(litres * price_per_litre, 2) - transport_charges - other_deductions) stored,
  payment_status   text not null default 'pending' check (payment_status in ('pending','partial','paid')),
  recorded_by      uuid,
  remarks          text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index milk_sales_farm_date_idx on milk_sales(farm_id, sale_date);
create index milk_sales_customer_idx on milk_sales(customer_id);

-- ---------------------------------------------------------------- health (observations by workers, vet records)
create table health_records (
  id           uuid primary key default gen_random_uuid(),
  farm_id      uuid not null references farms(id),
  cow_id       uuid references cows(id),
  calf_id      uuid references calves(id),
  record_date  date not null,
  kind         text not null default 'observation' check (kind in ('observation','treatment','vaccination','checkup')),
  description  text not null,
  vet_name     text,
  follow_up_on date,
  recorded_by  uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  check (cow_id is not null or calf_id is not null)
);
create index health_records_cow_idx on health_records(cow_id, record_date desc);

-- ---------------------------------------------------------------- touch + audit
do $$
declare t text;
begin
  foreach t in array array['cows','cow_acquisitions','calves','customers','milk_production','milk_sales','health_records']
  loop
    execute format('create trigger %I_touch before update on %I for each row execute function touch_updated_at()', t, t);
    execute format('create trigger %I_audit after insert or update on %I for each row execute function audit_trigger()', t, t);
  end loop;
end $$;
