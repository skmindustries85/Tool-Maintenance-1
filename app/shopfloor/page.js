'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { sb, rpc, fmtDate } from '@/lib/supabase';
import { Btn, ClassPill, FormModal, PageHeader, Pill, SearchBox, Table, Tabs, Td, CLASS_TABS } from '@/components/ui';

export default function ShopFloorPage() {
  const { tools, profile, reload, notify } = useApp();
  const canStore = ['master', 'storekeeper'].includes(profile.role);
  const isStore = profile.role === 'storekeeper';
  const [rows, setRows] = useState([]);
  const [view, setView] = useState('open');
  const [cls, setCls] = useState('all');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    const { data } = await sb()
      .from('issues')
      .select('*, tool:tools(id, name, code, tool_class, unit, secondary_qty), issuer:profiles!issues_issued_by_fkey(full_name, email, role), acceptor:profiles!issues_accepted_by_fkey(full_name, email)')
      .in('status', view === 'open' ? ['open'] : ['closed', 'cancelled'])
      .order(view === 'open' ? 'issued_at' : 'closed_at', { ascending: false })
      .limit(300);
    setRows(data || []);
  }, [view]);
  useEffect(() => { load(); }, [load, tools]);

  const list = rows.filter(
    (r) => (cls === 'all' || r.tool?.tool_class === cls) &&
      `${r.tool?.code} ${r.tool?.name} ${r.issued_to} ${r.machine || ''} ${r.job || ''}`.toLowerCase().includes(q.toLowerCase())
  );
  const done = async (msg) => { await reload(); await load(); notify(msg); };
  const live = (r) => tools.find((t) => t.id === r.tool_id) || r.tool;

  return (
    <div>
      <PageHeader
        accent="orange"
        title="03. Shop Floor"
        subtitle="Tools issued to employees, machines and jobs. Return them here, or exchange damaged ones for new. Mistake? Report it from History."
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={view} onChange={setView} options={[{ value: 'open', label: 'In use' }, { value: 'closed', label: 'Returned / closed / undone' }]} />
        <Tabs value={cls} onChange={setCls} options={CLASS_TABS} />
        <SearchBox value={q} onChange={setQ} placeholder="Tool, employee, machine…" />
      </div>

      <Table
        head={['#', 'Tool', 'Qty', 'Issued to', 'Machine / job', view === 'open' ? 'Issued' : 'Closed', 'History', view === 'open' && canStore ? 'Actions' : '']}
        empty={list.length === 0 && (view === 'open' ? 'Nothing on the shop floor right now.' : 'No closed issues yet.')}
      >
        {list.map((r) => {
          const isInsert = r.tool?.tool_class === 'insert';
          return (
            <tr key={r.id}>
              <Td className="font-mono text-xs text-slate-500">{r.id}</Td>
              <Td>
                <p className="font-medium">{r.tool?.name}</p>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500"><span className="font-mono">{r.tool?.code}</span><ClassPill cls={r.tool?.tool_class} /></div>
              </Td>
              <Td className="font-semibold tabular-nums">{r.qty}</Td>
              <Td>{r.issued_to}</Td>
              <Td className="text-slate-600">{[r.machine, r.job].filter(Boolean).join(' · ') || '—'}</Td>
              <Td className="whitespace-nowrap text-xs text-slate-500">
                {fmtDate(view === 'open' ? r.issued_at : r.closed_at)}
                <br />by {r.issuer?.full_name || r.issuer?.email || '—'}{r.issuer?.role === 'master' && ' (master)'}
                {r.accepted
                  ? r.issuer?.role === 'master' && r.acceptor && <><br />accepted by {r.acceptor.full_name || r.acceptor.email}</>
                  : <><br /><Pill tone="amber">Waiting for store to accept</Pill></>}
              </Td>
              <Td className="text-xs">
                <div className="flex flex-wrap gap-1">
                  {r.exchanged_qty > 0 && <Pill tone="violet">{r.exchanged_qty} exchanged</Pill>}
                  {r.returned_ok_qty > 0 && <Pill tone="green">{r.returned_ok_qty} returned OK</Pill>}
                  {r.damaged_qty > 0 && <Pill tone="red">{r.damaged_qty} damaged</Pill>}
                  {r.status === 'cancelled' && <Pill>Undone</Pill>}
                </div>
                {r.remark && <p className="mt-1 text-slate-500">{r.remark}</p>}
              </Td>
              <Td>
                {view === 'open' && canStore && (
                  <div className="flex flex-wrap gap-1">
                    {isStore && !r.accepted && (
                      <Btn variant="orange" onClick={async () => {
                        try { await rpc('accept_issue', { p_issue: r.id }); await done(`Issue #${r.id} accepted`); }
                        catch (e) { notify(e.message, 'error'); }
                      }}>Accept</Btn>
                    )}
                    <Btn variant={isInsert ? 'orange' : 'ghost'} onClick={() => setModal({ type: 'exchange', row: r })}>Exchange damaged</Btn>
                    <Btn variant={isInsert ? 'ghost' : 'green'} onClick={() => setModal({ type: 'return', row: r })}>{isInsert ? 'Return / close' : 'Return'}</Btn>
                  </div>
                )}
              </Td>
            </tr>
          );
        })}
      </Table>

      {modal?.type === 'exchange' && (() => {
        const r = modal.row; const t = live(r);
        return (
          <FormModal
            title={`Exchange damaged – ${r.tool.name}`}
            intro={`${r.issued_to} has ${r.qty} ${r.tool.unit}. Damaged pcs are kept as Active store damaged stock (to exchange with Master later) and the same number of NEW pcs is given from the Active store (has ${t.secondary_qty}).`}
            fields={[
              { name: 'damaged', label: 'Damaged pcs to exchange', type: 'number', min: 1, max: r.qty, required: true },
              { name: 'remark', label: 'Damage remark', placeholder: 'e.g. chipped edge, broken tip' },
            ]}
            initial={{ damaged: 1 }}
            submitLabel="Exchange"
            variant="orange"
            onClose={() => setModal(null)}
            onSubmit={async (v) => {
              await rpc('exchange_issue', { p_issue: r.id, p_damaged: v.damaged, p_remark: v.remark || null });
              await done(`${v.damaged} damaged ${r.tool.name} exchanged for new`);
            }}
          />
        );
      })()}

      {modal?.type === 'return' && (() => {
        const r = modal.row; const isInsert = r.tool.tool_class === 'insert';
        return (
          <FormModal
            title={`${isInsert ? 'Return / close' : 'Return'} – ${r.tool.name}`}
            intro={`${r.issued_to} has ${r.qty} ${r.tool.unit}. Good pcs go back to the Active store; damaged pcs go to the Active store damaged stock (to exchange with Master). Total must equal ${r.qty}.`}
            fields={[
              { name: 'ok', label: isInsert ? 'Unused / reusable pcs (back to store)' : 'Good pcs (back to store)', type: 'number', min: 0, max: r.qty, required: true },
              { name: 'damaged', label: isInsert ? 'Worn-out / damaged pcs (to damaged stock)' : 'Damaged / broken pcs (to damaged stock)', type: 'number', min: 0, max: r.qty, required: true },
              { name: 'remark', label: 'Remark' },
            ]}
            initial={isInsert ? { ok: 0, damaged: r.qty } : { ok: r.qty, damaged: 0 }}
            submitLabel="Return"
            variant="green"
            onClose={() => setModal(null)}
            onSubmit={async (v) => {
              if ((v.ok || 0) + (v.damaged || 0) !== r.qty) throw new Error(`Good + damaged must equal ${r.qty}`);
              await rpc('return_issue', { p_issue: r.id, p_ok: v.ok || 0, p_damaged: v.damaged || 0, p_remark: v.remark || null });
              await done(v.damaged > 0 ? `Returned – ${v.damaged} damaged recorded` : 'Returned to Active store');
            }}
          />
        );
      })()}
    </div>
  );
}
