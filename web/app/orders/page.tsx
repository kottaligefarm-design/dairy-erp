'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useAsync, ok } from '@/lib/useAsync';
import { num } from '@/lib/format';
import { Msg } from '@/components/ui';

type Alert = { id: string; stock_at_open: number; min_stock: number; suggested_qty: number; purchase_order_id: string | null;
               inventory_items: { name: string; unit: string } | null };
type Po = { id: string; po_no: string; status: string; supplier_id: string | null; order_date: string;
            purchase_order_items: { ordered_qty: number; received_qty: number; inventory_items: { name: string; unit: string } | null }[] };
type Sup = { id: string; name: string };

export default function OrdersPage() {
  const { can } = useAuth();
  const { t } = useT();
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const { data, error, reload } = useAsync(async () => {
    const [al, po, sup] = await Promise.all([
      supabase.from('stock_alerts').select('id,stock_at_open,min_stock,suggested_qty,purchase_order_id, inventory_items(name,unit)').eq('status', 'open'),
      supabase.from('purchase_orders').select('id,po_no,status,supplier_id,order_date, purchase_order_items(ordered_qty,received_qty, inventory_items(name,unit))')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(30),
      supabase.from('suppliers').select('id,name').is('deleted_at', null).order('name'),
    ]);
    return { alerts: ok(al) as unknown as Alert[], pos: ok(po) as unknown as Po[], sups: ok(sup) as Sup[] };
  }, []);

  const run = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    if (error) setErr(error.message); else { setErr(null); reload(); }
  };
  const canApprove = can('users.manage');
  const canWrite = can('purchases.write');

  return (
    <>
      <h2>{t('orders')}</h2>
      <Msg error={error ?? err} />
      <div className="card">
        <h3>{t('open_alerts')}</h3>
        {data?.alerts.length === 0 && <span className="muted">{t('no_alerts')}</span>}
        <table><tbody>{data?.alerts.map(a => (
          <tr key={a.id}><td><span className="badge warn">{t('low_stock')}</span> {a.inventory_items?.name}</td>
            <td>{num(a.stock_at_open)} / {num(a.min_stock)} {a.inventory_items?.unit}</td>
            <td>{t('suggested_order')}: {num(a.suggested_qty)} {a.inventory_items?.unit}</td>
            <td>{canWrite && !a.purchase_order_id && <button className="link" onClick={() => run(supabase.rpc('create_po_from_alert', { p_alert: a.id }))}>{t('create_po')}</button>}
              {a.purchase_order_id && <span className="muted">PO ✓</span>}</td></tr>))}</tbody></table>
      </div>
      <div className="card">
        <table>
          <thead><tr><th>{t('code')}</th><th>{t('date')}</th><th>{t('supplier')}</th><th>{t('inventory')}</th><th>{t('status')}</th><th /></tr></thead>
          <tbody>{data?.pos.map(po => (
            <tr key={po.id}><td>{po.po_no}</td><td>{po.order_date}</td>
              <td>{canWrite && po.status === 'draft' ? (
                <select value={po.supplier_id ?? ''} onChange={e => run(supabase.from('purchase_orders').update({ supplier_id: e.target.value || null }).eq('id', po.id))}>
                  <option value="">—</option>{data.sups.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              ) : data.sups.find(s => s.id === po.supplier_id)?.name}</td>
              <td>{po.purchase_order_items.map((i, k) => <div key={k}>{i.inventory_items?.name}: {num(i.received_qty)} / {num(i.ordered_qty)} {i.inventory_items?.unit}</div>)}</td>
              <td><span className="badge">{po.status}</span></td>
              <td>
                {po.status === 'draft' && canApprove && <button className="link" onClick={() => run(supabase.from('purchase_orders').update({ status: 'approved' }).eq('id', po.id))}>{t('approve')}</button>}
                {['approved', 'sent', 'partial'].includes(po.status) && canWrite &&
                  <button className="link" onClick={async () => {
                    const { error } = await supabase.rpc('create_purchase_from_po', { p_po: po.id });
                    if (error) setErr(error.message); else router.push('/purchases');
                  }}>{t('create_purchase')}</button>}
              </td></tr>))}</tbody>
        </table>
      </div>
    </>
  );
}
