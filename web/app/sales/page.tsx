'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT, type TKey } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { addDays, inr, num, today } from '@/lib/format';
import { Field, Msg } from '@/components/ui';
import { exportXlsx } from '@/lib/export';

type Customer = { id: string; name: string; kind: string; default_price_per_litre: number | null };
type Bal = { customer_id: string; billed: number; received: number; outstanding: number };
type Sale = { id: string; sale_date: string; litres: number; price_per_litre: number; transport_charges: number;
              other_deductions: number; net_amount: number; payment_status: string; customers: { name: string } | null };

export default function SalesPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState('');
  const [price, setPrice] = useState('');
  const { data, error, reload } = useAsync(async () => {
    const [cust, sales, bal] = await Promise.all([
      supabase.from('customers').select('id,name,kind,default_price_per_litre').is('deleted_at', null).order('name'),
      supabase.from('milk_sales').select('*, customers(name)').is('deleted_at', null).gte('sale_date', addDays(today(), -30)).order('sale_date', { ascending: false }),
      supabase.from('v_customer_balances').select('customer_id,billed,received,outstanding'),
    ]);
    return { customers: ok(cust) as Customer[], sales: ok(sales) as unknown as Sale[], bal: ok(bal) as Bal[] };
  }, []);
  const canWrite = can('sales.write');

  function pick(id: string) {
    setCustomerId(id);
    const c = data?.customers.find(c => c.id === id);
    if (c?.default_price_per_litre != null) setPrice(String(c.default_price_per_litre));
  }
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.from('milk_sales').insert({
      farm_id: me!.farmId, customer_id: customerId, sale_date: f.get('date'), litres: Number(f.get('litres')),
      price_per_litre: Number(price), transport_charges: Number(f.get('transport') || 0),
      other_deductions: Number(f.get('deductions') || 0), payment_status: f.get('payment_status'),
    });
    if (error) setErr(error.message); else { setErr(null); e.currentTarget.reset(); setCustomerId(''); setPrice(''); reload(); }
  }

  async function addBuyer(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const { error } = await supabase.from('customers').insert({
      farm_id: me!.farmId, name: f.get('name'), kind: f.get('kind'),
      default_price_per_litre: f.get('price') ? Number(f.get('price')) : null,
    });
    if (error) setErr(error.message); else { setErr(null); form.reset(); reload(); }
  }
  async function receiveMoney(sale: Sale, customer: Customer | undefined) {
    const amt = Number(prompt(t('amount')));
    if (!amt || amt <= 0 || !customer) return;
    const { error } = await supabase.from('payments').insert({
      farm_id: me!.farmId, direction: 'in', customer_id: customer.id, milk_sale_id: sale.id, payment_date: today(), amount: amt, method: 'cash',
    });
    if (error) setErr(error.message); else { setErr(null); reload(); }
  }

  return (
    <>
      <div className="row"><h2 style={{ margin: 0 }}>{t('sales')}</h2>
        <button className="link" onClick={() => exportXlsx('milk-sales', [{ name: 'Milk sales', rows: data?.sales ?? [], columns: [
          { header: 'Date', value: r => r.sale_date }, { header: 'Buyer', value: r => r.customers?.name }, { header: 'Litres', value: r => Number(r.litres) },
          { header: 'Price/L', value: r => Number(r.price_per_litre) }, { header: 'Transport', value: r => Number(r.transport_charges) },
          { header: 'Deductions', value: r => Number(r.other_deductions) }, { header: 'Net amount', value: r => Number(r.net_amount) },
          { header: 'Payment', value: r => r.payment_status }] }])}>{t('export_excel')}</button></div>
      <Msg error={error ?? err} />
      <div className="grid">
        {data?.customers.map(c => {
          const b = data.bal.find(b => b.customer_id === c.id);
          return (<div className="card kpi" key={c.id} style={{ marginBottom: 0 }}>
            <div className="label">{c.name} · {inr(c.default_price_per_litre)}/L</div>
            <div className="value">{inr(b?.outstanding)}</div><div className="muted">{t('outstanding')}</div></div>);
        })}
      </div>
      {canWrite && (
        <form className="card form" onSubmit={addBuyer}>
          <Field label={t('name')}><input name="name" required /></Field>
          <Field label={t('kind')}><select name="kind"><option value="home">Home</option><option value="collection_centre">Collection centre</option><option value="other">Other</option></select></Field>
          <Field label={t('price_per_litre')}><input name="price" type="number" min="0" step="0.01" /></Field>
          <button className="primary">{t('add_buyer')}</button>
        </form>
      )}
      {canWrite && (
        <form className="card form" onSubmit={add}>
          <Field label={t('date')}><input name="date" type="date" defaultValue={today()} required /></Field>
          <Field label={t('buyer')}>
            <select value={customerId} onChange={e => pick(e.target.value)} required>
              <option value="">—</option>{data?.customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></Field>
          <Field label={t('litres')}><input name="litres" type="number" step="0.1" min="0.1" required /></Field>
          <Field label={t('price_per_litre')}><input type="number" step="0.01" min="0" required value={price} onChange={e => setPrice(e.target.value)} /></Field>
          <Field label={t('transport')}><input name="transport" type="number" step="0.01" min="0" /></Field>
          <Field label={t('deductions')}><input name="deductions" type="number" step="0.01" min="0" /></Field>
          <Field label={t('payment_status')}>
            <select name="payment_status"><option value="pending">{t('pending')}</option><option value="partial">{t('partial')}</option><option value="paid">{t('paid')}</option></select></Field>
          <button className="primary">{t('add_sale')}</button>
        </form>
      )}
      <div className="card">
        <table>
          <thead><tr><th>{t('date')}</th><th>{t('buyer')}</th><th className="r">{t('litres')}</th><th className="r">{t('price_per_litre')}</th>
            <th className="r">{t('net_amount')}</th><th>{t('payment_status')}</th><th /></tr></thead>
          <tbody>{data?.sales.map(s => (
            <tr key={s.id}><td>{s.sale_date}</td><td>{s.customers?.name}</td><td className="r">{num(s.litres, 2)}</td>
              <td className="r">{inr(s.price_per_litre)}</td><td className="r">{inr(s.net_amount)}</td><td>{t(s.payment_status as TKey)}</td>
              <td>{canWrite && s.payment_status !== 'paid' &&
                <button className="link" onClick={() => receiveMoney(s, data.customers.find(c => c.name === s.customers?.name))}>{t('receive_money')}</button>}</td></tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}
