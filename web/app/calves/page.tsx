'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { Field, Msg } from '@/components/ui';

type Calf = { id: string; calf_code: string; date_of_birth: string; gender: string; status: string; mother_cow_id: string | null };
type CowLite = { id: string; cow_code: string; name: string | null };

export default function CalvesPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const { data, error, reload } = useAsync(async () => {
    const [calves, cows] = await Promise.all([
      supabase.from('calves').select('id,calf_code,date_of_birth,gender,status,mother_cow_id').is('deleted_at', null).order('calf_code'),
      supabase.from('cows').select('id,cow_code,name').is('deleted_at', null).order('cow_code'),
    ]);
    return { calves: ok(calves) as Calf[], cows: ok(cows) as CowLite[] };
  }, []);
  const canWrite = can('cows.write');
  const mother = (id: string | null) => { const c = data?.cows.find(c => c.id === id); return c ? `${c.cow_code} ${c.name ?? ''}` : '—'; };

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await supabase.from('calves').insert({
      farm_id: me!.farmId, date_of_birth: f.get('dob'), gender: f.get('gender'), mother_cow_id: f.get('mother') || null,
    });
    if (error) setErr(error.message); else { setErr(null); e.currentTarget.reset(); reload(); }
  }
  async function promote(id: string) {
    const { error } = await supabase.rpc('promote_calf', { p_calf: id });
    if (error) setErr(error.message); else reload();
  }

  return (
    <>
      <h2>{t('calves')}</h2>
      <Msg error={error ?? err} />
      {canWrite && (
        <form className="card form" onSubmit={add}>
          <Field label={t('dob')}><input name="dob" type="date" required /></Field>
          <Field label={t('gender')}><select name="gender"><option value="female">{t('female')}</option><option value="male">{t('male')}</option></select></Field>
          <Field label={t('mother')}>
            <select name="mother"><option value="">—</option>
              {data?.cows.map(c => <option key={c.id} value={c.id}>{c.cow_code} {c.name}</option>)}</select>
          </Field>
          <button className="primary">{t('add_calf')}</button>
        </form>
      )}
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('dob')}</th><th>{t('gender')}</th><th>{t('mother')}</th><th>{t('status')}</th><th /></tr></thead>
          <tbody>{data?.calves.map(c => (
            <tr key={c.id}><td>{c.calf_code}</td><td>{c.date_of_birth}</td>
              <td>{c.gender === 'female' ? t('female') : t('male')}</td><td>{mother(c.mother_cow_id)}</td><td>{c.status}</td>
              <td>{canWrite && c.status === 'active' && c.gender === 'female' &&
                <button className="link" onClick={() => promote(c.id)}>{t('promote')}</button>}</td></tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}
