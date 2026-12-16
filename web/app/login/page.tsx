'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { Field, Msg } from '@/components/ui';

export default function LoginPage() {
  const { t } = useT();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setError(error.message); else router.replace('/');
  }

  return (
    <form className="card login" onSubmit={submit}>
      <h2>🐄 {t('app_name')}</h2>
      <div className="form" style={{ gridTemplateColumns: '1fr' }}>
        <Field label={t('email')}><input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label={t('password')}><input type="password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="primary" disabled={busy}>{t('login')}</button>
      </div>
      <Msg error={error} />
    </form>
  );
}
