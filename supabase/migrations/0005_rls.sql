-- 0005_rls.sql
-- Row level security. Every row is scoped by farm_id; every action needs a permission key.
-- There are no DELETE policies: records are archived via deleted_at, never removed.
-- Tables written only by triggers/RPC (security definer) have no write policy for clients.

do $$
declare
  r record;
  -- table, read permission, write permission (null = no client writes)
  cfg text[][] := array[
    ['cows','cows.view','cows.write'],
    ['cow_acquisitions','finance.view','cows.write'],
    ['cow_status_history','cows.view',null],
    ['calves','cows.view','cows.write'],
    ['calf_growth_records','cows.view','cows.write'],
    ['customers','sales.view','sales.write'],
    ['milk_production','milk.view','milk.write'],
    ['milk_sales','sales.view','sales.write'],
    ['health_records','cows.view','health.write'],
    ['suppliers','purchases.view','purchases.write'],
    ['inventory_items','inventory.view','inventory.write'],
    ['feed_items','feed.view','inventory.write'],
    ['item_costs','finance.view',null],
    ['inventory_transactions','inventory.ledger','inventory.write'],
    ['stock_alerts','inventory.view',null],
    ['feed_consumption','feed.view','feed.consume'],
    ['assets','inventory.view','inventory.write'],
    ['asset_maintenance','inventory.view','inventory.write'],
    ['expense_categories','expenses.view','settings.manage'],
    ['expenses','expenses.view','expenses.write'],
    ['recurring_expenses','expenses.view','expenses.write'],
    ['purchase_orders','purchases.view','purchases.write'],
    ['purchase_order_items','purchases.view','purchases.write'],
    ['purchases','purchases.view','purchases.write'],
    ['purchase_items','purchases.view','purchases.write'],
    ['payments','finance.view','purchases.write'],
    ['insemination_records','breeding.view','breeding.write'],
    ['pregnancy_records','breeding.view','breeding.write'],
    ['calving_records','breeding.view','breeding.write'],
    ['notification_preferences','notifications.manage','notifications.manage'],
    ['notifications','notifications.manage',null],
    ['audit_logs','audit.view',null],
    ['roles','users.manage','users.manage'],
    ['profiles','users.manage','users.manage']
  ];
  i int;
  t text; rp text; wp text;
begin
  for i in 1 .. array_length(cfg,1) loop
    t := cfg[i][1]; rp := cfg[i][2]; wp := cfg[i][3];
    execute format('alter table %I enable row level security', t);
    execute format(
      'create policy %I on %I for select using (farm_id = auth_farm_id() and has_perm(%L))',
      t||'_sel', t, rp);
    if wp is not null then
      execute format(
        'create policy %I on %I for insert with check (farm_id = auth_farm_id() and has_perm(%L))',
        t||'_ins', t, wp);
      execute format(
        'create policy %I on %I for update using (farm_id = auth_farm_id() and has_perm(%L)) with check (farm_id = auth_farm_id())',
        t||'_upd', t, wp);
    end if;
  end loop;
end $$;

-- Inserting ledger rows directly: only 'adjustment','damage','disposal','issue','return','opening'
-- (purchases and consumption are posted by receive_purchase() / feed_consumption trigger).
create policy inv_txn_type_guard on inventory_transactions as restrictive for insert
  with check (txn_type in ('opening','issue','return','adjustment','damage','disposal'));

-- Everyone can read their own profile (needed to resolve role/language after login).
create policy profiles_self on profiles for select using (id = current_user_id());

-- Roles, permissions: any signed-in user may read their own role's permissions (UI gating).
alter table role_permissions enable row level security;
create policy role_permissions_sel on role_permissions for select
  using (role_id in (select role_id from profiles where id = current_user_id()) or has_perm('users.manage'));
create policy role_permissions_mod on role_permissions for all
  using (has_perm('users.manage') and role_id in (select id from roles where farm_id = auth_farm_id()))
  with check (has_perm('users.manage') and role_id in (select id from roles where farm_id = auth_farm_id()));
create policy roles_self on roles for select using (farm_id = auth_farm_id());

alter table permissions enable row level security;
create policy permissions_sel on permissions for select using (current_user_id() is not null);

alter table farms enable row level security;
create policy farms_sel on farms for select using (id = auth_farm_id());
create policy farms_upd on farms for update using (id = auth_farm_id() and has_perm('settings.manage'));

alter table code_counters enable row level security;   -- no policies: only security definer functions touch it
