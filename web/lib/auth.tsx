'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

export type Me = {
  id: string;
  farmId: string;
  fullName: string;
  roleCode: string;
  permissions: string[];
};

type Ctx = { session: Session | null; me: Me | null; ready: boolean; can: (perm: string) => boolean };
const AuthContext = createContext<Ctx>({ session: null, me: null, ready: false, can: () => false });

async function loadMe(userId: string): Promise<Me | null> {
  const { data: p } = await supabase
    .from('profiles').select('id, farm_id, full_name, role_id, roles(code)').eq('id', userId).maybeSingle();
  if (!p) return null;
  const { data: perms } = await supabase
    .from('role_permissions').select('permission_key').eq('role_id', p.role_id);
  const role = p.roles as unknown as { code: string } | null;
  return {
    id: p.id, farmId: p.farm_id, fullName: p.full_name,
    roleCode: role?.code ?? '', permissions: (perms ?? []).map(r => r.permission_key),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const apply = async (s: Session | null) => {
      setSession(s);
      setMe(s ? await loadMe(s.user.id) : null);
      if (active) setReady(true);
    };
    supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { apply(s); });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);

  const can = (perm: string) => !!me?.permissions.includes(perm);
  return <AuthContext.Provider value={{ session, me, ready, can }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
