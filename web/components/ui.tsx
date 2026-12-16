'use client';
import type { ReactNode } from 'react';

export function Kpi({ label, value, neg }: { label: string; value: ReactNode; neg?: boolean }) {
  return (
    <div className="card kpi" style={{ marginBottom: 0 }}>
      <div className="label">{label}</div>
      <div className={'value' + (neg ? ' neg' : '')}>{value}</div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label>{label}{children}</label>;
}

export function Msg({ error, ok }: { error?: string | null; ok?: string | null }) {
  if (error) return <div className="err">{error}</div>;
  if (ok) return <div className="okmsg">{ok}</div>;
  return null;
}
