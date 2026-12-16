'use client';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { inr, num } from '@/lib/format';
import { Msg } from '@/components/ui';

type M = { month: string; milk_litres: number; milk_revenue: number; feed_cost: number; other_expenses: number; total_expenses: number;
           operating_profit: number; cost_per_litre: number | null; profit_per_litre: number | null };
type C = { month: string; receipts: number; supplier_payments: number; expenses_paid: number; net_cash: number };
type B = { month: string; group_name: string; category: string; amount: number; counted_in_operating: boolean };

export default function ReportsPage() {
  const { t } = useT();
  const [sel, setSel] = useState<string>('');
  const { data, error } = useAsync(async () => {
    const [m, c, b] = await Promise.all([
      supabase.from('v_monthly_summary').select('*').order('month', { ascending: false }).limit(12),
      supabase.from('v_monthly_cash').select('*').order('month', { ascending: false }).limit(12),
      supabase.from('v_expense_breakdown').select('*').order('month', { ascending: false }),
    ]);
    return { m: ok(m) as M[], c: ok(c) as C[], b: ok(b) as B[] };
  }, []);
  if (error) return <Msg error={error} />;
  if (!data) return <p>{t('loading')}</p>;
  const month = sel || data.m[0]?.month || '';
  const label = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

  return (
    <>
      <h2>{t('reports')}</h2>
      <p className="muted">{t('accrual_note')}</p>
      <div className="card">
        <table>
          <thead><tr><th>{t('month')}</th><th className="r">{t('litres')}</th><th className="r">{t('revenue')}</th><th className="r">{t('feed_cost')}</th>
            <th className="r">{t('other_expenses')}</th><th className="r">{t('profit')}</th><th className="r">{t('cost_per_litre')}</th><th className="r">{t('profit_per_litre')}</th></tr></thead>
          <tbody>{data.m.map(r => (
            <tr key={r.month}><td>{label(r.month)}</td><td className="r">{num(r.milk_litres)}</td><td className="r">{inr(r.milk_revenue)}</td>
              <td className="r">{inr(r.feed_cost)}</td><td className="r">{inr(r.other_expenses)}</td>
              <td className="r" style={{ color: Number(r.operating_profit) < 0 ? 'var(--red)' : undefined }}>{inr(r.operating_profit)}</td>
              <td className="r">{r.cost_per_litre != null ? inr(r.cost_per_litre) : '—'}</td><td className="r">{r.profit_per_litre != null ? inr(r.profit_per_litre) : '—'}</td></tr>))}</tbody>
        </table>
      </div>
      <div className="card">
        <h3>{t('cash_flow')}</h3>
        <table>
          <thead><tr><th>{t('month')}</th><th className="r">{t('receipts')}</th><th className="r">{t('supplier_payments')}</th><th className="r">{t('expenses_paid')}</th><th className="r">{t('net_cash')}</th></tr></thead>
          <tbody>{data.c.map(r => (
            <tr key={r.month}><td>{label(r.month)}</td><td className="r">{inr(r.receipts)}</td><td className="r">{inr(r.supplier_payments)}</td>
              <td className="r">{inr(r.expenses_paid)}</td><td className="r">{inr(r.net_cash)}</td></tr>))}</tbody>
        </table>
      </div>
      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>{t('expense_breakdown')}</h3>
          <select value={month} onChange={e => setSel(e.target.value)}>
            {[...new Set(data.b.map(b => b.month))].map(mo => <option key={mo} value={mo}>{label(mo)}</option>)}</select></div>
        <table><tbody>{data.b.filter(b => b.month === month).map((b, i) => (
          <tr key={i}><td>{b.group_name} · {b.category}</td><td className="r">{inr(b.amount)}</td>
            <td>{!b.counted_in_operating && <span className="badge">{t('not_in_profit')}</span>}</td></tr>))}</tbody></table>
      </div>
    </>
  );
}
