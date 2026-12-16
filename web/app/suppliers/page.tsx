'use client';
import { useState, type FormEvent } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { inr } from '@/lib/format';
import { Field, Msg } from '@/components/ui';

type Sup = { id: string; supplier_code: string; name: string; contact_person: string | null; phone: string | null; products_supplied: string | null };
type Bal = { supplier_id: string; billed: number; paid: number; outstanding: number };

export default function SuppliersPage() {
  const { me, can } = useAuth();
  const { t } = useT();
  const [err, setErr] = useState<string | null>(null);
  const { data, error, reload } = useAsync(async () => {
    const [s, b] = await Promise.all([
      supabase.from('suppliers').select('id,supplier_code,name,contact_person,phone,products_supplied').is('deleted_at', null).order('name'),
      supabase.from('v_supplier_balances').select('supplier_id,billed,paid,outstanding'),
    ]);
    return { sup: ok(s) as Sup[], bal: ok(b) as Bal[] };
  }, []);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const { error } = await supabase.from('suppliers').insert({
      farm_id: me!.farmId, name: f.get('name'), contact_person: f.get('contact') || null,
      phone: f.get('phone') || null, products_supplied: f.get('products') || null,
    });
    if (error) setErr(error.message); else { setErr(null); form.reset(); reload(); }
  }

  return (
    <>
      <h2>{t('suppliers')}</h2>
      <Msg error={error ?? err} />
      {can('purchases.write') && (
        <form className="card form" onSubmit={add}>
          <Field label={t('name')}><input name="name" required /></Field>
          <Field label="Contact"><input name="contact" /></Field>
          <Field label={t('phone')}><input name="phone" inputMode="tel" /></Field>
          <Field label="Products"><input name="products" /></Field>
          <button className="primary">{t('add_supplier')}</button>
        </form>
      )}
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('name')}</th><th>{t('phone')}</th><th>Products</th>
            <th className="r">Billed</th><th className="r">{t('paid')}</th><th className="r">{t('outstanding')}</th></tr></thead>
          <tbody>{data?.sup.map(s => {
            const b = data.bal.find(b => b.supplier_id === s.id);
            return (<tr key={s.id}><td>{s.supplier_code}</td><td>{s.name}</td><td>{s.phone}</td><td>{s.products_supplied}</td>
              <td className="r">{inr(b?.billed)}</td><td className="r">{inr(b?.paid)}</td><td className="r">{inr(b?.outstanding)}</td></tr>);
          })}</tbody>
        </table>
      </div>
    </>
  );
}
