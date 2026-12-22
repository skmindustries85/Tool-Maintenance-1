'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { sb, rpc, fmtDate } from '@/lib/supabase';
import { downloadCsv } from '@/lib/csv';
import { Btn, FormModal, Modal, PageHeader, Pill, SearchBox, Table, Td } from '@/components/ui';

// Shared screen for the Employees and Machines lists.
const CONFIG = {
  employee: {
    table: 'employees', fk: 'employee_id', rpc: 'save_employee', title: 'Employees', one: 'employee',
    subtitle: 'Shop-floor workers. Choose them from this list when issuing a tool; each one keeps a full history of tools taken and returned.',
    extra: [{ key: 'emp_no', label: 'Employee no.' }, { key: 'department', label: 'Department' }],
    fields: [
      { name: 'name', label: 'Name', required: true, placeholder: 'e.g. Ramesh K' },
      { name: 'emp_no', label: 'Employee no.', placeholder: 'optional' },
      { name: 'department', label: 'Department', placeholder: 'e.g. Production' },
    ],
    args: (id, v) => ({ p_id: id, p_name: v.name, p_emp_no: v.emp_no || null, p_department: v.department || null, p_active: v.active !== 'false' }),
    other: (r) => r.machine, otherLabel: 'Machine',
  },
  machine: {
    table: 'machines', fk: 'machine_id', rpc: 'save_machine', title: 'Machines', one: 'machine',
    subtitle: 'Machines on the shop floor. Choose them from this list when issuing a tool; each one keeps a full history of tools used on it.',
    extra: [{ key: 'area', label: 'Area / line' }],
    fields: [
      { name: 'name', label: 'Machine name', required: true, placeholder: 'e.g. FAORIEP VTL-1' },
      { name: 'area', label: 'Area / line', placeholder: 'e.g. Bay 2' },
    ],
    args: (id, v) => ({ p_id: id, p_name: v.name, p_area: v.area || null, p_active: v.active !== 'false' }),
    other: (r) => r.issued_to, otherLabel: 'Employee',
  },
};

const statusOf = (r) =>
  r.status === 'open' ? ['On shop floor', 'orange'] : r.status === 'cancelled' ? ['Undone', 'slate'] : ['Returned', 'green'];

export default function Directory({ kind }) {
  const c = CONFIG[kind];
  const { notify } = useApp();
  const [rows, setRows] = useState([]);
  const [out, setOut] = useState({});
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState(null);
  const [hist, setHist] = useState(null);

  const load = useCallback(async () => {
    const [list, is] = await Promise.all([
      sb().from(c.table).select('*').order('name'),
      sb().from('issues').select(`${c.fk}, qty`).eq('status', 'open'),
    ]);
    if (list.error) notify(`Could not load ${c.title.toLowerCase()}: ${list.error.message}`, 'error');
    setRows(list.data || []);
    const m = {};
    (is.data || []).forEach((r) => { if (r[c.fk]) m[r[c.fk]] = (m[r[c.fk]] || 0) + r.qty; });
    setOut(m);
  }, [c]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  async function openHistory(item) {
    const { data, error } = await sb()
      .from('issues')
      .select('*, tool:tools(name, code, unit), issuer:profiles!issues_issued_by_fkey(full_name, email)')
      .eq(c.fk, item.id)
      .order('issued_at', { ascending: false })
      .limit(500);
    if (error) return notify('Could not load history: ' + error.message, 'error');
    setHist({ item, rows: data || [] });
  }

  function exportHistory() {
    const head = ['Issued', 'Brand', 'Tool', 'Qty', c.otherLabel, 'Job', 'Status', 'Returned OK', 'Damaged', 'Exchanged', 'Closed', 'Issued by', 'Remark'];
    const lines = hist.rows.map((r) => [
      fmtDate(r.issued_at), r.tool?.code, r.tool?.name, r.qty, c.other(r) || '', r.job || '', statusOf(r)[0],
      r.returned_ok_qty, r.damaged_qty, r.exchanged_qty, r.closed_at ? fmtDate(r.closed_at) : '',
      r.issuer?.full_name || r.issuer?.email || '', r.remark || '',
    ]);
    downloadCsv(`${c.one}-${hist.item.name.replace(/[^\w-]+/g, '_')}-history.csv`, head, lines);
  }

  const list = rows.filter((r) => (showInactive || r.active) &&
    `${r.name} ${c.extra.map((e) => r[e.key] || '').join(' ')}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader
        title={c.title}
        subtitle={c.subtitle}
        actions={<Btn variant="blue" onClick={() => setModal({ item: null })}>+ Add {c.one}</Btn>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} placeholder={`Search ${c.title.toLowerCase()}…`} />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
        </label>
      </div>
      <Table head={['Name', ...c.extra.map((e) => e.label), 'Tools on shop floor now', 'Status', 'Actions']}
        empty={list.length === 0 && (rows.length === 0 ? `No ${c.title.toLowerCase()} yet – click “Add ${c.one}”.` : 'Nothing matches.')}>
        {list.map((r) => (
          <tr key={r.id} className={r.active ? '' : 'opacity-50'}>
            <Td className="font-medium">{r.name}</Td>
            {c.extra.map((e) => <Td key={e.key} className="text-slate-600">{r[e.key] || '—'}</Td>)}
            <Td className="tabular-nums">{out[r.id] || 0}</Td>
            <Td>{r.active ? <Pill tone="green">Active</Pill> : <Pill>Inactive</Pill>}</Td>
            <Td>
              <div className="flex flex-wrap gap-1">
                <Btn variant="ghost" onClick={() => openHistory(r)}>History</Btn>
                <Btn variant="ghost" onClick={() => setModal({ item: r })}>Edit</Btn>
              </div>
            </Td>
          </tr>
        ))}
      </Table>

      {modal && (
        <FormModal
          title={modal.item ? `Edit ${modal.item.name}` : `Add ${c.one}`}
          fields={[...c.fields, ...(modal.item ? [{ name: 'active', label: 'Status', type: 'select', options: [
            { value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive (hidden when issuing)' }] }] : [])]}
          initial={modal.item ? { ...Object.fromEntries(Object.entries(modal.item).map(([k, v]) => [k, v ?? ''])), active: String(modal.item.active) } : {}}
          submitLabel={modal.item ? 'Save' : `Add ${c.one}`}
          variant="blue"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await rpc(c.rpc, c.args(modal.item?.id ?? null, v));
            await load();
            notify(modal.item ? `${v.name} updated` : `${v.name} added`);
          }}
        />
      )}

      {hist && (
        <Modal title={`${hist.item.name} – tool history`} onClose={() => setHist(null)} wide>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <span>{hist.rows.length} issue{hist.rows.length === 1 ? '' : 's'} · {hist.rows.filter((r) => r.status === 'open').length} still on the shop floor</span>
            {hist.rows.length > 0 && <Btn variant="ghost" onClick={exportHistory}>⬇ Export CSV</Btn>}
          </div>
          <Table head={['Issued', 'Tool', 'Qty', c.otherLabel, 'Status', 'Back / damaged / exchanged', 'Closed']} empty={hist.rows.length === 0 && 'No tools issued yet.'}>
            {hist.rows.map((r) => {
              const [st, tone] = statusOf(r);
              return (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDate(r.issued_at)}<br />#{r.id} by {r.issuer?.full_name || r.issuer?.email || '—'}</Td>
                  <Td><span className="font-mono text-xs text-slate-500">{r.tool?.code}</span> {r.tool?.name}{r.job && <span className="block text-xs text-slate-500">{r.job}</span>}</Td>
                  <Td className="font-semibold tabular-nums">{r.qty}</Td>
                  <Td className="text-slate-600">{c.other(r) || '—'}</Td>
                  <Td><Pill tone={tone}>{st}</Pill></Td>
                  <Td className="tabular-nums text-xs">{r.returned_ok_qty} / {r.damaged_qty} / {r.exchanged_qty}</Td>
                  <Td className="whitespace-nowrap text-xs text-slate-500">{r.closed_at ? fmtDate(r.closed_at) : '—'}</Td>
                </tr>
              );
            })}
          </Table>
        </Modal>
      )}
    </div>
  );
}
