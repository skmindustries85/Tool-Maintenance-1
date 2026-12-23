'use client';
import Link from 'next/link';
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
  const [toAccept, setToAccept] = useState([]);
  const [people, setPeople] = useState({ employees: [], machines: [] });
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    const [is, tk, em, mc] = await Promise.all([
      sb().from('issues').select('id, tool_id, qty, issued_to, machine, job, issued_at, accepted').eq('status', 'open').order('issued_at', { ascending: false }),
      sb().from('tokens').select('*, tool:tools(name, code, unit)').in('status', ['open', 'dispatched', 'received']).order('id', { ascending: false }),
      sb().from('employees').select('id, name, emp_no').eq('active', true).order('name'),
      sb().from('machines').select('id, name, area').eq('active', true).order('name'),
    ]);
    const m = {};
    (is.data || []).forEach((r) => { m[r.tool_id] = (m[r.tool_id] || 0) + r.qty; });
    setInUse(m);
    setToAccept((is.data || []).filter((r) => !r.accepted));
    setRequests(tk.data || []);
    setPeople({ employees: em.data || [], machines: mc.data || [] });
  }, []);
  useEffect(() => { load(); }, [load, tools]);

  const openReq = requests.filter((r) => r.status === 'open' || r.status === 'dispatched');
  const pendingRestock = new Set(openReq.filter((r) => r.kind !== 'exchange').map((r) => r.tool_id));
  const pendingExchange = new Set(openReq.filter((r) => r.kind === 'exchange').map((r) => r.tool_id));
  const awaiting = tools.filter((t) => !t.approved);
  const list = tools.filter(
    (t) => t.approved && t.active && (cls === 'all' || t.tool_class === cls) &&
      `${t.code} ${t.name} ${t.tool_type} ${t.spec || ''} ${t.location || ''}`.toLowerCase().includes(q.toLowerCase())
  );
  const toolOf = (id) => tools.find((t) => t.id === id);
  const done = async (msg) => { await reload(); await load(); notify(msg); };
  const act = async (fn, args, msg) => {
    try { await rpc(fn, args); await done(msg); } catch (e) { notify(e.message, 'error'); }
  };

  return (
    <div>
      <PageHeader
        accent="green"
        title="02. Active Store"
        subtitle="Secondary storage – tools are issued to the shop floor from here and returned here."
        actions={
          <>
            <Btn variant="ghost" onClick={async () => {
              try { const n = await downloadStockReport(tools, { includeMaster: isMaster }); notify(`Stock report downloaded (${n} tools)`); }
              catch (e) { notify(e.message, 'error'); }
            }}>⬇ Stock report (CSV)</Btn>
            {!isMaster && <Btn variant="ghost" onClick={() => setModal({ type: 'add' })}>+ Add tool</Btn>}
            {!isMaster && <Btn variant="green" onClick={() => setModal({ type: 'token' })}>Request token</Btn>}
          </>
        }
      />

      {toAccept.length > 0 && (
        <Card className="mb-5 border-orange-300 p-4">
          <h2 className="mb-1 font-semibold">Issued by master – {isMaster ? 'waiting for the Active store to accept' : 'please accept'} ({toAccept.length})</h2>
          <p className="mb-2 text-xs text-slate-500">
            {isMaster
              ? 'You issued these on behalf of the Active store. They show as accepted once a store user confirms.'
              : 'The master issued these while you were away. Check them and accept, so they count as issued by the Active store.'}
          </p>
          <ul className="divide-y divide-slate-100 text-sm">
            {toAccept.map((r) => {
              const t = toolOf(r.tool_id);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-mono text-xs text-slate-500">#{r.id}</span> <b>{r.qty} × {t?.name}</b>{' '}
                    <span className="font-mono text-xs text-slate-500">{t?.code}</span> → {r.issued_to}
                    {r.machine && <> · {r.machine}</>}{r.job && <> · {r.job}</>}
                    <span className="ml-2 text-xs text-slate-500">{fmtDate(r.issued_at)}</span>
                  </span>
                  {!isMaster && <Btn variant="orange" onClick={() => act('accept_issue', { p_issue: r.id }, `Issue #${r.id} accepted`)}>Accept</Btn>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {!isMaster && requests.length > 0 && (
        <Card className="mb-5 p-4">
          <h2 className="mb-3 font-semibold">My token requests</h2>
          <ul className="divide-y divide-slate-100">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                <span>
                  <b className="font-mono">{tokenNo(r.id)}</b>{' '}
                  {r.kind === 'exchange' ? <Pill tone="red">Damaged exchange</Pill> : <Pill tone="green">Stock</Pill>}{' '}
                  · {r.tool?.name} · {r.kind === 'exchange' ? 'sent' : 'asked'} {r.qty_requested}
                  {r.qty_dispatched > 0 && <> · {r.kind === 'exchange' ? 'new received' : 'sent'} <b>{r.qty_dispatched}</b></>} {r.tool?.unit}
                  <span className="ml-2 text-xs text-slate-500">{fmtDate(r.requested_at)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Pill tone={TONE[r.status]}>{STATUS_TEXT[r.status]}</Pill>
                  {r.status === 'dispatched' && (
                    <Btn variant="green" onClick={() => act('mark_token_received', { p_token: r.id }, `${tokenNo(r.id)} marked received`)}>Mark received</Btn>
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
                    <Btn variant="ghost" className="!border-red-200 !text-red-600 hover:!bg-red-50" onClick={() => {
                      if (confirm(`Withdraw ${t.code} ${t.name}? It will be removed from the approval list.`)) act('withdraw_tool', { p_tool: t.id }, `${t.name} withdrawn`);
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
        <SearchBox value={q} onChange={setQ} placeholder="Search brand, name, use, location…" />
      </div>

      <Table dense head={['Brand', 'Tool', 'Class', 'Ready to issue', 'Damaged', 'Min', 'On shop floor', 'Actions']} empty={list.length === 0 && 'No tools.'}>
        {list.map((t) => (
          <tr key={t.id}>
            <Td className="font-mono text-xs">{t.code}</Td>
            <Td>
              <p className="flex flex-wrap items-center gap-1.5 font-medium">
                <span className="whitespace-nowrap">{t.name}</span>
                {t.location && (
                  <span title="Where it is kept" className="whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-blue-200">📍 {t.location}</span>
                )}
              </p>
              <p className="text-xs text-slate-500">{t.tool_type}{t.spec ? ` · ${t.spec}` : ''}</p>
            </Td>
            <Td><ClassPill cls={t.tool_class} /></Td>
            <Td><StockCell qty={t.secondary_qty} min={t.secondary_min} unit={t.unit} /></Td>
            <Td>
              {(t.active_damaged || 0) > 0
                ? <span className="font-semibold tabular-nums text-red-600">{t.active_damaged} <span className="text-xs font-normal">{t.unit}</span></span>
                : <span className="tabular-nums text-slate-400">0</span>}
            </Td>
            <Td className="tabular-nums text-slate-500">{t.secondary_min}</Td>
            <Td className="tabular-nums">{inUse[t.id] || 0}</Td>
            <Td>
              <div className="flex flex-wrap items-center gap-1">
                <Btn variant="orange" disabled={t.secondary_qty <= 0} onClick={() => setModal({ type: 'issue', tool: t })}>Issue</Btn>
                {!isMaster && (t.active_damaged || 0) > 0 && (pendingExchange.has(t.id)
                  ? <Pill tone="red">Exchange sent</Pill>
                  : <Btn variant="ghost" className="!border-red-200 !text-red-600 hover:!bg-red-50" onClick={() => setModal({ type: 'exchange', tool: t })}>Exchange damaged</Btn>)}
                {pendingRestock.has(t.id)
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
          initial={{ ...modal.tool, spec: modal.tool.spec || '', location: modal.tool.location || '' }}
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
              {modal.tool.location && <>Kept at: <b>📍 {modal.tool.location}</b>.{' '}</>}
              {modal.tool.tool_class === 'insert'
                ? 'Inserts: when damaged, bring them back for an exchange.'
                : 'Drills / taps / cutters must be returned after use.'}
              {isMaster && <> <b>You are issuing for the Active store</b> – a store user will be asked to accept it.</>}
              {people.employees.length === 0 && (
                <> <br /><b className="text-red-600">No employees yet.</b> Add them first in <Link className="underline" href="/employees">Employees</Link>.</>
              )}
            </>
          }
          fields={[
            { name: 'qty', label: 'Quantity', type: 'number', min: 1, max: modal.tool.secondary_qty, required: true },
            { name: 'employee', label: 'Issued to (employee)', type: 'select', numeric: true, required: true,
              options: [{ value: '', label: '— choose employee —' }, ...people.employees.map((e) => ({ value: e.id, label: e.emp_no ? `${e.name} (${e.emp_no})` : e.name }))] },
            { name: 'machine', label: 'Machine', type: 'select', numeric: true,
              options: [{ value: '', label: '— none —' }, ...people.machines.map((m) => ({ value: m.id, label: m.area ? `${m.name} · ${m.area}` : m.name }))] },
            { name: 'job', label: 'Job / department', placeholder: 'e.g. Job 4521' },
          ]}
          initial={{ qty: 1 }}
          submitLabel="Issue"
          variant="orange"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            if (!v.employee) throw new Error('Choose the employee');
            await rpc('issue_tool', { p_tool: modal.tool.id, p_qty: v.qty, p_employee: v.employee, p_machine: v.machine || null, p_job: v.job || null });
            const who = people.employees.find((e) => e.id === v.employee)?.name;
            await done(`${v.qty} × ${modal.tool.name} issued to ${who}`);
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
      {modal?.type === 'exchange' && <TokenRequest tools={tools} tool={modal.tool} kind="exchange" onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}