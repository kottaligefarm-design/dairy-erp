'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT, type TKey } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { COW_STATUSES, type Cow, type CowStatus } from '@/lib/types';
import { Field, Msg } from '@/components/ui';
import { exportXlsx } from '@/lib/export';

export default function CowsPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [filter, setFilter] = useState<string>('all');
  const [err, setErr] = useState<string | null>(null);
  const { data: cows, error, reload } = useAsync(
    async () => ok(await supabase.from('cows').select('*').is('deleted_at', null).order('cow_code')) as Cow[], []);
  const canWrite = can('cows.write');

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.from('cows').insert({
      farm_id: me!.farmId, name: f.get('name') || null, breed: f.get('breed') || null,
      ear_tag: f.get('ear_tag') || null, date_of_birth: f.get('dob') || null,
      status: f.get('status'), lactation_no: Number(f.get('lactation_no') || 0),
    });
    if (error) setErr(error.message); else { setErr(null); e.currentTarget.reset(); reload(); }
  }
  async function setStatus(id: string, status: CowStatus) {
    const { error } = await supabase.from('cows').update({ status }).eq('id', id);
    if (error) setErr(error.message); else reload();
  }
  async function archive(id: string) {
    if (!confirm(t('archive') + '?')) return;
    const { error } = await supabase.from('cows').update({ deleted_at: new Date().toISOString() }).eq('id', id);
    if (error) setErr(error.message); else reload();
  }

  const shown = (cows ?? []).filter(c => filter === 'all' || c.status === filter);
  return (
    <>
      <div className="row"><h2 style={{ margin: 0 }}>{t('cows')} ({shown.length})</h2>
        <button className="link" onClick={() => exportXlsx('cows', [{ name: 'Cows', rows: shown, columns: [
          { header: 'Cow ID', value: r => r.cow_code }, { header: 'Name', value: r => r.name }, { header: 'Breed', value: r => r.breed },
          { header: 'Ear tag', value: r => r.ear_tag }, { header: 'Status', value: r => r.status }, { header: 'Date of birth', value: r => r.date_of_birth },
          { header: 'Lactation', value: r => r.lactation_no }, { header: 'Notes', value: r => r.notes }] }])}>{t('export_excel')}</button></div>
      <Msg error={error ?? err} />
      {canWrite && (
        <form className="card form" onSubmit={add}>
          <Field label={t('name')}><input name="name" /></Field>
          <Field label={t('breed')}><input name="breed" placeholder="HF / Jersey / Gir" /></Field>
          <Field label={t('ear_tag')}><input name="ear_tag" /></Field>
          <Field label={t('dob')}><input name="dob" type="date" /></Field>
          <Field label={t('lactation_no')}><input name="lactation_no" type="number" min={0} defaultValue={0} /></Field>
          <Field label={t('status')}>
            <select name="status" defaultValue="lactating">
              {COW_STATUSES.map(s => <option key={s} value={s}>{t(('st_' + s) as TKey)}</option>)}
            </select>
          </Field>
          <button className="primary">{t('add_cow')}</button>
        </form>
      )}
      <div className="row">
        <select value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">—</option>
          {COW_STATUSES.map(s => <option key={s} value={s}>{t(('st_' + s) as TKey)}</option>)}
        </select>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('name')}</th><th>{t('breed')}</th><th>{t('ear_tag')}</th><th>{t('status')}</th><th /></tr></thead>
          <tbody>
            {shown.map(c => (
              <tr key={c.id}>
                <td><Link href={`/cows/${c.id}`}>{c.cow_code}</Link></td>
                <td>{c.name}</td><td>{c.breed}</td><td>{c.ear_tag}</td>
                <td>{canWrite ? (
                  <select value={c.status} onChange={e => setStatus(c.id, e.target.value as CowStatus)}>
                    {COW_STATUSES.map(s => <option key={s} value={s}>{t(('st_' + s) as TKey)}</option>)}
                  </select>) : t(('st_' + c.status) as TKey)}</td>
                <td>{canWrite && <button className="link" onClick={() => archive(c.id)}>{t('archive')}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
