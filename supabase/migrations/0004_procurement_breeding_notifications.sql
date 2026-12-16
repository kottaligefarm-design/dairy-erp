-- 0004_procurement_breeding_notifications.sql

-- ---------------------------------------------------------------- purchase orders
create table purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  po_no         text not null default '',
  supplier_id   uuid references suppliers(id),
  status        text not null default 'draft' check (status in ('draft','approved','sent','partial','received','cancelled')),
  order_date    date not null default current_date,
  expected_date date,
  approved_by   uuid,
  approved_at   timestamptz,
  remarks       text,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (farm_id, po_no)
);

create table purchase_order_items (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  po_id         uuid not null references purchase_orders(id),
  item_id       uuid not null references inventory_items(id),
  ordered_qty   numeric(14,3) not null check (ordered_qty > 0),
  received_qty  numeric(14,3) not null default 0 check (received_qty >= 0),
  est_unit_price numeric(12,4) check (est_unit_price is null or est_unit_price >= 0)
);

alter table stock_alerts
  add constraint stock_alerts_po_fk foreign key (purchase_order_id) references purchase_orders(id);

-- Only the owner (users.manage) may approve; the rest of the PO flow needs purchases.write.
create or replace function po_guard_approval() returns trigger
language plpgsql as $$
begin
  if new.status in ('approved','sent') and old.status = 'draft' then
    if not has_perm('users.manage') then
      raise exception 'only the owner can approve a purchase order';
    end if;
    new.approved_by := current_user_id();
    new.approved_at := now();
  end if;
  return new;
end $$;
create trigger po_guard before update on purchase_orders for each row execute function po_guard_approval();

create or replace function po_before_insert() returns trigger
language plpgsql as $$
begin
  if new.po_no is null or new.po_no = '' then new.po_no := next_code(new.farm_id, 'po', 'PO-'); end if;
  new.created_by := coalesce(new.created_by, current_user_id());
  return new;
end $$;
create trigger po_bi before insert on purchase_orders for each row execute function po_before_insert();

-- ---------------------------------------------------------------- purchases (goods received / invoices)
create table purchases (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references farms(id),
  purchase_no     text not null default '',
  supplier_id     uuid references suppliers(id),
  po_id           uuid references purchase_orders(id),
  purchase_date   date not null,
  shipping_cost   numeric(12,2) not null default 0 check (shipping_cost >= 0),
  loading_charges numeric(12,2) not null default 0 check (loading_charges >= 0),
  other_charges   numeric(12,2) not null default 0 check (other_charges >= 0),
  gst_amount      numeric(12,2) not null default 0 check (gst_amount >= 0),
  discount        numeric(12,2) not null default 0 check (discount >= 0),
  payment_status  text not null default 'pending' check (payment_status in ('pending','partial','paid')),
  payment_method  text,
  invoice_no      text,
  invoice_path    text,
  status          text not null default 'draft' check (status in ('draft','received')),
  received_at     timestamptz,
  remarks         text,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (farm_id, purchase_no)
);
create index purchases_farm_date_idx on purchases(farm_id, purchase_date);

create table purchase_items (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references farms(id),
  purchase_id     uuid not null references purchases(id),
  item_id         uuid references inventory_items(id),     -- null for cows, machinery etc. handled outside stock
  description     text,
  item_type       text not null default 'feed' check (item_type in
                    ('feed','medicine','cow','calf','machinery','spare_part','consumable','misc')),
  quantity        numeric(14,3) not null check (quantity > 0),
  unit            text not null,
  unit_price      numeric(12,4) not null check (unit_price >= 0),
  line_total      numeric(14,2) generated always as (round(quantity * unit_price, 2)) stored
);
create index purchase_items_purchase_idx on purchase_items(purchase_id);

create or replace function purchases_before_insert() returns trigger
language plpgsql as $$
begin
  if new.purchase_no is null or new.purchase_no = '' then
    new.purchase_no := next_code(new.farm_id, 'purchase', 'PUR-');
  end if;
  new.created_by := coalesce(new.created_by, current_user_id());
  return new;
end $$;
create trigger purchases_bi before insert on purchases for each row execute function purchases_before_insert();

-- Landed cost = items + shipping + loading + other + GST - discount.
create view purchase_landed_cost as
select p.id as purchase_id, p.farm_id,
       sum(pi.line_total) as items_total,
       p.shipping_cost + p.loading_charges + p.other_charges + p.gst_amount - p.discount as net_extras,
       sum(pi.line_total) + p.shipping_cost + p.loading_charges + p.other_charges + p.gst_amount - p.discount as landed_total
from purchases p join purchase_items pi on pi.purchase_id = p.id
where p.farm_id = auth_farm_id() and has_perm('purchases.view')
group by p.id;

-- Receive goods: books stock at landed unit cost. Purchase is NOT an operating expense.
create or replace function receive_purchase(p_purchase uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  p purchases%rowtype; items_total numeric; extras numeric; li record;
  landed_unit numeric; before_qty numeric; before_avg numeric;
begin
  if not has_perm('purchases.write') then raise exception 'permission denied'; end if;
  select * into p from purchases where id = p_purchase and farm_id = auth_farm_id() for update;
  if not found then raise exception 'purchase not found'; end if;
  if p.status = 'received' then raise exception 'purchase already received'; end if;

  select coalesce(sum(line_total),0) into items_total from purchase_items where purchase_id = p.id;
  if items_total = 0 then raise exception 'purchase has no items'; end if;
  extras := p.shipping_cost + p.loading_charges + p.other_charges + p.gst_amount - p.discount;

  for li in select * from purchase_items where purchase_id = p.id and item_id is not null loop
    landed_unit := (li.line_total + extras * li.line_total / items_total) / li.quantity;

    select coalesce(sum(quantity),0) into before_qty from inventory_transactions where item_id = li.item_id;
    select coalesce(avg_cost,0) into before_avg from item_costs where item_id = li.item_id;
    before_qty := greatest(before_qty, 0);

    insert into inventory_transactions(farm_id, item_id, txn_type, txn_date, quantity, unit_cost,
                                       ref_table, ref_id, created_by)
    values (p.farm_id, li.item_id, 'purchase', p.purchase_date, li.quantity, landed_unit,
            'purchase_items', li.id, current_user_id());

    insert into item_costs(item_id, farm_id, last_purchase_price, avg_cost)
    values (li.item_id, p.farm_id, landed_unit, landed_unit)
    on conflict (item_id) do update set
      last_purchase_price = landed_unit,
      avg_cost = (before_qty * before_avg + li.quantity * landed_unit) / (before_qty + li.quantity),
      updated_at = now();
  end loop;

  update purchases set status = 'received', received_at = now() where id = p.id;
end $$;

-- ---------------------------------------------------------------- payments (both directions)
create table payments (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  direction     text not null check (direction in ('out','in')),   -- out: to supplier, in: from customer
  supplier_id   uuid references suppliers(id),
  customer_id   uuid references customers(id),
  purchase_id   uuid references purchases(id),
  milk_sale_id  uuid references milk_sales(id),
  payment_date  date not null,
  amount        numeric(12,2) not null check (amount > 0),
  method        text,
  reference     text,
  recorded_by   uuid,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  check ((direction = 'out' and supplier_id is not null) or (direction = 'in' and customer_id is not null))
);
create index payments_farm_date_idx on payments(farm_id, payment_date);

-- ---------------------------------------------------------------- breeding
create table insemination_records (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references farms(id),
  cow_id           uuid not null references cows(id),
  insemination_date date not null,
  method           text not null check (method in ('natural','artificial')),
  bull_semen_details text,
  semen_supplier   text,
  technician       text,
  cost             numeric(10,2) check (cost is null or cost >= 0),
  remarks          text,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);
create index insemination_cow_idx on insemination_records(cow_id, insemination_date desc);

create table pregnancy_records (
  id                uuid primary key default gen_random_uuid(),
  farm_id           uuid not null references farms(id),
  cow_id            uuid not null references cows(id),
  insemination_id   uuid references insemination_records(id),
  insemination_date date not null,
  confirmation_due_date date,
  status            text not null default 'pending' check (status in ('pending','confirmed','not_pregnant','calved','aborted')),
  confirmed_on      date,
  expected_calving_date date,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz
);

-- Defaults: confirmation ~45 days, calving ~283 days after insemination.
create or replace function pregnancy_defaults() returns trigger
language plpgsql as $$
begin
  new.confirmation_due_date := coalesce(new.confirmation_due_date, new.insemination_date + 45);
  new.expected_calving_date := coalesce(new.expected_calving_date, new.insemination_date + 283);
  return new;
end $$;
create trigger pregnancy_defaults_t before insert on pregnancy_records
for each row execute function pregnancy_defaults();

create table calving_records (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  cow_id        uuid not null references cows(id),
  pregnancy_id  uuid references pregnancy_records(id),
  calving_date  date not null,
  outcome       text not null check (outcome in ('live_birth','stillbirth','abortion')),
  calf_id       uuid references calves(id),
  notes         text,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create or replace function calving_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pregnancy_id is not null then
    update pregnancy_records set status = 'calved' where id = new.pregnancy_id;
  end if;
  if new.outcome = 'live_birth' then
    update cows set lactation_no = lactation_no + 1, status = 'lactating' where id = new.cow_id;
  end if;
  return new;
end $$;
create trigger calving_after_insert_t after insert on calving_records
for each row execute function calving_after_insert();

-- ---------------------------------------------------------------- notifications (WhatsApp is sent server-side only)
create table notification_preferences (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  user_id       uuid not null references profiles(id),
  whatsapp_no   text,
  notify_stock  boolean not null default true,
  notify_daily_report boolean not null default true,
  notify_cow_events   boolean not null default true,
  notify_finance      boolean not null default true,
  daily_report_time   time not null default '19:00',
  low_stock_repeat_hours integer not null default 24 check (low_stock_repeat_hours >= 1),
  expense_threshold   numeric(12,2),
  unique (farm_id, user_id)
);

create table notifications (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references farms(id),
  recipient_user_id uuid references profiles(id),
  recipient_phone text not null,
  category        text not null check (category in ('stock','daily_report','cow_event','finance','maintenance')),
  template_name   text not null,
  payload         jsonb not null default '{}',
  dedupe_key      text,
  status          text not null default 'queued' check (status in ('queued','sent','delivered','read','failed')),
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  last_error      text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
-- the same unresolved shortage is not queued twice
create unique index notifications_dedupe_uq on notifications(farm_id, recipient_phone, dedupe_key) where dedupe_key is not null;
create index notifications_queue_idx on notifications(status, next_attempt_at);

-- ---------------------------------------------------------------- touch + audit
do $$
declare t text;
begin
  foreach t in array array['purchase_orders','purchases','insemination_records','pregnancy_records']
  loop
    execute format('create trigger %I_touch before update on %I for each row execute function touch_updated_at()', t, t);
  end loop;
  foreach t in array array['purchase_orders','purchases','purchase_items','payments','insemination_records',
                           'pregnancy_records','calving_records','notification_preferences']
  loop
    execute format('create trigger %I_audit after insert or update on %I for each row execute function audit_trigger()', t, t);
  end loop;
end $$;
