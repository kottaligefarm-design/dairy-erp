-- 0009_stage2_procurement_finance.sql
-- Purchase orders from stock alerts, PO receiving, payment status tracking, monthly P&L and cash flow.

-- ---------------------------------------------------------------- purchase items locked after receipt
create or replace function purchase_items_guard() returns trigger
language plpgsql as $$
declare st text;
begin
  select status into st from purchases where id = coalesce(new.purchase_id, old.purchase_id);
  if st = 'received' then raise exception 'purchase already received; items cannot change'; end if;
  return coalesce(new, old);
end $$;
create trigger purchase_items_guard_t before insert or update on purchase_items
for each row execute function purchase_items_guard();

-- ---------------------------------------------------------------- PO from a stock alert
create or replace function create_po_from_alert(p_alert uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare a stock_alerts%rowtype; it inventory_items%rowtype; v_po uuid; v_price numeric;
begin
  if not has_perm('purchases.write') then raise exception 'permission denied'; end if;
  select * into a from stock_alerts where id = p_alert and farm_id = auth_farm_id() for update;
  if not found then raise exception 'alert not found'; end if;
  if a.purchase_order_id is not null then raise exception 'a purchase order already exists for this alert'; end if;
  select * into it from inventory_items where id = a.item_id;
  select last_purchase_price into v_price from item_costs where item_id = it.id;
  insert into purchase_orders(farm_id, supplier_id, remarks)
  values (a.farm_id, it.preferred_supplier_id, 'Created from low-stock alert for ' || it.name)
  returning id into v_po;
  insert into purchase_order_items(farm_id, po_id, item_id, ordered_qty, est_unit_price)
  values (a.farm_id, v_po, it.id, greatest(a.suggested_qty, 1), v_price);
  update stock_alerts set purchase_order_id = v_po where id = a.id;
  return v_po;
end $$;

-- Draft purchase (goods receipt) prefilled with what is still outstanding on an approved PO.
create or replace function create_purchase_from_po(p_po uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare po purchase_orders%rowtype; v_pur uuid; r record; v_price numeric;
begin
  if not has_perm('purchases.write') then raise exception 'permission denied'; end if;
  select * into po from purchase_orders where id = p_po and farm_id = auth_farm_id() and deleted_at is null;
  if not found then raise exception 'purchase order not found'; end if;
  if po.status not in ('approved','sent','partial') then raise exception 'purchase order must be approved first'; end if;
  insert into purchases(farm_id, supplier_id, po_id, purchase_date)
  values (po.farm_id, po.supplier_id, po.id, current_date) returning id into v_pur;
  for r in select poi.*, i.unit, i.kind from purchase_order_items poi join inventory_items i on i.id = poi.item_id
           where poi.po_id = po.id and poi.ordered_qty > poi.received_qty loop
    select last_purchase_price into v_price from item_costs where item_id = r.item_id;
    insert into purchase_items(farm_id, purchase_id, item_id, item_type, quantity, unit, unit_price)
    values (po.farm_id, v_pur, r.item_id,
            case r.kind when 'feed' then 'feed' when 'medicine' then 'medicine' when 'machine_consumable' then 'consumable' else 'misc' end,
            r.ordered_qty - r.received_qty, r.unit, coalesce(r.est_unit_price, v_price, 0));
  end loop;
  return v_pur;
end $$;

-- ---------------------------------------------------------------- receive_purchase: also tracks PO delivery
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

    if p.po_id is not null then
      update purchase_order_items set received_qty = received_qty + li.quantity
      where po_id = p.po_id and item_id = li.item_id;
    end if;
  end loop;

  update purchases set status = 'received', received_at = now() where id = p.id;

  if p.po_id is not null then
    update purchase_orders set status = case
      when exists (select 1 from purchase_order_items where po_id = p.po_id and received_qty < ordered_qty)
      then 'partial' else 'received' end
    where id = p.po_id;
  end if;
end $$;

-- ---------------------------------------------------------------- payments keep payment_status in sync
create or replace function payments_sync_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_total numeric; v_paid numeric; v_status text;
begin
  if new.purchase_id is not null then
    select coalesce(sum(pi.line_total),0) + max(p.shipping_cost + p.loading_charges + p.other_charges + p.gst_amount - p.discount)
      into v_total
      from purchases p join purchase_items pi on pi.purchase_id = p.id where p.id = new.purchase_id;
    select coalesce(sum(amount),0) into v_paid from payments
      where purchase_id = new.purchase_id and direction = 'out' and deleted_at is null;
    if v_paid > v_total + 0.01 then raise exception 'payment exceeds the purchase amount (%)', round(v_total,2); end if;
    v_status := case when v_paid >= v_total - 0.01 then 'paid' when v_paid > 0 then 'partial' else 'pending' end;
    update purchases set payment_status = v_status where id = new.purchase_id;
  end if;
  if new.milk_sale_id is not null then
    select net_amount into v_total from milk_sales where id = new.milk_sale_id;
    select coalesce(sum(amount),0) into v_paid from payments
      where milk_sale_id = new.milk_sale_id and direction = 'in' and deleted_at is null;
    if v_paid > v_total + 0.01 then raise exception 'receipt exceeds the sale amount (%)', round(v_total,2); end if;
    v_status := case when v_paid >= v_total - 0.01 then 'paid' when v_paid > 0 then 'partial' else 'pending' end;
    update milk_sales set payment_status = v_status where id = new.milk_sale_id;
  end if;
  return new;
end $$;
create trigger payments_sync_t after insert or update on payments
for each row execute function payments_sync_status();

create or replace function payments_before_insert() returns trigger
language plpgsql as $$
begin
  new.recorded_by := coalesce(new.recorded_by, current_user_id());
  return new;
end $$;
create trigger payments_bi before insert on payments for each row execute function payments_before_insert();

-- sales receipts: whoever may record sales may record receipts (customer money in)
create policy payments_in_ins on payments for insert
  with check (farm_id = auth_farm_id() and direction = 'in' and has_perm('sales.write'));
create policy payments_in_sel on payments for select
  using (farm_id = auth_farm_id() and direction = 'in' and has_perm('sales.view'));

-- ---------------------------------------------------------------- balances (outstanding appended as last column)
create or replace view v_supplier_balances as
select s.id as supplier_id, s.farm_id, s.name,
       coalesce((select sum(l.landed_total) from purchase_landed_cost l join purchases p on p.id = l.purchase_id
                 where p.supplier_id = s.id and p.status = 'received'),0) as billed,
       coalesce((select sum(amount) from payments p where p.supplier_id = s.id and p.direction='out' and p.deleted_at is null),0) as paid,
       coalesce((select sum(l.landed_total) from purchase_landed_cost l join purchases p on p.id = l.purchase_id
                 where p.supplier_id = s.id and p.status = 'received'),0)
       - coalesce((select sum(amount) from payments p where p.supplier_id = s.id and p.direction='out' and p.deleted_at is null),0) as outstanding
from suppliers s
where s.farm_id = auth_farm_id() and has_perm('purchases.view');

-- ---------------------------------------------------------------- monthly accrual P&L
create view v_monthly_summary as
select farm_id, date_trunc('month', day)::date as month,
       sum(milk_litres) as milk_litres, sum(milk_sold_litres) as milk_sold_litres,
       sum(milk_revenue) as milk_revenue, sum(feed_cost) as feed_cost, sum(other_expenses) as other_expenses,
       sum(total_expenses) as total_expenses, sum(operating_profit) as operating_profit,
       case when sum(milk_litres) > 0 then round(sum(total_expenses) / sum(milk_litres), 2) end as cost_per_litre,
       case when sum(milk_litres) > 0 then round(sum(operating_profit) / sum(milk_litres), 2) end as profit_per_litre
from v_daily_summary group by farm_id, date_trunc('month', day);

-- Expense breakdown; counted_in_operating shows what reaches the P&L (feed is counted via consumption instead).
create view v_expense_breakdown as
select e.farm_id, date_trunc('month', e.expense_date)::date as month, c.group_name, c.name as category,
       sum(e.amount) as amount, not (c.is_inventory_linked or c.is_capital) as counted_in_operating
from expenses e join expense_categories c on c.id = e.category_id
where e.deleted_at is null and e.farm_id = auth_farm_id() and has_perm('finance.view')
group by e.farm_id, date_trunc('month', e.expense_date), c.group_name, c.name, c.is_inventory_linked, c.is_capital;

-- Cash flow: money actually moved. Credit expenses are not cash until paid (not tracked per expense yet).
create view v_monthly_cash as
with m as (
  select farm_id, date_trunc('month', payment_date)::date as month,
         sum(amount) filter (where direction = 'in') as receipts,
         sum(amount) filter (where direction = 'out') as supplier_payments
  from payments where deleted_at is null group by 1,2
), x as (
  select farm_id, date_trunc('month', expense_date)::date as month, sum(amount) as expenses_paid
  from expenses where deleted_at is null and payment_mode <> 'credit' group by 1,2
)
select coalesce(m.farm_id, x.farm_id) as farm_id, coalesce(m.month, x.month) as month,
       coalesce(m.receipts,0) as receipts, coalesce(m.supplier_payments,0) as supplier_payments,
       coalesce(x.expenses_paid,0) as expenses_paid,
       coalesce(m.receipts,0) - coalesce(m.supplier_payments,0) - coalesce(x.expenses_paid,0) as net_cash
from m full join x on x.farm_id = m.farm_id and x.month = m.month
where coalesce(m.farm_id, x.farm_id) = auth_farm_id() and has_perm('finance.view');

grant select on v_monthly_summary, v_expense_breakdown, v_monthly_cash, v_supplier_balances to authenticated;
