'use client';
import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useT, type TKey } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

const NAV: { href: string; key: TKey; perm: string }[] = [
  { href: '/', key: 'dashboard', perm: 'cows.view' },
  { href: '/milk', key: 'milk', perm: 'milk.view' },
  { href: '/cows', key: 'cows', perm: 'cows.view' },
  { href: '/calves', key: 'calves', perm: 'cows.view' },
  { href: '/breeding', key: 'breeding', perm: 'breeding.view' },
  { href: '/feed', key: 'feed', perm: 'feed.view' },
  { href: '/inventory', key: 'inventory', perm: 'inventory.view' },
  { href: '/assets', key: 'assets', perm: 'inventory.view' },
  { href: '/sales', key: 'sales', perm: 'sales.view' },
  { href: '/expenses', key: 'expenses', perm: 'expenses.view' },
  { href: '/purchases', key: 'purchases', perm: 'purchases.view' },
  { href: '/orders', key: 'orders', perm: 'purchases.view' },
  { href: '/suppliers', key: 'suppliers', perm: 'purchases.view' },
  { href: '/reports', key: 'reports', perm: 'finance.view' },
];

export function Shell({ children }: { children: ReactNode }) {
  const { session, me, ready, can } = useAuth();
  const { t, lang, setLang } = useT();
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (ready && !session && path !== '/login') router.replace('/login');
  }, [ready, session, path, router]);

  if (path === '/login') return <>{children}</>;
  if (!ready || !session) return <p className="center">{t('loading')}</p>;
  if (!me) return <p className="center">Your account has no farm profile. Ask the owner to add you.</p>;

  return (
    <div className="shell">
      <nav className="nav">
        <h1>🐄 {t('app_name')}</h1>
        {NAV.filter(n => can(n.perm)).map(n => (
          <Link key={n.href} href={n.href} className={path === n.href ? 'active' : ''}>{t(n.key)}</Link>
        ))}
        <div className="nav-foot">
          <div className="muted">{me.fullName} · {me.roleCode}</div>
          <button onClick={() => setLang(lang === 'kn' ? 'en' : 'kn')}>{lang === 'kn' ? 'English' : 'ಕನ್ನಡ'}</button>
          <button onClick={() => supabase.auth.signOut()}>{t('logout')}</button>
        </div>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
