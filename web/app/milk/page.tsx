'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { num, today } from '@/lib/format';
import { Msg } from '@/components/ui';

type CowLite = { id: string; cow_code: string; name: string | null };
type Row = { id?: string; morning: string; evening: string; extra: string };

export default function MilkPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [day, setDay] = useState(today());
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});

  const { data, error, reload } = useAsync(async () => {
    const [cows, prod, sales] = await Promise.all([
      supabase.from('cows').select('id,cow_code,name').in('status', ['lactating', 'pregnant']).is('deleted_at', null).order('cow_code'),
      supabase.from('milk_production').select('id,cow_id,morning_litres,evening_litres,extra_litres').eq('production_date', day).is('deleted_at', null),
      can('sales.view') ? supabase.from('milk_sales').select('litres').eq('sale_date', day).is('deleted_at', null)
                        : Promise.resolve({ data: [], error: null }),
    ]);
    return { cows: ok(cows) as CowLite[],
             prod: ok(prod) as { id: string; cow_id: string; morning_litres: number; evening_litres: number; extra_litres: number }[],
             sold: (ok(sales as { data: { litres: number }[]; error: null }) as { litres: number }[]).reduce((a, s) => a + Number(s.litres), 0) };
  }, [day]);

  useEffect(() => {
    if (!data) return;
    const next: Record<string, Row> = {};
    for (const c of data.cows) {
      const p = data.prod.find(p => p.cow_id === c.id);
      next[c.id] = p ? { id: p.id, morning: String(p.morning_litres || ''), evening: String(p.evening_litres || ''), extra: String(p.extra_litres || '') }
                     : { morning: '', evening: '', extra: '' };
    }
    setRows(next);
  }, [data]);

  const set = (id: string, k: keyof Row, v: string) => setRows(r => ({ ...r, [id]: { ...r[id], [k]: v } }));
  const total = (r: Row) => (Number(r.morning) || 0) + (Number(r.evening) || 0) + (Number(r.extra) || 0);
  const farmTotal = Object.values(rows).reduce((a, r) => a + total(r), 0);

  async function saveAll() {
    setMsg({});
    for (const [cowId, r] of Object.entries(rows)) {
      if (!r.id && total(r) === 0) continue;                       // nothing entered, nothing stored
      const values = { morning_litres: Number(r.morning) || 0, evening_litres: Number(r.evening) || 0, extra_litres: Number(r.extra) || 0 };
      const res = r.id
        ? await supabase.from('milk_production').update(values).eq('id', r.id)
        : await supabase.from('milk_production').insert({ farm_id: me!.farmId, cow_id: cowId, production_date: day, ...values });
      if (res.error) { setMsg({ error: res.error.message }); return; }
    }
    setMsg({ ok: t('saved') });
    reload();
  }

  if (error) return <Msg error={error} />;
  return (
    <>
      <h2>{t('milk_entry')}</h2>
      <div className="row">
        <input type="date" value={day} max={today()} onChange={e => setDay(e.target.value)} />
        <strong>{t('farm_total')}: {num(farmTotal, 2)} L</strong>
        {can('sales.view') && data && (
          <span className="muted">{t('sold')}: {num(data.sold, 2)} L · {t('unaccounted')}: {num(farmTotal - data.sold, 2)} L</span>)}
      </div>
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('name')}</th><th className="r">{t('morning')}</th><th className="r">{t('evening')}</th>
            <th className="r">{t('extra')}</th><th className="r">{t('total')}</th></tr></thead>
          <tbody>{data?.cows.map(c => {
            const r = rows[c.id]; if (!r) return null;
            return (
              <tr key={c.id}>
                <td>{c.cow_code}</td><td>{c.name}</td>
                {(['morning', 'evening', 'extra'] as const).map(k => (
                  <td className="r" key={k}><input className="num" type="number" inputMode="decimal" min={0} max={99} step="0.1"
                    value={r[k]} onChange={e => set(c.id, k, e.target.value)} /></td>))}
                <td className="r">{num(total(r), 2)}</td>
              </tr>);
          })}</tbody>
        </table>
      </div>
      {can('milk.write') && <button className="primary" onClick={saveAll}>{t('save_all')}</button>}
      <Msg error={msg.error} ok={msg.ok} />
    </>
  );
}
