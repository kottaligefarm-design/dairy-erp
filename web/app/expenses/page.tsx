'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { addDays, inr, today } from '@/lib/format';
import { Field, Msg } from '@/components/ui';
import { FileAttach, FileLink } from '@/components/Files';
import { exportXlsx } from '@/lib/export';

type Cat = { id: string; group_name: string; name: string; is_inventory_linked: boolean; is_capital: boolean };
type Exp = { id: string; expense_no: string; expense_date: string; amount: number; description: string | null; paid_to: string | null;
             payment_mode: string; receipt_path: string | null; expense_categories: { name: string } | null };

export default function ExpensesPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const [catId, setCatId] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const { data, error, reload } = useAsync(async () => {
    const [cats, exps] = await Promise.all([
      supabase.from('expense_categories').select('*').eq('is_active', true).order('group_name').order('name'),
      supabase.from('expenses').select('id,expense_no,expense_date,amount,description,paid_to,payment_mode,receipt_path, expense_categories(name)')
        .is('deleted_at', null).gte('expense_date', addDays(today(), -30)).order('expense_date', { ascending: false }),
    ]);
    return { cats: ok(cats) as Cat[], exps: ok(exps) as unknown as Exp[] };
  }, []);
  const cat = data?.cats.find(c => c.id === catId);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const row = {
      farm_id: me!.farmId, expense_date: String(f.get('date')), category_id: catId, amount: Number(f.get('amount')),
      description: (f.get('description') as string) || null, paid_to: (f.get('paid_to') as string) || null,
      payment_mode: f.get('mode'), receipt_path: receipt,
    };
    // Warn about possible duplicates; the user decides, nothing is deleted automatically.
    const dup = await supabase.rpc('find_duplicate_expenses', { p_date: row.expense_date, p_category: row.category_id, p_amount: row.amount, p_paid_to: row.paid_to });
    if ((dup.data?.length ?? 0) > 0 && !confirm(t('duplicate_warning'))) return;
    const { error } = await supabase.from('expenses').insert(row);
    if (error) setErr(error.message); else { setErr(null); form.reset(); setCatId(''); setReceipt(null); reload(); }
  }

  return (
    <>
      <div className="row"><h2 style={{ margin: 0 }}>{t('expenses')}</h2>
        <button className="link" onClick={() => exportXlsx('expenses', [{ name: 'Expenses', rows: data?.exps ?? [], columns: [
          { header: 'No', value: r => r.expense_no }, { header: 'Date', value: r => r.expense_date }, { header: 'Category', value: r => r.expense_categories?.name },
          { header: 'Description', value: r => r.description }, { header: 'Paid to', value: r => r.paid_to }, { header: 'Mode', value: r => r.payment_mode },
          { header: 'Amount (INR)', value: r => Number(r.amount) }] }])}>{t('export_excel')}</button></div>
      <Msg error={error ?? err} />
      {can('expenses.write') && (
        <form className="card form" onSubmit={add}>
          <Field label={t('date')}><input name="date" type="date" defaultValue={today()} max={today()} required /></Field>
          <Field label={t('category')}>
            <select value={catId} onChange={e => setCatId(e.target.value)} required><option value="">—</option>
              {data?.cats.map(c => <option key={c.id} value={c.id}>{c.group_name} · {c.name}</option>)}</select></Field>
          <Field label={t('amount')}><input name="amount" type="number" min="0.01" step="0.01" required /></Field>
          <Field label={t('payment_mode')}>
            <select name="mode"><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option>
              <option value="cheque">Cheque</option><option value="credit">Credit</option></select></Field>
          <Field label={t('paid_to')}><input name="paid_to" /></Field>
          <Field label={t('description')}><input name="description" /></Field>
          <FileAttach bucket="receipts" label={t('attach_receipt')} onUploaded={setReceipt} />
          <button className="primary">{t('add_expense')}</button>
          {cat?.is_inventory_linked && <div className="muted" style={{ gridColumn: '1 / -1' }}>{t('inventory_linked_note')}</div>}
        </form>
      )}
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('date')}</th><th>{t('category')}</th><th>{t('description')}</th><th>{t('paid_to')}</th><th className="r">{t('amount')}</th><th /></tr></thead>
          <tbody>{data?.exps.map(x => (
            <tr key={x.id}><td>{x.expense_no}</td><td>{x.expense_date}</td><td>{x.expense_categories?.name}</td>
              <td>{x.description}</td><td>{x.paid_to}</td><td className="r">{inr(x.amount)}</td><td><FileLink bucket="receipts" path={x.receipt_path}>📎</FileLink></td></tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}
