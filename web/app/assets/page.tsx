'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { inr, today } from '@/lib/format';
import { Field, Msg } from '@/components/ui';

type Asset = { id: string; asset_code: string; name: string; manufacturer: string | null; model: string | null; purchase_cost: number | null;
               warranty_expiry: string | null; last_service_date: string | null; next_service_date: string | null; service_interval_days: number | null };
type Maint = { id: string; service_date: string; description: string | null; cost: number; performed_by: string | null; assets: { name: string } | null };

export default function AssetsPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const canWrite = can('inventory.write');
  const { data, error, reload } = useAsync(async () => {
    const [a, m] = await Promise.all([
      supabase.from('assets').select('*').is('deleted_at', null).order('name'),
      supabase.from('asset_maintenance').select('id,service_date,description,cost,performed_by, assets(name)').is('deleted_at', null).order('service_date', { ascending: false }).limit(50),
    ]);
    return { assets: ok(a) as Asset[], maint: ok(m) as unknown as Maint[] };
  }, []);
  const run = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    if (error) setErr(error.message); else { setErr(null); reload(); }
  };

  async function addAsset(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget; const f = new FormData(form);
    await run(supabase.from('assets').insert({
      farm_id: me!.farmId, name: f.get('name'), manufacturer: f.get('maker') || null, model: f.get('model') || null,
      purchase_cost: f.get('cost') ? Number(f.get('cost')) : null, purchase_date: f.get('pdate') || null,
      warranty_expiry: f.get('warranty') || null, service_interval_days: f.get('interval') ? Number(f.get('interval')) : null,
      next_service_date: f.get('next') || null,
    }));
    form.reset();
  }
  async function addService(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget; const f = new FormData(form);
    await run(supabase.from('asset_maintenance').insert({
      farm_id: me!.farmId, asset_id: f.get('asset'), service_date: f.get('date'), description: f.get('desc') || null,
      cost: Number(f.get('cost') || 0), performed_by: f.get('by') || null,
    }));
    form.reset();
  }
  const dueTag = (d: string | null) => {
    if (!d) return null;
    const days = Math.round((new Date(d).getTime() - new Date(today()).getTime()) / 86400000);
    return days < 0 ? <span className="badge bad">{-days} d overdue</span> : days <= 14 ? <span className="badge warn">in {days} d</span> : <span className="muted">in {days} d</span>;
  };

  return (
    <>
      <h2>{t('assets')}</h2>
      <Msg error={error ?? err} />
      {canWrite && (<>
        <form className="card form" onSubmit={addAsset}>
          <Field label={t('name')}><input name="name" required /></Field>
          <Field label="Manufacturer"><input name="maker" /></Field>
          <Field label="Model"><input name="model" /></Field>
          <Field label={t('amount')}><input name="cost" type="number" min="0" step="0.01" /></Field>
          <Field label={t('date')}><input name="pdate" type="date" /></Field>
          <Field label="Warranty until"><input name="warranty" type="date" /></Field>
          <Field label="Service every (days)"><input name="interval" type="number" min="1" /></Field>
          <Field label="First service due"><input name="next" type="date" /></Field>
          <button className="primary">{t('add')}</button>
        </form>
        <form className="card form" onSubmit={addService}>
          <Field label={t('assets')}><select name="asset" required><option value="">—</option>{data?.assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label={t('date')}><input name="date" type="date" defaultValue={today()} max={today()} required /></Field>
          <Field label={t('description')}><input name="desc" /></Field>
          <Field label={t('amount')}><input name="cost" type="number" min="0" step="0.01" /></Field>
          <Field label="Done by"><input name="by" /></Field>
          <button className="primary">{t('log_service')}</button>
          <span className="muted" style={{ gridColumn: '1 / -1' }}>{t('service_expense_note')}</span>
        </form>
      </>)}
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('name')}</th><th>Model</th><th>Warranty</th><th>Last service</th><th>Next service</th><th className="r">{t('amount')}</th></tr></thead>
          <tbody>{data?.assets.map(a => (
            <tr key={a.id}><td>{a.asset_code}</td><td>{a.name}</td><td>{[a.manufacturer, a.model].filter(Boolean).join(' ')}</td>
              <td>{a.warranty_expiry}</td><td>{a.last_service_date}</td><td>{a.next_service_date} {dueTag(a.next_service_date)}</td>
              <td className="r">{a.purchase_cost != null ? inr(a.purchase_cost) : ''}</td></tr>))}</tbody>
        </table>
      </div>
      <div className="card">
        <h3>{t('history')}</h3>
        <table><tbody>{data?.maint.map(m => (
          <tr key={m.id}><td>{m.service_date}</td><td>{m.assets?.name}</td><td>{m.description}</td><td>{m.performed_by}</td><td className="r">{inr(m.cost)}</td></tr>))}</tbody></table>
      </div>
    </>
  );
}
