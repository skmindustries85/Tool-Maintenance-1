'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { sb, rpc, tokenNo, fmtDate } from '@/lib/supabase';
import { Btn, Card, ClassPill, FormModal, PageHeader, Pill, SearchBox, StockCell, Table, Tabs, Td, CLASS_TABS } from '@/components/ui';
import { toolFields, toolDefaults, addToolArgs, pendingToolArgs } from '@/components/toolForm';
import TokenRequest from '@/components/TokenRequest';
import { downloadStockReport } from '@/lib/csv';

const TONE = { open: 'amber', dispatched: 'blue', received: 'green' };
const STATUS_TEXT = { open: 'Waiting for master', dispatched: 'Sent – confirm receipt', received: 'Received – master to close' };

export default function ActivePage() {
  const { tools, profile, reload, notify } = useApp();
  const isMaster = profile.role === 'master';
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('all');
  const [inUse, setInUse] = useState({});
  const [requests, setRequests] = useState([]);
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    const [is, tk] = await Promise.all([
      sb().from('issues').select('tool_id, qty').eq('status', 'open'),
      sb().from('tokens').select('*, tool:tools(name, code, unit)').in('status', ['open', 'dispatched', 'received']).order('id', { ascending: false }),
    ]);
    const m = {};
    (is.data || []).forEach((r) => { m[r.tool_id] = (m[r.tool_id] || 0) + r.qty; });
    setInUse(m);
    setRequests(tk.data || []);
  }, []);
  useEffect(() => { load(); }, [load, tools]);

  const pending = new Set(requests.filter((r) => r.status === 'open' || r.status === 'dispatched').map((r) => r.tool_id));
  const awaiting = tools.filter((t) => !t.approved);
  const list = tools.filter(
    (t) => t.approved && t.active && (cls === 'all' || t.tool_class === cls) &&
      `${t.code} ${t.name} ${t.tool_type} ${t.spec || ''}`.toLowerCase().includes(q.toLowerCase())
  );
  const done = async (msg) => { await reload(); await load(); notify(msg); };

  return (
    <div>
      <PageHeader
        accent="green"
        title="02. Active Store"
        subtitle="Secondary storage – tools are issued to the shop floor from here and returned here."
        actions={
          <>
            <Btn variant="ghost" onClick={async () => {
              try { const n = await downloadStockReport(tools); notify(`Stock report downloaded (${n} tools)`); }
              catch (e) { notify(e.message, 'error'); }
            }}>⬇ Stock report (CSV)</Btn>
            {!isMaster && <Btn variant="ghost" onClick={() => setModal({ type: 'add' })}>+ Add tool</Btn>}
            {!isMaster && <Btn variant="green" onClick={() => setModal({ type: 'token' })}>Request token</Btn>}
          </>
        }
      />

      {!isMaster && requests.length > 0 && (
        <Card className="mb-5 p-4">
          <h2 className="mb-3 font-semibold">My token requests</h2>
          <ul className="divide-y divide-slate-100">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                <span>
                  <b className="font-mono">{tokenNo(r.id)}</b> · {r.tool?.name} · asked {r.qty_requested}
                  {r.qty_dispatched > 0 && <> · sent <b>{r.qty_dispatched}</b></>} {r.tool?.unit}
                  <span className="ml-2 text-xs text-slate-500">{fmtDate(r.requested_at)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Pill tone={TONE[r.status]}>{STATUS_TEXT[r.status]}</Pill>
                  {r.status === 'dispatched' && (
                    <Btn variant="green" onClick={async () => {
                      try { await rpc('mark_token_received', { p_token: r.id }); await done(`${tokenNo(r.id)} marked received`); }
                      catch (e) { notify(e.message, 'error'); }
                    }}>Mark received</Btn>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!isMaster && awaiting.length > 0 && (
        <Card className="mb-5 border-violet-200 p-4">
          <h2 className="mb-1 font-semibold">Tools waiting for master approval</h2>
          <p className="mb-2 text-xs text-slate-500">Sent the wrong details? Edit or withdraw your tool until the master approves it.</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {awaiting.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <Pill tone="violet">Pending</Pill> <b>{t.name}</b>
                  <span className="font-mono text-xs text-slate-500">{t.code}</span>
                  <span className="text-xs text-slate-500">{t.tool_type}{t.spec ? ` · ${t.spec}` : ''}</span>
                </span>
                {t.created_by === profile.id ? (
                  <span className="flex gap-1">
                    <Btn variant="ghost" onClick={() => setModal({ type: 'editPending', tool: t })}>Edit</Btn>
                    <Btn variant="ghost" className="!border-red-200 !text-red-600 hover:!bg-red-50" onClick={async () => {
                      if (!confirm(`Withdraw ${t.code} ${t.name}? It will be removed from the approval list.`)) return;
                      try { await rpc('withdraw_tool', { p_tool: t.id }); await done(`${t.name} withdrawn`); }
                      catch (e) { notify(e.message, 'error'); }
                    }}>Withdraw</Btn>
                  </span>
                ) : <span className="text-xs text-slate-400">sent by another user</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={cls} onChange={setCls} options={CLASS_TABS} />
        <SearchBox value={q} onChange={setQ} placeholder="Search brand, name, size…" />
      </div>

      <Table head={['Brand', 'Tool', 'Class', 'Ready to issue', 'Min', 'On shop floor', 'Master', 'Actions']} empty={list.length === 0 && 'No tools.'}>
        {list.map((t) => (
          <tr key={t.id}>
            <Td className="font-mono text-xs">{t.code}</Td>
            <Td>
              <p className="font-medium">{t.name}</p>
              <p className="text-xs text-slate-500">{t.tool_type}{t.spec ? ` · ${t.spec}` : ''}</p>
            </Td>
            <Td><ClassPill cls={t.tool_class} /></Td>
            <Td><StockCell qty={t.secondary_qty} min={t.secondary_min} unit={t.unit} /></Td>
            <Td className="tabular-nums text-slate-500">{t.secondary_min}</Td>
            <Td className="tabular-nums">{inUse[t.id] || 0}</Td>
            <Td className="tabular-nums text-slate-500">{t.master_qty}</Td>
            <Td>
              <div className="flex flex-wrap items-center gap-1">
                <Btn variant="orange" disabled={t.secondary_qty <= 0} onClick={() => setModal({ type: 'issue', tool: t })}>Issue</Btn>
                {pending.has(t.id)
                  ? <Pill tone="blue">Token pending</Pill>
                  : !isMaster && t.secondary_qty <= t.secondary_min && <Btn variant="green" onClick={() => setModal({ type: 'token', tool: t })}>Request token</Btn>}
              </div>
            </Td>
          </tr>
        ))}
      </Table>

      {modal?.type === 'editPending' && (
        <FormModal
          title={`Correct ${modal.tool.code} ${modal.tool.name}`}
          intro="Still waiting for master approval – you can change any detail."
          fields={toolFields}
          initial={{ ...modal.tool, spec: modal.tool.spec || '' }}
          submitLabel="Save changes"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await rpc('update_pending_tool', pendingToolArgs(modal.tool.id, v));
            await done('Tool details updated');
          }}
        />
      )}

      {modal?.type === 'issue' && (
        <FormModal
          title={`Issue to shop floor – ${modal.tool.name}`}
          intro={
            <>
              Available: <b>{modal.tool.secondary_qty} {modal.tool.unit}</b>.{' '}
              {modal.tool.tool_class === 'insert'
                ? 'Inserts: when damaged, bring them back for an exchange.'
                : 'Drills / taps / cutters must be returned after use.'}
            </>
          }
          fields={[
            { name: 'qty', label: 'Quantity', type: 'number', min: 1, max: modal.tool.secondary_qty, required: true },
            { name: 'issued_to', label: 'Issued to (employee)', required: true },
            { name: 'machine', label: 'Machine', placeholder: 'e.g. VMC-02' },
            { name: 'job', label: 'Job / department', placeholder: 'e.g. Job 4521' },
          ]}
          initial={{ qty: 1 }}
          submitLabel="Issue"
          variant="orange"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await rpc('issue_tool', { p_tool: modal.tool.id, p_qty: v.qty, p_issued_to: v.issued_to, p_machine: v.machine || null, p_job: v.job || null });
            await done(`${v.qty} × ${modal.tool.name} issued to ${v.issued_to}`);
          }}
        />
      )}

      {modal?.type === 'add' && (
        <FormModal
          title="Add new tool"
          intro="The tool is sent to the master for approval. It can be used once the master approves it and sends stock."
          fields={toolFields}
          initial={toolDefaults}
          submitLabel="Send for approval"
          variant="green"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await rpc('add_tool', addToolArgs({ ...v, opening: 0 }));
            await done(`${v.name} sent to master for approval`);
          }}
        />
      )}

      {modal?.type === 'token' && <TokenRequest tools={tools} tool={modal.tool} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}