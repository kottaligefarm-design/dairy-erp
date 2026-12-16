// Runs all migrations on an in-memory PostgreSQL (PGlite) and checks business rules + RLS.
// Usage: node test-schema.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../supabase/migrations');
const db = new PGlite();

await db.exec(`
  create role authenticated nologin; create role service_role nologin;
  grant usage on schema public to authenticated, service_role;
  alter default privileges in schema public grant all on tables to authenticated, service_role;
  alter default privileges in schema public grant all on sequences to authenticated, service_role;
`);
for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  try { await db.exec(readFileSync(path.join(dir, f), 'utf8')); }
  catch (e) { console.error('MIGRATION FAILED', f, e.message); process.exit(1); }
}
console.log('migrations applied');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n      ', e.message); process.exitCode = 1; }
}
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function as(uid, fn) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); }
  finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}
async function fails(uid, sql, params, re) {
  let err;
  await as(uid, async () => { try { await db.query(sql, params); } catch (e) { err = e; } });
  assert.ok(err, 'expected failure: ' + sql);
  if (re) assert.match(err.message, re);
}

async function fails2(sql, re) {      // expects failure for the CURRENT session role
  let err; try { await db.query(sql); } catch (e) { err = e; }
  assert.ok(err, 'expected failure: ' + sql);
  if (re) assert.match(err.message, re);
}

// ---- fixtures (as superuser)
const [{ id: farm }] = await q(`insert into farms(name) values ('Test Farm') returning id`);
const [{ id: farm2 }] = await q(`insert into farms(name) values ('Other Farm') returning id`);
const U = { owner: crypto.randomUUID(), manager: crypto.randomUUID(), worker: crypto.randomUUID(),
            accountant: crypto.randomUUID(), other: crypto.randomUUID() };
for (const [code, id] of Object.entries(U)) {
  const f = code === 'other' ? farm2 : farm;
  const rc = code === 'other' ? 'owner' : code;
  await q(`insert into profiles(id, farm_id, role_id, full_name)
           select $1, $2, id, $3 from roles where farm_id = $2 and code = $4`, [id, f, code, rc]);
}

console.log('tests');
let cow1, cow2, feedItem, invItem, cust1, cust2;

await test('owner creates cows with auto codes', async () => {
  await as(U.owner, async () => {
    [{ id: cow1 }] = await q(`insert into cows(farm_id, name, breed) values ($1,'Lakshmi','HF') returning id`, [farm]);
    [{ id: cow2 }] = await q(`insert into cows(farm_id, name, breed) values ($1,'Gowri','Jersey') returning id`, [farm]);
  });
  const rows = await q(`select cow_code from cows where farm_id=$1 order by cow_code`, [farm]);
  assert.deepEqual(rows.map(r => r.cow_code), ['COW-001', 'COW-002']);
  const hist = await q(`select count(*)::int n from cow_status_history where farm_id=$1`, [farm]);
  assert.equal(hist[0].n, 2);
});

await test('worker records milk; total is calculated; one row per cow per day', async () => {
  await as(U.worker, async () => {
    await q(`insert into milk_production(farm_id,cow_id,production_date,morning_litres,evening_litres,extra_litres)
             values ($1,$2,'2026-12-15',6.5,5,1)`, [farm, cow1]);
    await q(`insert into milk_production(farm_id,cow_id,production_date,morning_litres,evening_litres)
             values ($1,$2,'2026-12-15',4,3)`, [farm, cow2]);
  });
  const r = await q(`select total_litres::float t from milk_production where cow_id=$1`, [cow1]);
  assert.equal(r[0].t, 12.5);
  await fails(U.worker, `insert into milk_production(farm_id,cow_id,production_date,morning_litres) values ($1,$2,'2026-12-15',1)`,
    [farm, cow1], /duplicate key/);
});

await test('worker cannot see finance data, expenses, or write cows', async () => {
  await as(U.worker, async () => {
    assert.equal((await q(`select * from v_daily_summary`)).length, 0);
    assert.equal((await q(`select * from expenses`)).length, 0);
    assert.equal((await q(`select * from audit_logs`)).length, 0);
  });
  const [{ id: catId }] = await q(`select id from expense_categories where farm_id=$1 limit 1`, [farm]);
  await fails(U.worker, `insert into expenses(farm_id,expense_date,category_id,amount) values ($1,'2026-12-15',$2,100)`, [farm, catId]);
  await fails(U.worker, `insert into cows(farm_id,name) values ($1,'x')`, [farm]);
});

await test('farms are isolated from each other', async () => {
  await as(U.other, async () => {
    assert.equal((await q(`select * from cows`)).length, 0);
    assert.equal((await q(`select * from milk_production`)).length, 0);
  });
  await fails(U.other, `insert into cows(farm_id,name) values ($1,'spy')`, [farm]);
});

await test('manager sets up feed item with min stock; opening stock below minimum opens exactly one alert', async () => {
  await as(U.manager, async () => {
    [{ id: invItem }] = await q(`insert into inventory_items(farm_id,name,kind,unit,min_stock,reorder_qty)
        values ($1,'Dry Fodder','feed','kg',150,500) returning id`, [farm]);
    [{ id: feedItem }] = await q(`insert into feed_items(farm_id,inventory_item_id,feed_category)
        values ($1,$2,'dry_fodder') returning id`, [farm, invItem]);
    await q(`insert into inventory_transactions(farm_id,item_id,txn_type,quantity) values ($1,$2,'opening',100)`, [farm, invItem]);
    await q(`insert into inventory_transactions(farm_id,item_id,txn_type,quantity,reason) values ($1,$2,'adjustment',-5,'spoilage')`, [farm, invItem]);
  });
  const a = await q(`select status, suggested_qty::float s from stock_alerts where item_id=$1`, [invItem]);
  assert.equal(a.length, 1);
  assert.equal(a[0].status, 'open');
  assert.equal(a[0].s, 500);
});

await test('clients cannot post purchase/consumption ledger rows directly; ledger is immutable', async () => {
  await fails(U.manager, `insert into inventory_transactions(farm_id,item_id,txn_type,quantity) values ($1,$2,'purchase',500)`, [farm, invItem]);
  await fails(U.manager, `update inventory_transactions set quantity = 1000`, [], /append-only|not allowed|permission/);
  await as(U.owner, async () => {   // no DELETE policy: RLS hides every row from DELETE
    const r = await db.query(`delete from inventory_transactions`);
    assert.equal(r.affectedRows, 0);
  });
  let blocked; try { await db.query(`delete from inventory_transactions`); } catch (e) { blocked = e; }
  assert.match(blocked?.message ?? '', /append-only/);   // even the table owner is blocked by trigger
  let b2; try { await db.query(`update audit_logs set reason = 'x'`); } catch (e) { b2 = e; }
  assert.match(b2?.message ?? '', /append-only/);
  await as(U.owner, async () => assert.equal((await db.query(`update audit_logs set reason = 'x'`)).affectedRows, 0));
});

await test('receiving a purchase books landed cost, raises stock and resolves the alert', async () => {
  let pid;
  await as(U.accountant, async () => {
    const [{ id: sup }] = await q(`insert into suppliers(farm_id,name) values ($1,'Ramesh Fodder') returning id`, [farm]);
    [{ id: pid }] = await q(`insert into purchases(farm_id,supplier_id,purchase_date,shipping_cost,loading_charges)
        values ($1,$2,'2026-12-15',1000,500) returning id`, [farm, sup]);
    await q(`insert into purchase_items(farm_id,purchase_id,item_id,quantity,unit,unit_price)
        values ($1,$2,$3,500,'kg',10)`, [farm, pid, invItem]);
    await q(`select receive_purchase($1)`, [pid]);
    const l = await q(`select landed_total::float t from purchase_landed_cost where purchase_id=$1`, [pid]);
    assert.equal(l[0].t, 6500);
  });
  const stock = await q(`select sum(quantity)::float s from inventory_transactions where item_id=$1`, [invItem]);
  assert.equal(stock[0].s, 595);
  const cost = await q(`select avg_cost::float c, last_purchase_price::float l from item_costs where item_id=$1`, [invItem]);
  assert.equal(cost[0].l, 13);                     // (5000+1500)/500
  assert.ok(cost[0].c > 12.5 && cost[0].c <= 13);  // blended with 95 kg of zero-cost opening stock
  assert.equal((await q(`select 1 from stock_alerts where item_id=$1 and status='open'`, [invItem])).length, 0);
  await fails(U.accountant, `select receive_purchase($1)`, [pid], /already received/);
});

await test('workers see stock but not costs; feed consumption reduces stock', async () => {
  await as(U.worker, async () => {
    await q(`insert into feed_consumption(farm_id,consumption_date,feed_item_id,quantity,mode,cow_group,cows_served)
             values ($1,'2026-12-15',$2,50,'group','lactating',2)`, [farm, feedItem]);
    const s = await q(`select current_stock::float s, below_minimum from inventory_stock where id=$1`, [invItem]);
    assert.equal(s[0].s, 545);
    assert.equal(s[0].below_minimum, false);
    assert.equal((await q(`select * from item_costs`)).length, 0);
    assert.equal((await q(`select * from inventory_transactions`)).length, 0);
  });
});

await test('editing or removing a consumption entry posts compensating ledger rows', async () => {
  await as(U.worker, async () => {
    await q(`update feed_consumption set quantity = 40 where farm_id=$1`, [farm]);
    assert.equal((await q(`select current_stock::float s from inventory_stock where id=$1`, [invItem]))[0].s, 555);
    await q(`update feed_consumption set deleted_at = now() where farm_id=$1`, [farm]);
    assert.equal((await q(`select current_stock::float s from inventory_stock where id=$1`, [invItem]))[0].s, 595);
    await q(`update feed_consumption set deleted_at = null, quantity = 50 where farm_id=$1`, [farm]);
    assert.equal((await q(`select current_stock::float s from inventory_stock where id=$1`, [invItem]))[0].s, 545);
  });
});

await test('consumption dropping stock below minimum raises one alert, not many', async () => {
  await as(U.worker, async () => {
    for (let i = 0; i < 3; i++)
      await q(`insert into feed_consumption(farm_id,consumption_date,feed_item_id,quantity) values ($1,'2026-12-16',$2,150)`, [farm, feedItem]);
  });
  assert.equal((await q(`select 1 from stock_alerts where item_id=$1 and status='open'`, [invItem])).length, 1);
  assert.equal((await q(`select 1 from stock_alerts where item_id=$1`, [invItem])).length, 2); // one resolved earlier + one open now
});

await test('milk sales to two buyers; operating profit does not double count feed purchases', async () => {
  await as(U.accountant, async () => {
    [{ id: cust1 }] = await q(`insert into customers(farm_id,name,kind,default_price_per_litre) values ($1,'Home','home',60) returning id`, [farm]);
    [{ id: cust2 }] = await q(`insert into customers(farm_id,name,kind,default_price_per_litre) values ($1,'KMF Collection Centre','collection_centre',42) returning id`, [farm]);
    await q(`insert into milk_sales(farm_id,customer_id,sale_date,litres,price_per_litre) values ($1,$2,'2026-12-15',2,60)`, [farm, cust1]);
    await q(`insert into milk_sales(farm_id,customer_id,sale_date,litres,price_per_litre,transport_charges) values ($1,$2,'2026-12-15',10,42,20)`, [farm, cust2]);
    // salary: operating; "Dry fodder" expense: inventory-linked, excluded from operating; machinery purchase: capital, excluded
    await q(`insert into expenses(farm_id,expense_date,category_id,amount)
             select $1,'2026-12-15',id,300 from expense_categories where farm_id=$1 and name='Daily wages'`, [farm]);
    await q(`insert into expenses(farm_id,expense_date,category_id,amount)
             select $1,'2026-12-15',id,5000 from expense_categories where farm_id=$1 and name='Dry fodder'`, [farm]);
    await q(`insert into expenses(farm_id,expense_date,category_id,amount)
             select $1,'2026-12-15',id,90000 from expense_categories where farm_id=$1 and is_capital`, [farm]);
    const d = (await q(`select * from v_daily_summary where day='2026-12-15'`))[0];
    assert.equal(+d.milk_litres, 19.5);
    assert.equal(+d.milk_sold_litres, 12);
    assert.equal(+d.milk_revenue, 120 + 420 - 20);
    // feed: 50 kg consumed (edited back to 50) at avg cost, plus nothing for the 500kg purchase itself
    const avg = +(await q(`select avg_cost c from item_costs`, []).catch(() => [{ c: 0 }]))[0]?.c;
    assert.equal(+d.other_expenses, 300);
    assert.ok(Math.abs(+d.feed_cost - 50 * avg) < 0.05, `feed cost ${d.feed_cost} vs ${50 * avg}`);
    assert.ok(+d.feed_cost < 700, 'purchase must not show as expense');
    assert.equal(+d.operating_profit, +(520 - d.feed_cost - 300).toFixed(2));
  });
  await as(U.manager, async () => {
    assert.equal((await q(`select * from v_daily_summary`)).length, 0);   // manager has no finance.view
    assert.equal((await q(`select * from v_daily_milk where day='2026-12-15'`)).length, 1);
  });
});

await test('only the owner can approve a purchase order', async () => {
  let po;
  await as(U.manager, async () => {
    [{ id: po }] = await q(`insert into purchase_orders(farm_id) values ($1) returning id`, [farm]);
  });
  await fails(U.manager, `update purchase_orders set status='approved' where id=$1`, [po], /only the owner/);
  await as(U.owner, async () => {
    await q(`update purchase_orders set status='approved' where id=$1`, [po]);
    const r = await q(`select approved_by from purchase_orders where id=$1`, [po]);
    assert.equal(r[0].approved_by, U.owner);
  });
});

await test('calf can be promoted to the cow register; pregnancy dates default', async () => {
  await as(U.manager, async () => {
    const [{ id: calf }] = await q(`insert into calves(farm_id,date_of_birth,gender,mother_cow_id) values ($1,'2026-11-01','female',$2) returning id`, [farm, cow1]);
    const [{ promote_calf: newCow }] = await q(`select promote_calf($1)`, [calf]);
    const c = (await q(`select status, mother_cow_id from cows where id=$1`, [newCow]))[0];
    assert.equal(c.status, 'heifer');
    assert.equal(c.mother_cow_id, cow1);
    const [{ id: ins }] = await q(`insert into insemination_records(farm_id,cow_id,insemination_date,method) values ($1,$2,'2026-12-01','artificial') returning id`, [farm, cow1]);
    const p = (await q(`insert into pregnancy_records(farm_id,cow_id,insemination_id,insemination_date) values ($1,$2,$3,'2026-12-01') returning to_char(confirmation_due_date,'YYYY-MM-DD') c, to_char(expected_calving_date,'YYYY-MM-DD') e`, [farm, cow1, ins]))[0];
    assert.equal(p.c, '2027-01-15');
    assert.equal(p.e, '2027-09-10');
  });
});

await test('audit log captures who changed what', async () => {
  await as(U.owner, async () => {
    await q(`update cows set name='Lakshmi II' where id=$1`, [cow1]);
    const r = await q(`select user_id, old_values->>'name' o, new_values->>'name' n from audit_logs where table_name='cows' and record_id=$1 and action='UPDATE'`, [cow1]);
    assert.equal(r[0].user_id, U.owner);
    assert.equal(r[0].o, 'Lakshmi');
    assert.equal(r[0].n, 'Lakshmi II');
  });
});

await test('recurring expenses generate once per due month', async () => {
  await q(`insert into recurring_expenses(farm_id,category_id,description,amount,day_of_month,next_run_date)
           select $1,id,'Worker salary',12000,1,'2026-11-01' from expense_categories where farm_id=$1 and name='Salaries'`, [farm]);
  const n = (await q(`select run_recurring_expenses('2026-12-16') n`))[0].n;
  assert.equal(n, 2);       // 1 Nov and 1 Dec
  assert.equal((await q(`select run_recurring_expenses('2026-12-16') n`))[0].n, 0);
});

await test('stage 2: alert -> PO -> owner approval -> partial then full delivery -> payments -> statuses', async () => {
  // bring fodder below minimum again: current stock is below 150 from earlier consumption test
  const alert = (await q(`select id from stock_alerts where item_id=$1 and status='open'`, [invItem]))[0];
  assert.ok(alert, 'open alert expected');
  let po, sup, pur1, pur2;
  await as(U.manager, async () => {
    sup = (await q(`select id from suppliers where farm_id=$1 limit 1`, [farm]))[0]?.id;
    await q(`update inventory_items set preferred_supplier_id=$2 where id=$1`, [invItem, sup]);
    po = (await q(`select create_po_from_alert($1) id`, [alert.id]))[0].id;
    const items = await q(`select ordered_qty::float q, est_unit_price::float p from purchase_order_items where po_id=$1`, [po]);
    assert.equal(items[0].q, 500);
    assert.equal(items[0].p, 13);                                     // last landed price
  });
  await fails(U.manager, `select create_po_from_alert($1)`, [alert.id], /already exists/);
  await fails(U.manager, `select create_purchase_from_po($1)`, [po], /approved first/);
  await as(U.owner, async () => { await q(`update purchase_orders set status='approved' where id=$1`, [po]); });

  await as(U.accountant, async () => {
    pur1 = (await q(`select create_purchase_from_po($1) id`, [po]))[0].id;
    await q(`update purchase_items set quantity=300, unit_price=11 where purchase_id=$1`, [pur1]);   // partial delivery
    await q(`update purchases set shipping_cost=300 where id=$1`, [pur1]);
    await q(`select receive_purchase($1)`, [pur1]);
    assert.equal((await q(`select status from purchase_orders where id=$1`, [po]))[0].status, 'partial');
    await fails2(`update purchase_items set quantity=1 where purchase_id='${pur1}'`, /already received/);
    pur2 = (await q(`select create_purchase_from_po($1) id`, [po]))[0].id;
    assert.equal((await q(`select quantity::float q from purchase_items where purchase_id=$1`, [pur2]))[0].q, 200);
    await q(`select receive_purchase($1)`, [pur2]);
    assert.equal((await q(`select status from purchase_orders where id=$1`, [po]))[0].status, 'received');

    // landed cost of pur1 = 300*11 + 300 = 3600; pay in two parts
    await q(`insert into payments(farm_id,direction,supplier_id,purchase_id,payment_date,amount) values ($1,'out',$2,$3,'2026-12-16',1000)`, [farm, sup, pur1]);
    assert.equal((await q(`select payment_status s from purchases where id=$1`, [pur1]))[0].s, 'partial');
    await fails2(`insert into payments(farm_id,direction,supplier_id,purchase_id,payment_date,amount) values ('${farm}','out','${sup}','${pur1}','2026-12-16',9999)`, /exceeds/);
    await q(`insert into payments(farm_id,direction,supplier_id,purchase_id,payment_date,amount) values ($1,'out',$2,$3,'2026-12-16',2600)`, [farm, sup, pur1]);
    assert.equal((await q(`select payment_status s from purchases where id=$1`, [pur1]))[0].s, 'paid');
    const bal = (await q(`select billed::float b, paid::float p, outstanding::float o from v_supplier_balances where supplier_id=$1`, [sup]))[0];
    assert.equal(bal.p, 3600);
    assert.ok(bal.o > 0 && Math.abs(bal.b - bal.p - bal.o) < 0.01);   // pur2 still unpaid
  });
  assert.equal((await q(`select 1 from stock_alerts where item_id=$1 and status='open'`, [invItem])).length, 0, 'alert resolved by delivery');
});

await test('stage 2: customer receipts update sale status; monthly P&L and cash flow', async () => {
  await as(U.accountant, async () => {
    const sale = (await q(`select id, net_amount::float n from milk_sales where customer_id=$1`, [cust2]))[0];   // KMF: 10 x 42 - 20 = 400
    assert.equal(sale.n, 400);
    await q(`insert into payments(farm_id,direction,customer_id,milk_sale_id,payment_date,amount) values ($1,'in',$2,$3,'2026-12-16',150)`, [farm, cust2, sale.id]);
    assert.equal((await q(`select payment_status s from milk_sales where id=$1`, [sale.id]))[0].s, 'partial');
    const cb = (await q(`select outstanding::float o from v_customer_balances where customer_id=$1`, [cust2]))[0];
    assert.equal(cb.o, 250);
    const m = (await q(`select * from v_monthly_summary where month='2026-12-01'`))[0];
    assert.equal(+m.milk_revenue, 520);
    assert.equal(+m.other_expenses, 300 + 12000);                       // wages + December salary run from recurring test
    const c = (await q(`select * from v_monthly_cash where month='2026-12-01'`))[0];
    assert.equal(+c.receipts, 150);
    assert.equal(+c.supplier_payments, 3600);
    assert.ok(+c.expenses_paid >= 300 + 5000 + 90000);                  // cash out includes fodder expense and machinery
    const brk = await q(`select category, counted_in_operating from v_expense_breakdown where month='2026-12-01'`);
    assert.equal(brk.find(b => b.category === 'Dry fodder').counted_in_operating, false);
    assert.equal(brk.find(b => b.category === 'Daily wages').counted_in_operating, true);
  });
  await as(U.manager, async () => {
    assert.equal((await q(`select * from v_monthly_summary`)).length, 0);
    assert.equal((await q(`select * from v_monthly_cash`)).length, 0);
  });
});

await test('breeding: insemination -> pending check -> confirm -> calving creates calf and updates cow', async () => {
  await as(U.worker, async () => {
    const r = await db.query(`insert into insemination_records(farm_id,cow_id,insemination_date,method) values ($1,$2,'2026-10-01','artificial')`, [farm, cow2]).catch(e => e);
    assert.ok(r instanceof Error, 'worker may not record insemination');
  });
  let pr;
  await as(U.manager, async () => {
    await q(`insert into insemination_records(farm_id,cow_id,insemination_date,method,bull_semen_details) values ($1,$2,'2026-10-01','artificial','HF bull 123')`, [farm, cow2]);
    pr = (await q(`select id, status, to_char(confirmation_due_date,'YYYY-MM-DD') d from pregnancy_records where cow_id=$1`, [cow2]))[0];
    assert.equal(pr.status, 'pending');
    assert.equal(pr.d, '2026-11-15');
    const due = await q(`select * from v_upcoming_breeding where cow_id=$1`, [cow2]);
    assert.equal(due.length, 1);
    await q(`select confirm_pregnancy($1, true, '2026-11-20')`, [pr.id]);
    await fails2(`select confirm_pregnancy('${pr.id}', false)`, /already recorded/);
    const before = (await q(`select lactation_no n from cows where id=$1`, [cow2]))[0].n;
    await q(`select record_calving($1,'2027-07-10','live_birth',$2,true,'female',28)`, [cow2, pr.id]);
    assert.equal((await q(`select status from pregnancy_records where id=$1`, [pr.id]))[0].status, 'calved');
    assert.equal((await q(`select lactation_no n from cows where id=$1`, [cow2]))[0].n, before + 1);
    const calf = (await q(`select sire_details s, mother_cow_id m from calves where date_of_birth='2027-07-10'`))[0];
    assert.equal(calf.s, 'HF bull 123');
    assert.equal(calf.m, cow2);
    await fails2(`select record_calving('${cow2}','2027-07-11','stillbirth',null,true,'male')`, /live birth/);
  });
});

await test('assets: servicing posts one expense and schedules the next service', async () => {
  await as(U.manager, async () => {
    const [{ id: a }] = await q(`insert into assets(farm_id,name,service_interval_days) values ($1,'Milking machine',90) returning id`, [farm]);
    await q(`insert into asset_maintenance(farm_id,asset_id,service_date,description,cost,performed_by) values ($1,$2,'2026-12-10','Pulsator replaced',1500,'Raju Mechanic')`, [farm, a]);
    const e = await q(`select amount::float a, asset_id from expenses where asset_id=$1`, [a]);
    assert.equal(e.length, 1);
    assert.equal(e[0].a, 1500);
    const as_ = (await q(`select to_char(next_service_date,'YYYY-MM-DD') n from assets where id=$1`, [a]))[0];
    assert.equal(as_.n, '2027-03-10');
    assert.equal((await q(`select * from v_asset_service_due where asset_id=$1`, [a])).length, 1);
  });
});

console.log(`\n${passed} passed${process.exitCode ? ', with failures' : ''}`);
