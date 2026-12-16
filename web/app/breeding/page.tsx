'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { inr, today } from '@/lib/format';
import { Field, Msg } from '@/components/ui';
import { exportXlsx } from '@/lib/export';

type CowLite = { id: string; cow_code: string; name: string | null };
type Due = { pregnancy_id: string; cow_id: string; cow_code: string; cow_name: string | null; status: string; insemination_date: string;
             confirmation_due_date: string; expected_calving_date: string; days_to_confirmation: number | null; days_to_calving: number | null };
type Ins = { id: string; insemination_date: string; method: string; bull_semen_details: string | null; technician: string | null; cost: number | null; cows: CowLite | null };

export default function BreedingPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const [calving, setCalving] = useState<Due | null>(null);
  const canWrite = can('breeding.write');

  const { data, error, reload } = useAsync(async () => {
    const [cows, due, ins] = await Promise.all([
      supabase.from('cows').select('id,cow_code,name').is('deleted_at', null).in('status', ['lactating', 'dry', 'pregnant', 'heifer']).order('cow_code'),
      supabase.from('v_upcoming_breeding').select('*').order('expected_calving_date'),
      supabase.from('insemination_records').select('id,insemination_date,method,bull_semen_details,technician,cost, cows(id,cow_code,name)')
        .is('deleted_at', null).order('insemination_date', { ascending: false }).limit(100),
    ]);
    return { cows: ok(cows) as CowLite[], due: ok(due) as Due[], ins: ok(ins) as unknown as Ins[] };
  }, []);

  const run = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    if (error) setErr(error.message); else { setErr(null); reload(); }
  };

  async function addIns(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget; const f = new FormData(form);
    await run(supabase.from('insemination_records').insert({
      farm_id: me!.farmId, cow_id: f.get('cow'), insemination_date: f.get('date'), method: f.get('method'),
      bull_semen_details: f.get('semen') || null, semen_supplier: f.get('supplier') || null, technician: f.get('tech') || null,
      cost: f.get('cost') ? Number(f.get('cost')) : null,
    }));
    form.reset();
  }

  async function saveCalving(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const live = f.get('outcome') === 'live_birth';
    const create = live && f.get('create_calf') === 'on';
    await run(supabase.rpc('record_calving', {
      p_cow: calving!.cow_id, p_date: f.get('date'), p_outcome: f.get('outcome'), p_pregnancy: calving!.pregnancy_id,
      p_create_calf: create, p_gender: create ? f.get('gender') : null,
      p_birth_weight: create && f.get('weight') ? Number(f.get('weight')) : null,
    }));
    setCalving(null);
  }

  const pending = data?.due.filter(d => d.status === 'pending') ?? [];
  const confirmed = data?.due.filter(d => d.status === 'confirmed') ?? [];
  const name = (d: Due) => `${d.cow_code} ${d.cow_name ?? ''}`;
  const dayTag = (n: number | null) => n == null ? '' : n < 0 ? <span className="badge bad">{-n} d overdue</span> : n <= 7 ? <span className="badge warn">in {n} d</span> : <span className="muted">in {n} d</span>;

  return (
    <>
      <h2>{t('breeding')}</h2>
      <Msg error={error ?? err} />
      {canWrite && (
        <form className="card form" onSubmit={addIns}>
          <Field label={t('cows')}><select name="cow" required><option value="">—</option>
            {data?.cows.map(c => <option key={c.id} value={c.id}>{c.cow_code} {c.name}</option>)}</select></Field>
          <Field label={t('date')}><input name="date" type="date" defaultValue={today()} max={today()} required /></Field>
          <Field label={t('kind')}><select name="method"><option value="artificial">AI</option><option value="natural">Natural</option></select></Field>
          <Field label="Bull / semen"><input name="semen" /></Field>
          <Field label="Semen supplier"><input name="supplier" /></Field>
          <Field label="Technician"><input name="tech" /></Field>
          <Field label={t('amount')}><input name="cost" type="number" min="0" step="0.01" /></Field>
          <button className="primary">{t('add_insemination')}</button>
        </form>
      )}

      {calving && canWrite && (
        <form className="card form" onSubmit={saveCalving}>
          <strong style={{ gridColumn: '1 / -1' }}>{t('record_calving')}: {name(calving)}</strong>
          <Field label={t('date')}><input name="date" type="date" defaultValue={today()} max={today()} required /></Field>
          <Field label="Outcome"><select name="outcome"><option value="live_birth">Live birth</option><option value="stillbirth">Stillbirth</option><option value="abortion">Abortion</option></select></Field>
          <Field label={t('gender')}><select name="gender"><option value="female">{t('female')}</option><option value="male">{t('male')}</option></select></Field>
          <Field label="Birth weight (kg)"><input name="weight" type="number" step="0.1" min="0" /></Field>
          <label style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><input type="checkbox" name="create_calf" defaultChecked /> {t('create_calf')}</label>
          <button className="primary">{t('save')}</button>
          <button type="button" className="link" onClick={() => setCalving(null)}>{t('cancel')}</button>
        </form>
      )}

      <div className="card">
        <h3>{t('confirmation_due')}</h3>
        {pending.length === 0 && <span className="muted">{t('no_data')}</span>}
        <table><tbody>{pending.map(d => (
          <tr key={d.pregnancy_id}><td>{name(d)}</td><td>AI: {d.insemination_date}</td><td>{d.confirmation_due_date} {dayTag(d.days_to_confirmation)}</td>
            <td>{canWrite && <>
              <button className="link" onClick={() => run(supabase.rpc('confirm_pregnancy', { p_pregnancy: d.pregnancy_id, p_pregnant: true }))}>{t('pregnant_yes')}</button>{' · '}
              <button className="link" onClick={() => run(supabase.rpc('confirm_pregnancy', { p_pregnancy: d.pregnancy_id, p_pregnant: false }))}>{t('pregnant_no')}</button></>}</td></tr>))}</tbody></table>
      </div>

      <div className="card">
        <h3>{t('expected_calving')}</h3>
        {confirmed.length === 0 && <span className="muted">{t('no_data')}</span>}
        <table><tbody>{confirmed.map(d => (
          <tr key={d.pregnancy_id}><td>{name(d)}</td><td>{d.expected_calving_date} {dayTag(d.days_to_calving)}</td>
            <td>{canWrite && <button className="link" onClick={() => setCalving(d)}>{t('record_calving')}</button>}</td></tr>))}</tbody></table>
      </div>

      <div className="card">
        <div className="row"><h3 style={{ margin: 0 }}>{t('history')}</h3>
          <button className="link" onClick={() => exportXlsx('inseminations', [{ name: 'Inseminations', rows: data?.ins ?? [], columns: [
            { header: 'Date', value: r => r.insemination_date }, { header: 'Cow', value: r => r.cows?.cow_code }, { header: 'Method', value: r => r.method },
            { header: 'Bull/semen', value: r => r.bull_semen_details }, { header: 'Technician', value: r => r.technician }, { header: 'Cost', value: r => r.cost }] }])}>Excel</button></div>
        <table><thead><tr><th>{t('date')}</th><th>{t('cows')}</th><th>{t('kind')}</th><th>Bull / semen</th><th className="r">{t('amount')}</th></tr></thead>
          <tbody>{data?.ins.map(i => (
            <tr key={i.id}><td>{i.insemination_date}</td><td>{i.cows?.cow_code} {i.cows?.name}</td><td>{i.method}</td><td>{i.bull_semen_details}</td>
              <td className="r">{i.cost != null ? inr(i.cost) : ''}</td></tr>))}</tbody></table>
      </div>
    </>
  );
}
