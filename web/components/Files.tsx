'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';

/** Uploads a photo/PDF to a private bucket under the farm's folder and reports the stored path. */
export function FileAttach({ bucket, label, onUploaded }: { bucket: 'receipts' | 'cow-photos'; label: string; onUploaded: (path: string) => void }) {
  const { me } = useAuth();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | string>('idle');

  async function pick(file: File | undefined) {
    if (!file || !me) return;
    if (file.size > 10 * 1024 * 1024) return setState('File is larger than 10 MB');
    setState('busy');
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${me.farmId}/${crypto.randomUUID()}-${safe}`;
    const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type });
    if (error) return setState(error.message);
    setState('done');
    onUploaded(path);
  }
  return (
    <label>{label}
      <input type="file" accept="image/*,application/pdf" capture="environment" onChange={e => pick(e.target.files?.[0])} />
      {state === 'busy' && <span className="muted">…</span>}
      {state === 'done' && <span className="okmsg">✓</span>}
      {state !== 'idle' && state !== 'busy' && state !== 'done' && <span className="err">{state}</span>}
    </label>
  );
}

/** Opens a stored file through a short-lived signed URL. */
export function FileLink({ bucket, path, children }: { bucket: 'receipts' | 'cow-photos'; path: string | null; children: React.ReactNode }) {
  if (!path) return null;
  return (
    <button className="link" onClick={async () => {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300);
      if (error) alert(error.message); else window.open(data.signedUrl, '_blank', 'noopener');
    }}>{children}</button>
  );
}

/** Thumbnail of a private image via signed URL. */
export function SignedImg({ bucket, path, size = 120 }: { bucket: 'receipts' | 'cow-photos'; path: string | null; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (path) supabase.storage.from(bucket).createSignedUrl(path, 300).then(({ data }) => { if (live) setUrl(data?.signedUrl ?? null); });
    return () => { live = false; };
  }, [bucket, path]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" width={size} style={{ borderRadius: 8, objectFit: 'cover' }} /> : null;
}
