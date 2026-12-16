'use client';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { addDays, inr, num, shortDate, today } from '@/lib/format';
import { Kpi, Msg } from '@/components/ui';

type Herd = { lactating: number; dry: number; active_cows: number; calves: number };
type MilkDay = { day: string; milk_litres: number };
type Summary = { day: string; milk_litres: number; milk_revenue: number; feed_cost: number; other_expenses: number;
                 total_expenses: number; operating_profit: number; cost_per_litre: number | null };
type Low = { id: string; name: string; unit: string; current_stock: number; min_stock: number; reorder_qty: number; days_to_stockout: number | null };

export default function Dashboard() {
  const { can } = useAuth();
  const { t } = useT();
  const from = addDays(today(), -13);
  const finance = can('finance.view');

  const { data, error } = useAsync(async () => {
    const [herd, milk, sum, low] = await Promise.all([
      supabase.from('v_herd_counts').select('*').maybeSingle(),
      supabase.from('v_daily_milk').select('day, milk_litres').gte('day', from).order('day'),
      finance ? supabase.from('v_daily_summary').select('*').gte('day', from).order('day') : Promise.resolve({ data: [], error: null }),
      supabase.from('inventory_stock').select('id,name,unit,current_stock,min_stock,reorder_qty,days_to_stockout').eq('below_minimum', true),
    ]);
    if (herd.error) throw new Error(herd.error.message);
    return {
      herd: (herd.data ?? { lactating: 0, dry: 0, active_cows: 0, calves: 0 }) as Herd,
      milk: ok(milk) as MilkDay[], sum: ok(sum as { data: Summary[]; error: null }) as Summary[], low: ok(low) as Low[],
    };
  }, [finance]);

  if (error) return <Msg error={error} />;
  if (!data) return <p>{t('loading')}</p>;

  const td = today();
  const milkToday = Number(data.milk.find(m => m.day === td)?.milk_litres ?? 0);
  const s = data.sum.find(x => x.day === td);
  const avg = data.herd.lactating ? milkToday / data.herd.lactating : 0;
  const trend = data.milk.map(m => ({ day: shortDate(m.day), litres: Number(m.milk_litres) }));
  const fin = data.sum.map(r => ({ day: shortDate(r.day), revenue: Number(r.milk_revenue), expenses: Number(r.total_expenses) }));

  return (
    <>
      <h2>{t('dashboard')} · {t('today')}</h2>
      <div className="grid">
        <Kpi label={t('milk_today')} value={`${num(milkToday)} L`} />
        <Kpi label={t('active_cows')} value={data.herd.active_cows} />
        <Kpi label={t('lactating_cows')} value={data.herd.lactating} />
        <Kpi label={t('avg_per_cow')} value={`${num(avg)} L`} />
        {finance && <>
          <Kpi label={t('todays_revenue')} value={inr(s?.milk_revenue)} />
          <Kpi label={t('todays_expenses')} value={inr(s?.total_expenses)} />
          <Kpi label={t('profit')} value={inr(s?.operating_profit)} neg={Number(s?.operating_profit ?? 0) < 0} />
          <Kpi label={t('cost_per_litre')} value={s?.cost_per_litre != null ? inr(s.cost_per_litre) : '—'} />
        </>}
      </div>

      <div className="card">
        <h3>{t('alerts')}</h3>
        {data.low.length === 0 ? <span className="muted">{t('no_alerts')}</span> : (
          <table><thead><tr><th>{t('name')}</th><th className="r">{t('current_stock')}</th><th className="r">{t('min_stock')}</th>
            <th className="r">{t('suggested_order')}</th><th className="r">{t('days_left')}</th></tr></thead>
            <tbody>{data.low.map(l => (
              <tr key={l.id}>
                <td><span className="badge warn">{t('low_stock')}</span> <Link href="/inventory">{l.name}</Link></td>
                <td className="r">{num(l.current_stock)} {l.unit}</td><td className="r">{num(l.min_stock)} {l.unit}</td>
                <td className="r">{num(l.reorder_qty)} {l.unit}</td><td className="r">{l.days_to_stockout ?? '—'}</td>
              </tr>))}</tbody></table>
        )}
      </div>

      <div className="card">
        <h3>{t('milk_trend')}</h3>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={trend}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="day" /><YAxis /><Tooltip />
            <Line type="monotone" dataKey="litres" stroke="#1f7a4d" strokeWidth={2} /></LineChart>
        </ResponsiveContainer>
      </div>

      {finance && (
        <div className="card">
          <h3>{t('rev_vs_exp')}</h3>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={fin}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="day" /><YAxis /><Tooltip /><Legend />
              <Bar dataKey="revenue" name={t('revenue')} fill="#1f7a4d" />
              <Bar dataKey="expenses" name={t('expenses')} fill="#c0392b" /></BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  );
}
