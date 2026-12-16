'use client';
import { use } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useT, type TKey } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { addDays, num, shortDate, today } from '@/lib/format';
import type { Cow } from '@/lib/types';
import { Kpi, Msg } from '@/components/ui';
import { FileAttach, SignedImg } from '@/components/Files';
import { useAuth } from '@/lib/auth';

type Prod = { production_date: string; morning_litres: number; evening_litres: number; extra_litres: number; total_litres: number };
type Hist = { id: string; old_status: string | null; new_status: string; changed_at: string };

export default function CowProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useT();
  const { can } = useAuth();
  const { data, error, reload } = useAsync(async () => {
    const [cow, prod, hist] = await Promise.all([
      supabase.from('cows').select('*').eq('id', id).single(),
      supabase.from('milk_production').select('production_date,morning_litres,evening_litres,extra_litres,total_litres')
        .eq('cow_id', id).is('deleted_at', null).gte('production_date', addDays(today(), -29)).order('production_date'),
      supabase.from('cow_status_history').select('*').eq('cow_id', id).order('changed_at', { ascending: false }),
    ]);
    return { cow: ok(cow) as unknown as Cow, prod: ok(prod) as Prod[], hist: ok(hist) as Hist[] };
  }, [id]);

  if (error) return <Msg error={error} />;
  if (!data) return <p>{t('loading')}</p>;
  const { cow, prod, hist } = data;
  const totals = prod.map(p => Number(p.total_litres));
  const sum = totals.reduce((a, b) => a + b, 0);
  const chart = prod.map(p => ({ day: shortDate(p.production_date), litres: Number(p.total_litres) }));

  return (
    <>
      <h2>{cow.cow_code} · {cow.name}</h2>
      <div className="row">
        <SignedImg bucket="cow-photos" path={(cow as Cow & { photo_path?: string | null }).photo_path ?? null} />
        {can('cows.write') && <FileAttach bucket="cow-photos" label={t('cow_photo')} onUploaded={async p => {
          await supabase.from('cows').update({ photo_path: p }).eq('id', id); reload(); }} />}
      </div>
      <div className="grid">
        <Kpi label={t('status')} value={t(('st_' + cow.status) as TKey)} />
        <Kpi label={t('breed')} value={cow.breed ?? '—'} />
        <Kpi label={t('last30') + ' (L)'} value={num(sum)} />
        <Kpi label="Avg / day (L)" value={num(totals.length ? sum / totals.length : 0)} />
        <Kpi label="Best day (L)" value={num(Math.max(0, ...totals))} />
      </div>
      <div className="card">
        <h3>{t('milk_trend')}</h3>
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={chart}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="day" /><YAxis /><Tooltip />
            <Line dataKey="litres" stroke="#1f7a4d" strokeWidth={2} /></LineChart>
        </ResponsiveContainer>
      </div>
      <div className="card">
        <h3>{t('history')}</h3>
        <table><tbody>{hist.map(h => (
          <tr key={h.id}><td>{new Date(h.changed_at).toLocaleString('en-IN')}</td>
            <td>{h.old_status ? t(('st_' + h.old_status) as TKey) + ' → ' : ''}{t(('st_' + h.new_status) as TKey)}</td></tr>))}
        </tbody></table>
      </div>
    </>
  );
}
