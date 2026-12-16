'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT, type TKey } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { inr, num, today } from '@/lib/format';
import { Field, Msg } from '@/components/ui';
import { FileAttach, FileLink } from '@/components/Files';
import { exportXlsx } from '@/lib/export';

type Item = { id: string; name: string; unit: string; kind: string };
type Sup = { id: string; name: string };
type Pur = { id: string; purchase_no: string; purchase_date: string; status: string; payment_status: string; invoice_no: string | null; invoice_path: string | null; suppliers: { name: string } | null };
type Landed = { purchase_id: string; items_total: number; landed_total: number };
type Line = { item_id: string; qty: string; price: string };

const TYPE_BY_KIND: Record<string, string> = { feed: 'feed', medicine: 'medicine', machine_consumable: 'consumable', misc: 'misc' };

export default function PurchasesPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([{ item_id: '', qty: '', price: '' }]);
  const [extra, setExtra] = useState({ shipping: '', loading: '', other: '', gst: '', discount: '' });
  const { data, error, reload } = useAsync(async () => {
    const [items, sups, purs, landed] = await Promise.all([
      supabase.from('inventory_items').select('id,name,unit,kind').is('deleted_at', null).order('name'),
      supabase.from('suppliers').select('id,name').is('deleted_at', null).order('name'),
      supabase.from('purchases').select('id,purchase_no,purchase_date,status,payment_status,invoice_no,invoice_path, suppliers(name)')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(50),
      supabase.from('purchase_landed_cost').select('purchase_id,items_total,landed_total'),
    ]);
    return { items: ok(items) as Item[], sups: ok(sups) as Sup[], purs: ok(purs) as unknown as Pur[], landed: ok(landed) as Landed[] };
  }, []);

  const n = (v: string) => Number(v) || 0;
  const itemsTotal = lines.reduce((a, l) => a + n(l.qty) * n(l.price), 0);
  const extras = n(extra.shipping) + n(extra.loading) + n(extra.other) + n(extra.gst) - n(extra.discount);
  const landedTotal = itemsTotal + extras;
  const setLine = (i: number, k: keyof Line, v: string) => setLines(ls => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const valid = lines.filter(l => l.item_id && n(l.qty) > 0);
    if (valid.length === 0) return setErr('Add at least one item');
    const { data: p, error } = await supabase.from('purchases').insert({
      farm_id: me!.farmId, supplier_id: f.get('supplier') || null, purchase_date: f.get('date'), invoice_no: f.get('invoice') || null, invoice_path: invoice,
      shipping_cost: n(extra.shipping), loading_charges: n(extra.loading), other_charges: n(extra.other),
      gst_amount: n(extra.gst), discount: n(extra.discount),
    }).select('id').single();
    if (error) return setErr(error.message);
    const rows = valid.map(l => {
      const it = data!.items.find(i => i.id === l.item_id)!;
      return { farm_id: me!.farmId, purchase_id: p.id, item_id: l.item_id, item_type: TYPE_BY_KIND[it.kind] ?? 'misc',
               quantity: n(l.qty), unit: it.unit, unit_price: n(l.price) };
    });
    const r = await supabase.from('purchase_items').insert(rows);
    if (r.error) return setErr(r.error.message);
    setErr(null); setInvoice(null); setLines([{ item_id: '', qty: '', price: '' }]); setExtra({ shipping: '', loading: '', other: '', gst: '', discount: '' });
    (e.target as HTMLFormElement).reset(); reload();
  }

  async function receive(id: string) {
    if (!confirm(t('receive') + '?')) return;
    const { error } = await supabase.rpc('receive_purchase', { p_purchase: id });
    if (error) setErr(error.message); else { setErr(null); reload(); }
  }
  async function pay(p: Pur) {
    const amt = Number(prompt(t('amount')));
    if (!amt || amt <= 0) return;
    const sup = data!.sups.find(s => s.name === p.suppliers?.name);
    if (!sup) return setErr('Choose a supplier on the purchase first');
    const { error } = await supabase.from('payments').insert({
      farm_id: me!.farmId, direction: 'out', supplier_id: sup.id, purchase_id: p.id, payment_date: today(), amount: amt, method: 'cash',
    });
    if (error) setErr(error.message); else { setErr(null); reload(); }
  }

  return (
    <>
      <div className="row"><h2 style={{ margin: 0 }}>{t('purchases')}</h2>
        <button className="link" onClick={() => exportXlsx('purchases', [{ name: 'Purchases', rows: data?.purs ?? [], columns: [
          { header: 'No', value: r => r.purchase_no }, { header: 'Date', value: r => r.purchase_date }, { header: 'Supplier', value: r => r.suppliers?.name },
          { header: 'Invoice', value: r => r.invoice_no }, { header: 'Items total', value: r => Number(data?.landed.find(l => l.purchase_id === r.id)?.items_total ?? 0) },
          { header: 'Landed cost', value: r => Number(data?.landed.find(l => l.purchase_id === r.id)?.landed_total ?? 0) },
          { header: 'Status', value: r => r.status }, { header: 'Payment', value: r => r.payment_status }] }])}>{t('export_excel')}</button></div>
      <Msg error={error ?? err} />
      {can('purchases.write') && (
        <form className="card" onSubmit={submit}>
          <div className="form">
            <Field label={t('date')}><input name="date" type="date" defaultValue={today()} required /></Field>
            <Field label={t('supplier')}><select name="supplier"><option value="">—</option>
              {data?.sups.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label={t('invoice_no')}><input name="invoice" /></Field>
            <FileAttach bucket="receipts" label={t('attach_invoice')} onUploaded={setInvoice} />
          </div>
          <h4>{t('inventory')}</h4>
          {lines.map((l, i) => (
            <div className="row" key={i}>
              <select value={l.item_id} onChange={e => setLine(i, 'item_id', e.target.value)}>
                <option value="">—</option>{data?.items.map(it => <option key={it.id} value={it.id}>{it.name} ({it.unit})</option>)}</select>
              <input className="num" type="number" min="0" step="0.1" placeholder={t('quantity')} value={l.qty} onChange={e => setLine(i, 'qty', e.target.value)} />
              <input className="num" type="number" min="0" step="0.01" placeholder={t('unit_price')} value={l.price} onChange={e => setLine(i, 'price', e.target.value)} />
              <span className="muted">{inr(n(l.qty) * n(l.price))}</span>
            </div>))}
          <button type="button" className="link" onClick={() => setLines(ls => [...ls, { item_id: '', qty: '', price: '' }])}>+ {t('add_item')}</button>
          <div className="form" style={{ marginTop: 12 }}>
            {([['shipping', 'shipping'], ['loading', 'loading_charges'], ['other', 'other_charges'], ['gst', 'gst'], ['discount', 'discount']] as const).map(([k, label]) => (
              <Field key={k} label={t(label as TKey)}>
                <input type="number" min="0" step="0.01" value={extra[k]} onChange={e => setExtra(x => ({ ...x, [k]: e.target.value }))} /></Field>))}
          </div>
          <p>{t('items_total')}: <b>{inr(itemsTotal)}</b> · {t('landed_cost')}: <b>{inr(landedTotal)}</b></p>
          <button className="primary">{t('create_purchase')}</button>
        </form>
      )}
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('date')}</th><th>{t('supplier')}</th><th>{t('invoice_no')}</th>
            <th className="r">{t('items_total')}</th><th className="r">{t('landed_cost')}</th><th>{t('status')}</th><th>{t('payment_status')}</th><th /></tr></thead>
          <tbody>{data?.purs.map(p => {
            const l = data.landed.find(l => l.purchase_id === p.id);
            return (
              <tr key={p.id}><td>{p.purchase_no}</td><td>{p.purchase_date}</td><td>{p.suppliers?.name}</td><td>{p.invoice_no} <FileLink bucket="receipts" path={p.invoice_path}>📎</FileLink></td>
                <td className="r">{inr(l?.items_total)}</td><td className="r">{inr(l?.landed_total)}</td>
                <td>{p.status === 'received' ? t('received') : t('draft')}</td><td>{t(p.payment_status as TKey)}</td>
                <td>{can('purchases.write') && (<>
                  {p.status === 'draft' && <button className="link" onClick={() => receive(p.id)}>{t('receive')}</button>}{' '}
                  {p.status === 'received' && p.payment_status !== 'paid' && <button className="link" onClick={() => pay(p)}>{t('pay')}</button>}
                </>)}</td></tr>);
          })}</tbody>
        </table>
      </div>
    </>
  );
}
