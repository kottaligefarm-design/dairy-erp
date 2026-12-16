-- 0006_reporting_views.sql
-- All profit figures come from here so web, Android and WhatsApp reports agree.
-- Accounting rules implemented:
--   * Milk revenue = net_amount of milk sales (accrual, by sale date; cash receipts tracked in payments).
--   * Feed expense = feed CONSUMED from the ledger at average cost. Feed purchases only add stock.
--   * Expenses in inventory-linked categories (e.g. "Dry fodder") are excluded to avoid double counting.
--   * Capital categories (machinery purchase) are excluded from operating expenses.

create view v_daily_summary as
with days as (
  select farm_id, production_date as day from milk_production where deleted_at is null
  union select farm_id, sale_date from milk_sales where deleted_at is null
  union select farm_id, expense_date from expenses where deleted_at is null
  union select farm_id, txn_date from inventory_transactions where ref_table = 'feed_consumption'
),
milk as (
  select farm_id, production_date as day, sum(total_litres) as litres
  from milk_production where deleted_at is null group by 1,2
),
sales as (
  select farm_id, sale_date as day, sum(litres) as sold_litres, sum(net_amount) as revenue
  from milk_sales where deleted_at is null group by 1,2
),
feed as (
  select farm_id, txn_date as day, sum(-quantity * coalesce(unit_cost,0)) as feed_cost
  from inventory_transactions where ref_table = 'feed_consumption' group by 1,2
),
opex as (
  select e.farm_id, e.expense_date as day, sum(e.amount) as other_expenses
  from expenses e join expense_categories c on c.id = e.category_id
  where e.deleted_at is null and not c.is_inventory_linked and not c.is_capital
  group by 1,2
)
select d.farm_id, d.day,
       coalesce(m.litres,0)          as milk_litres,
       coalesce(s.sold_litres,0)     as milk_sold_litres,
       coalesce(s.revenue,0)         as milk_revenue,
       round(coalesce(f.feed_cost,0),2)     as feed_cost,
       coalesce(o.other_expenses,0)  as other_expenses,
       round(coalesce(f.feed_cost,0) + coalesce(o.other_expenses,0),2) as total_expenses,
       round(coalesce(s.revenue,0) - coalesce(f.feed_cost,0) - coalesce(o.other_expenses,0),2) as operating_profit,
       case when coalesce(m.litres,0) > 0
            then round((coalesce(f.feed_cost,0) + coalesce(o.other_expenses,0)) / m.litres, 2) end as cost_per_litre
from days d
left join milk m  on m.farm_id = d.farm_id and m.day = d.day
left join sales s on s.farm_id = d.farm_id and s.day = d.day
left join feed f  on f.farm_id = d.farm_id and f.day = d.day
left join opex o  on o.farm_id = d.farm_id and o.day = d.day
where d.farm_id = auth_farm_id() and has_perm('finance.view');

-- Milk-only daily totals for roles without finance access (workers, managers).
create view v_daily_milk as
select farm_id, production_date as day,
       sum(total_litres) as milk_litres,
       sum(morning_litres) as morning_litres,
       sum(evening_litres) as evening_litres,
       count(distinct cow_id) as cows_milked
from milk_production
where deleted_at is null and farm_id = auth_farm_id() and has_perm('milk.view')
group by farm_id, production_date;

-- Herd counts for dashboard.
create view v_herd_counts as
select farm_id,
       count(*) filter (where status = 'lactating') as lactating,
       count(*) filter (where status = 'dry')       as dry,
       count(*) filter (where status = 'pregnant')  as pregnant,
       count(*) filter (where status = 'heifer')    as heifers,
       count(*) filter (where status in ('lactating','dry','pregnant','heifer')) as active_cows,
       (select count(*) from calves k where k.farm_id = c.farm_id and k.status = 'active' and k.deleted_at is null) as calves
from cows c
where deleted_at is null and farm_id = auth_farm_id() and has_perm('cows.view')
group by farm_id;

-- Outstanding balances (separate from expenses/revenue).
create view v_customer_balances as
select c.id as customer_id, c.farm_id, c.name,
       coalesce(sum(s.net_amount),0) as billed,
       coalesce((select sum(amount) from payments p where p.customer_id = c.id and p.direction='in' and p.deleted_at is null),0) as received,
       coalesce(sum(s.net_amount),0)
         - coalesce((select sum(amount) from payments p where p.customer_id = c.id and p.direction='in' and p.deleted_at is null),0) as outstanding
from customers c left join milk_sales s on s.customer_id = c.id and s.deleted_at is null
where c.farm_id = auth_farm_id() and has_perm('sales.view')
group by c.id;

create view v_supplier_balances as
select s.id as supplier_id, s.farm_id, s.name,
       coalesce((select sum(l.landed_total) from purchase_landed_cost l join purchases p on p.id = l.purchase_id
                 where p.supplier_id = s.id and p.status = 'received'),0) as billed,
       coalesce((select sum(amount) from payments p where p.supplier_id = s.id and p.direction='out' and p.deleted_at is null),0) as paid
from suppliers s
where s.farm_id = auth_farm_id() and has_perm('purchases.view');

grant select on v_daily_summary, v_daily_milk, v_herd_counts, inventory_stock,
                v_customer_balances, v_supplier_balances, purchase_landed_cost to authenticated;
