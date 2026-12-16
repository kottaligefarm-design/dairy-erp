'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { addDays, num, today } from '@/lib/format';
import { Field, Msg } from '@/components/ui';

type FeedItem = { id: string; inventory_items: { name: string; unit: string } | null };
type Cons = { id: string; consumption_date: string; quantity: number; cow_group: string | null; cows_served: number | null;
              feed_items: { inventory_items: { name: string; unit: string } | null } | null };

export default function FeedPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const { data, error, reload } = useAsync(async () => {
    const [items, cons] = await Promise.all([
      supabase.from('feed_items').select('id, inventory_items(name,unit)').is('deleted_at', null),
      supabase.from('feed_consumption').select('id,consumption_date,quantity,cow_group,cows_served, feed_items(inventory_items(name,unit))')
        .is('deleted_at', null).gte('consumption_date', addDays(today(), -7)).order('consumption_date', { ascending: false }),
    ]);
    return { items: ok(items) as unknown as FeedItem[], cons: ok(cons) as unknown as Cons[] };
  }, []);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.from('feed_consumption').insert({
      farm_id: me!.farmId, consumption_date: f.get('date'), feed_item_id: f.get('item'), quantity: Number(f.get('qty')),
      mode: 'group', cow_group: f.get('group') || null, cows_served: f.get('served') ? Number(f.get('served')) : null,
    });
    if (error) setErr(error.message); else { setErr(null); e.currentTarget.reset(); reload(); }
  }

  return (
    <>
      <h2>{t('feed_entry')}</h2>
      <Msg error={error ?? err} />
      {can('feed.consume') && (
        <form className="card form" onSubmit={add}>
          <Field label={t('date')}><input name="date" type="date" defaultValue={today()} max={today()} required /></Field>
          <Field label={t('feed_item')}>
            <select name="item" required><option value="">—</option>
              {data?.items.map(i => <option key={i.id} value={i.id}>{i.inventory_items?.name} ({i.inventory_items?.unit})</option>)}</select></Field>
          <Field label={t('quantity')}><input name="qty" type="number" step="0.1" min="0.1" required /></Field>
          <Field label={t('cow_group')}>
            <select name="group"><option value="all">{t('group_all')}</option><option value="lactating">{t('st_lactating')}</option>
              <option value="dry">{t('st_dry')}</option><option value="heifer">{t('st_heifer')}</option><option value="calf">{t('st_calf')}</option></select></Field>
          <Field label={t('cows_served')}><input name="served" type="number" min="1" /></Field>
          <button className="primary">{t('save')}</button>
        </form>
      )}
      <div className="card">
        <table>
          <thead><tr><th>{t('date')}</th><th>{t('feed_item')}</th><th className="r">{t('quantity')}</th><th>{t('cow_group')}</th><th className="r">{t('cows_served')}</th></tr></thead>
          <tbody>{data?.cons.map(c => (
            <tr key={c.id}><td>{c.consumption_date}</td><td>{c.feed_items?.inventory_items?.name}</td>
              <td className="r">{num(c.quantity)} {c.feed_items?.inventory_items?.unit}</td><td>{c.cow_group}</td><td className="r">{c.cows_served}</td></tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}
