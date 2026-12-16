-- 0003_inventory_feed_expenses.sql
-- Inventory is a transaction ledger: stock = SUM(quantity). Ledger rows are never updated or deleted.

-- ---------------------------------------------------------------- suppliers (needed for preferred supplier)
create table suppliers (
  id              uuid primary key default gen_random_uuid(),
  farm_id         uuid not null references farms(id),
  supplier_code   text not null default '',
  name            text not null,
  contact_person  text,
  phone           text,
  address         text,
  products_supplied text,
  payment_terms   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (farm_id, supplier_code)
);
create or replace function suppliers_before_insert() returns trigger
language plpgsql as $$
begin
  if new.supplier_code is null or new.supplier_code = '' then
    new.supplier_code := next_code(new.farm_id, 'supplier', 'SUP-');
  end if;
  return new;
end $$;
create trigger suppliers_bi before insert on suppliers for each row execute function suppliers_before_insert();

-- ---------------------------------------------------------------- inventory items
create table inventory_items (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  item_code     text not null default '',
  name          text not null,
  kind          text not null check (kind in ('feed','medicine','machine_consumable','misc')),
  category      text,
  description   text,
  unit          text not null check (unit in ('kg','bag','tonne','litre','piece','set','box')),
  min_stock     numeric(14,3) not null default 0 check (min_stock >= 0),
  reorder_qty   numeric(14,3) not null default 0 check (reorder_qty >= 0),
  preferred_supplier_id uuid references suppliers(id),
  storage_location text,
  condition     text,
  warranty_expiry date,
  expiry_date   date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  unique (farm_id, item_code)
);
create index inventory_items_farm_idx on inventory_items(farm_id, kind);

create or replace function inventory_items_before_insert() returns trigger
language plpgsql as $$
begin
  if new.item_code is null or new.item_code = '' then
    new.item_code := next_code(new.farm_id, 'item', 'ITM-');
  end if;
  return new;
end $$;
create trigger inventory_items_bi before insert on inventory_items
for each row execute function inventory_items_before_insert();

-- feed extension (1:1)
create table feed_items (
  id                uuid primary key default gen_random_uuid(),
  farm_id           uuid not null references farms(id),
  inventory_item_id uuid not null unique references inventory_items(id),
  feed_category     text not null check (feed_category in
    ('dry_fodder','green_fodder','silage','concentrate','cattle_feed','mineral_mixture',
     'oil_cake','wheat_bran','maize','supplement','other')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz
);

-- costs kept apart so workers cannot read prices
create table item_costs (
  item_id              uuid primary key references inventory_items(id),
  farm_id              uuid not null references farms(id),
  last_purchase_price  numeric(12,4),
  avg_cost             numeric(12,4) not null default 0,
  updated_at           timestamptz not null default now()
);

-- ---------------------------------------------------------------- ledger
create type inventory_txn_type as enum
  ('opening','purchase','consumption','issue','return','adjustment','damage','disposal');

create table inventory_transactions (
  id          uuid primary key default gen_random_uuid(),
  farm_id     uuid not null references farms(id),
  item_id     uuid not null references inventory_items(id),
  txn_type    inventory_txn_type not null,
  txn_date    date not null default current_date,
  quantity    numeric(14,3) not null,          -- signed: + adds stock, - removes stock
  unit_cost   numeric(12,4),                   -- cost per unit at the time of the transaction
  ref_table   text,
  ref_id      uuid,
  issued_to   uuid,
  reason      text,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  check (quantity <> 0),
  check (
    (txn_type in ('opening','purchase','return') and quantity > 0) or
    (txn_type in ('consumption','issue','damage','disposal') and quantity < 0) or
    (txn_type = 'adjustment')
  ),
  check (txn_type <> 'adjustment' or reason is not null)
);
create index inv_txn_item_idx on inventory_transactions(item_id, txn_date);
create index inv_txn_farm_date_idx on inventory_transactions(farm_id, txn_date);
create unique index inv_txn_ref_uq on inventory_transactions(ref_table, ref_id, txn_type)
  where ref_id is not null and txn_type in ('consumption','purchase');

create trigger inventory_transactions_immutable before update or delete on inventory_transactions
for each row execute function block_mutation();

-- ---------------------------------------------------------------- stock alerts (de-duplicated per open shortage)
create table stock_alerts (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  item_id       uuid not null references inventory_items(id),
  status        text not null default 'open' check (status in ('open','resolved')),
  stock_at_open numeric(14,3) not null,
  min_stock     numeric(14,3) not null,
  suggested_qty numeric(14,3) not null,
  opened_at     timestamptz not null default now(),
  resolved_at   timestamptz,
  last_notified_at timestamptz,
  purchase_order_id uuid
);
create unique index stock_alerts_one_open_uq on stock_alerts(item_id) where status = 'open';

create or replace function evaluate_stock_alert(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare it inventory_items%rowtype; stock numeric;
begin
  select * into it from inventory_items where id = p_item and deleted_at is null;
  if not found then return; end if;
  select coalesce(sum(quantity),0) into stock from inventory_transactions where item_id = p_item;
  if it.min_stock > 0 and stock < it.min_stock then
    insert into stock_alerts(farm_id, item_id, stock_at_open, min_stock, suggested_qty)
    values (it.farm_id, it.id, stock, it.min_stock, it.reorder_qty)
    on conflict (item_id) where status = 'open' do nothing;
  else
    update stock_alerts set status = 'resolved', resolved_at = now()
    where item_id = p_item and status = 'open';
  end if;
end $$;

create or replace function inventory_txn_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform evaluate_stock_alert(new.item_id);
  return new;
end $$;
create trigger inventory_txn_alert after insert on inventory_transactions
for each row execute function inventory_txn_after_insert();

-- Item's min_stock changed -> re-evaluate
create or replace function inventory_items_after_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.min_stock is distinct from old.min_stock or new.reorder_qty is distinct from old.reorder_qty then
    perform evaluate_stock_alert(new.id);
  end if;
  return new;
end $$;
create trigger inventory_items_alert after update on inventory_items
for each row execute function inventory_items_after_update();

-- ---------------------------------------------------------------- feed consumption
create table feed_consumption (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references farms(id),
  consumption_date date not null,
  feed_item_id     uuid not null references feed_items(id),
  quantity         numeric(14,3) not null check (quantity > 0),
  mode             text not null default 'group' check (mode in ('group','individual')),
  cow_id           uuid references cows(id),
  cow_group        text check (cow_group in ('lactating','dry','heifer','calf','all') or cow_group is null),
  cows_served      integer check (cows_served is null or cows_served > 0),
  recorded_by      uuid,
  remarks          text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  check (mode <> 'individual' or cow_id is not null)
);
create index feed_consumption_farm_date_idx on feed_consumption(farm_id, consumption_date);

create or replace function feed_consumption_bi() returns trigger
language plpgsql as $$
begin
  new.recorded_by := coalesce(new.recorded_by, current_user_id());
  return new;
end $$;
create trigger feed_consumption_bi before insert on feed_consumption
for each row execute function feed_consumption_bi();

-- Consumption writes the ledger; edits/removals post compensating adjustments.
create or replace function feed_consumption_ledger() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_item uuid; v_cost numeric; v_old numeric := 0; v_new numeric; v_delta numeric;
begin
  select inventory_item_id into v_item from feed_items where id = new.feed_item_id;
  select avg_cost into v_cost from item_costs where item_id = v_item;
  v_new := case when new.deleted_at is null then new.quantity else 0 end;
  if tg_op = 'INSERT' then
    if v_new > 0 then
      insert into inventory_transactions(farm_id, item_id, txn_type, txn_date, quantity, unit_cost,
                                         ref_table, ref_id, created_by)
      values (new.farm_id, v_item, 'consumption', new.consumption_date, -v_new, coalesce(v_cost,0),
              'feed_consumption', new.id, new.recorded_by);
    end if;
  else
    v_old := case when old.deleted_at is null then old.quantity else 0 end;
    v_delta := v_new - v_old;                       -- extra consumed (+) or give-back (-)
    if v_delta <> 0 then
      insert into inventory_transactions(farm_id, item_id, txn_type, txn_date, quantity, unit_cost,
                                         ref_table, ref_id, reason, created_by)
      values (new.farm_id, v_item, 'adjustment', new.consumption_date, -v_delta, coalesce(v_cost,0),
              'feed_consumption', null,
              'Correction of feed consumption ' || new.id::text, current_user_id());
    end if;
  end if;
  return new;
end $$;
create trigger feed_consumption_ledger_t after insert or update on feed_consumption
for each row execute function feed_consumption_ledger();

-- ---------------------------------------------------------------- current stock (no cost columns -> safe for workers)
create view inventory_stock as
select
  i.id, i.farm_id, i.item_code, i.name, i.kind, i.category, i.unit,
  i.min_stock, i.reorder_qty, i.preferred_supplier_id, i.storage_location, i.expiry_date,
  coalesce(s.stock, 0)                          as current_stock,
  coalesce(s.stock, 0) < i.min_stock and i.min_stock > 0 as below_minimum,
  c.avg_daily_use,
  case when coalesce(c.avg_daily_use,0) > 0
       then round(coalesce(s.stock,0) / c.avg_daily_use, 1) end as days_to_stockout
from inventory_items i
left join lateral (
  select sum(quantity) as stock from inventory_transactions t where t.item_id = i.id
) s on true
left join lateral (
  select -sum(quantity) filter (where txn_type = 'consumption') / 30.0 as avg_daily_use
  from inventory_transactions t
  where t.item_id = i.id and t.txn_date > current_date - 30
) c on true
where i.deleted_at is null
  and i.farm_id = auth_farm_id()
  and has_perm('inventory.view');

-- ---------------------------------------------------------------- assets (machinery) & maintenance
create table assets (
  id               uuid primary key default gen_random_uuid(),
  farm_id          uuid not null references farms(id),
  asset_code       text not null default '',
  name             text not null,
  manufacturer     text,
  model            text,
  serial_no        text,
  purchase_cost    numeric(12,2) check (purchase_cost is null or purchase_cost >= 0),
  purchase_date    date,
  warranty_expiry  date,
  installation_date date,
  service_interval_days integer check (service_interval_days is null or service_interval_days > 0),
  last_service_date date,
  next_service_date date,
  condition        text,
  useful_life_years numeric(4,1),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (farm_id, asset_code)
);
create or replace function assets_before_insert() returns trigger
language plpgsql as $$
begin
  if new.asset_code is null or new.asset_code = '' then
    new.asset_code := next_code(new.farm_id, 'asset', 'AST-');
  end if;
  return new;
end $$;
create trigger assets_bi before insert on assets for each row execute function assets_before_insert();

create table asset_maintenance (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  asset_id      uuid not null references assets(id),
  service_date  date not null,
  description   text,
  cost          numeric(12,2) not null default 0 check (cost >= 0),
  performed_by  text,
  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create or replace function asset_maintenance_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update assets set last_service_date = greatest(coalesce(last_service_date, new.service_date), new.service_date),
                    next_service_date = case when service_interval_days is not null
                      then new.service_date + service_interval_days else next_service_date end
  where id = new.asset_id;
  return new;
end $$;
create trigger asset_maintenance_t after insert on asset_maintenance
for each row execute function asset_maintenance_after();

-- ---------------------------------------------------------------- expenses
create table expense_categories (
  id                  uuid primary key default gen_random_uuid(),
  farm_id             uuid not null references farms(id),
  group_name          text not null,
  name                text not null,
  -- inventory-linked: purchase goes to stock; the cost hits P&L on consumption, so a manual
  -- expense in this category is excluded from operating profit to avoid double counting.
  is_inventory_linked boolean not null default false,
  -- capital: machinery etc. is not a daily operating expense.
  is_capital          boolean not null default false,
  is_active           boolean not null default true,
  unique (farm_id, group_name, name)
);

create table expenses (
  id             uuid primary key default gen_random_uuid(),
  farm_id        uuid not null references farms(id),
  expense_no     text not null default '',
  expense_date   date not null,
  category_id    uuid not null references expense_categories(id),
  description    text,
  amount         numeric(12,2) not null check (amount > 0),
  payment_mode   text not null default 'cash' check (payment_mode in ('cash','upi','bank','cheque','credit')),
  paid_to        text,
  cow_id         uuid references cows(id),
  asset_id       uuid references assets(id),
  receipt_path   text,
  recurring_id   uuid,
  entered_by     uuid,
  remarks        text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  unique (farm_id, expense_no)
);
create index expenses_farm_date_idx on expenses(farm_id, expense_date);
create index expenses_category_idx on expenses(category_id);

create or replace function expenses_before_insert() returns trigger
language plpgsql as $$
begin
  if new.expense_no is null or new.expense_no = '' then
    new.expense_no := next_code(new.farm_id, 'expense', 'EXP-');
  end if;
  new.entered_by := coalesce(new.entered_by, current_user_id());
  return new;
end $$;
create trigger expenses_bi before insert on expenses for each row execute function expenses_before_insert();

-- Duplicate warning (never auto-delete): returns possible matches for the app to show.
create or replace function find_duplicate_expenses(p_date date, p_category uuid, p_amount numeric, p_paid_to text default null)
returns setof expenses language sql stable as $$
  select * from expenses
  where farm_id = auth_farm_id() and has_perm('expenses.view') and deleted_at is null
    and expense_date = p_date and category_id = p_category and amount = p_amount
    and (p_paid_to is null or lower(coalesce(paid_to,'')) = lower(p_paid_to))
$$;

create table recurring_expenses (
  id            uuid primary key default gen_random_uuid(),
  farm_id       uuid not null references farms(id),
  category_id   uuid not null references expense_categories(id),
  description   text not null,
  amount        numeric(12,2) not null check (amount > 0),
  paid_to       text,
  payment_mode  text not null default 'cash',
  day_of_month  integer not null check (day_of_month between 1 and 28),
  next_run_date date not null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create or replace function run_recurring_expenses(p_today date default current_date) returns integer
language plpgsql security definer set search_path = public as $$
declare r recurring_expenses%rowtype; n integer := 0;
begin
  for r in select * from recurring_expenses where is_active and next_run_date <= p_today for update loop
    while r.next_run_date <= p_today loop
      insert into expenses(farm_id, expense_date, category_id, description, amount, paid_to, payment_mode, recurring_id, entered_by)
      values (r.farm_id, r.next_run_date, r.category_id, r.description, r.amount, r.paid_to, r.payment_mode, r.id, null);
      r.next_run_date := (date_trunc('month', r.next_run_date) + interval '1 month')::date + (r.day_of_month - 1);
      n := n + 1;
    end loop;
    update recurring_expenses set next_run_date = r.next_run_date where id = r.id;
  end loop;
  return n;
end $$;

-- default categories for a new farm
create or replace function seed_farm_categories() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into expense_categories(farm_id, group_name, name, is_inventory_linked, is_capital) values
   (new.id,'Employee','Salaries',false,false),
   (new.id,'Employee','Daily wages',false,false),
   (new.id,'Employee','Bonuses',false,false),
   (new.id,'Employee','Other employee expenses',false,false),
   (new.id,'Feed and fodder','Dry fodder',true,false),
   (new.id,'Feed and fodder','Green fodder',true,false),
   (new.id,'Feed and fodder','Cattle feed',true,false),
   (new.id,'Feed and fodder','Supplements',true,false),
   (new.id,'Milk transportation','Petrol',false,false),
   (new.id,'Milk transportation','Diesel',false,false),
   (new.id,'Milk transportation','Vehicle maintenance',false,false),
   (new.id,'Milk transportation','Vehicle insurance',false,false),
   (new.id,'Milk transportation','Repairs',false,false),
   (new.id,'Milk transportation','Transportation charges',false,false),
   (new.id,'Animal health','Veterinary fees',false,false),
   (new.id,'Animal health','Medicines',false,false),
   (new.id,'Animal health','Vaccinations',false,false),
   (new.id,'Animal health','Health checkups',false,false),
   (new.id,'Farm operations','Electricity',false,false),
   (new.id,'Farm operations','Water',false,false),
   (new.id,'Farm operations','Cleaning',false,false),
   (new.id,'Farm operations','Repairs',false,false),
   (new.id,'Farm operations','Maintenance',false,false),
   (new.id,'Farm operations','Miscellaneous',false,false),
   (new.id,'Machinery','Machine servicing',false,false),
   (new.id,'Machinery','Machine oil',false,false),
   (new.id,'Machinery','Spare parts',false,false),
   (new.id,'Machinery','Replacement components',false,false),
   (new.id,'Machinery','Machinery purchase (capital)',false,true),
   (new.id,'Other','Rent',false,false),
   (new.id,'Other','Administrative costs',false,false),
   (new.id,'Other','Bank charges',false,false),
   (new.id,'Other','Miscellaneous expenses',false,false);
  return new;
end $$;
create trigger farms_seed_categories after insert on farms
for each row execute function seed_farm_categories();

-- ---------------------------------------------------------------- touch + audit
do $$
declare t text;
begin
  foreach t in array array['suppliers','inventory_items','feed_items','feed_consumption','assets','expenses','recurring_expenses']
  loop
    execute format('create trigger %I_touch before update on %I for each row execute function touch_updated_at()', t, t);
    execute format('create trigger %I_audit after insert or update on %I for each row execute function audit_trigger()', t, t);
  end loop;
  foreach t in array array['inventory_transactions','expense_categories','asset_maintenance','item_costs']
  loop
    execute format('create trigger %I_audit after insert or update on %I for each row execute function audit_trigger()', t, t);
  end loop;
end $$;
