'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { inr, num } from '@/lib/format';
import { Field, Msg } from '@/components/ui';
import { exportXlsx } from '@/lib/export';

type Stock = { id: string; item_code: string; name: string; kind: string; unit: string; current_stock: number; min_stock: number;
               reorder_qty: number; below_minimum: boolean; days_to_stockout: number | null };
type Txn = { id: string; txn_date: string; txn_type: string; quantity: number; unit_cost: number | null; reason: string | null;
             inventory_items: { name: string; unit: string } | null };

const FEED_CATS = ['dry_fodder', 'green_fodder', 'silage', 'concentrate', 'cattle_feed', 'mineral_mixture', 'oil_cake', 'wheat_bran', 'maize', 'supplement', 'other'];
const KINDS = ['feed', 'medicine', 'machine_consumable', 'misc'];
const UNITS = ['kg', 'bag', 'tonne', 'litre', 'piece', 'set', 'box'];

export default function InventoryPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [kind, setKind] = useState('feed');
  const [err, setErr] = useState<string | null>(null);
  const showLedger = can('inventory.ledger');
  const canWrite = can('inventory.write');

  const { data, error, reload } = useAsync(async () => {
    const [stock, ledger] = await Promise.all([
      supabase.from('inventory_stock').select('*').order('name'),
      showLedger ? supabase.from('inventory_transactions').select('id,txn_date,txn_type,quantity,unit_cost,reason, inventory_items(name,unit)')
        .order('created_at', { ascending: false }).limit(30) : Promise.resolve({ data: [], error: null }),
    ]);
    return { stock: ok(stock) as Stock[], ledger: ok(ledger as { data: unknown[]; error: null }) as unknown as Txn[] };
  }, [showLedger]);

  async function addItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const { data: item, error } = await supabase.from('inventory_items').insert({
      farm_id: me!.farmId, name: f.get('name'), kind: f.get('kind'), unit: f.get('unit'),
      min_stock: Number(f.get('min') || 0), reorder_qty: Number(f.get('reorder') || 0),
    }).select('id').single();
    if (error) return setErr(error.message);
    if (f.get('kind') === 'feed') {
      const r = await supabase.from('feed_items').insert({ farm_id: me!.farmId, inventory_item_id: item.id, feed_category: f.get('feed_category') });
      if (r.error) return setErr(r.error.message);
    }
    const opening = Number(f.get('opening') || 0);
    if (opening > 0) {
      const r = await supabase.from('inventory_transactions').insert({ farm_id: me!.farmId, item_id: item.id, txn_type: 'opening', quantity: opening, reason: 'Opening stock' });
      if (r.error) return setErr(r.error.message);
    }
    setErr(null); form.reset(); reload();
  }

  async function adjust(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const { error } = await supabase.from('inventory_transactions').insert({
      farm_id: me!.farmId, item_id: f.get('item'), txn_type: 'adjustment', quantity: Number(f.get('qty')), reason: f.get('reason'),
    });
    if (error) setErr(error.message); else { setErr(null); form.reset(); reload(); }
  }

  const rows = (data?.stock ?? []).filter(s => kind === 'all' || s.kind === kind);
  return (
    <>
      <div className="row"><h2 style={{ margin: 0 }}>{t('inventory')}</h2>
        <button className="link" onClick={() => exportXlsx('inventory', [{ name: 'Stock', rows: data?.stock ?? [], columns: [
          { header: 'Code', value: r => r.item_code }, { header: 'Item', value: r => r.name }, { header: 'Type', value: r => r.kind },
          { header: 'Stock', value: r => Number(r.current_stock) }, { header: 'Unit', value: r => r.unit }, { header: 'Minimum', value: r => Number(r.min_stock) },
          { header: 'Days to stockout', value: r => r.days_to_stockout }] }])}>{t('export_excel')}</button></div>
      <Msg error={error ?? err} />
      {canWrite && (<>
        <form className="card form" onSubmit={addItem}>
          <Field label={t('name')}><input name="name" required /></Field>
          <Field label={t('kind')}><select name="kind" defaultValue="feed">{KINDS.map(k => <option key={k}>{k}</option>)}</select></Field>
          <Field label={t('feed_category')}><select name="feed_category">{FEED_CATS.map(k => <option key={k}>{k}</option>)}</select></Field>
          <Field label={t('unit')}><select name="unit">{UNITS.map(k => <option key={k}>{k}</option>)}</select></Field>
          <Field label={t('min_stock')}><input name="min" type="number" min="0" step="0.1" /></Field>
          <Field label={t('reorder_qty')}><input name="reorder" type="number" min="0" step="0.1" /></Field>
          <Field label={t('opening_stock')}><input name="opening" type="number" min="0" step="0.1" /></Field>
          <button className="primary">{t('add_item')}</button>
        </form>
        <form className="card form" onSubmit={adjust}>
          <Field label={t('name')}><select name="item" required><option value="">—</option>
            {data?.stock.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label={`${t('quantity')} (+/−)`}><input name="qty" type="number" step="0.1" required /></Field>
          <Field label={t('reason')}><input name="reason" required /></Field>
          <button className="primary">{t('adjust_stock')}</button>
        </form>
      </>)}
      <div className="row">
        <select value={kind} onChange={e => setKind(e.target.value)}>
          <option value="all">—</option>{KINDS.map(k => <option key={k}>{k}</option>)}</select>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('name')}</th><th className="r">{t('current_stock')}</th><th className="r">{t('min_stock')}</th>
            <th className="r">{t('days_left')}</th><th /></tr></thead>
          <tbody>{rows.map(s => (
            <tr key={s.id}><td>{s.item_code}</td><td>{s.name}</td><td className="r">{num(s.current_stock)} {s.unit}</td>
              <td className="r">{num(s.min_stock)} {s.unit}</td><td className="r">{s.days_to_stockout ?? '—'}</td>
              <td>{s.below_minimum && <span className="badge warn">{t('low_stock')}</span>}</td></tr>))}
          </tbody>
        </table>
      </div>
      {showLedger && (
        <div className="card">
          <h3>{t('ledger')}</h3>
          <table>
            <thead><tr><th>{t('date')}</th><th>{t('name')}</th><th>{t('kind')}</th><th className="r">{t('quantity')}</th><th className="r">Unit cost</th><th>{t('reason')}</th></tr></thead>
            <tbody>{data?.ledger.map(l => (
              <tr key={l.id}><td>{l.txn_date}</td><td>{l.inventory_items?.name}</td><td>{l.txn_type}</td>
                <td className="r">{num(l.quantity)} {l.inventory_items?.unit}</td><td className="r">{l.unit_cost != null ? inr(l.unit_cost) : ''}</td><td>{l.reason}</td></tr>))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
