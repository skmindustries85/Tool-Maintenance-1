'use client';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { sb, rpc, fmtDate } from '@/lib/supabase';
import { Btn, Card, FormModal, PageHeader, Pill, SearchBox, Table, Td } from '@/components/ui';

const KIND = {
  purchase: ['Purchase', 'blue'],
  transfer: ['Transfer', 'green'],
  issue: ['Issue', 'orange'],
  return: ['Return', 'green'],
  damage: ['Damaged', 'red'],
  exchange: ['Exchange', 'violet'],
  damage_return: ['Damaged → Master', 'red'],
  scrap: ['Scrapped', 'red'],
  adjust: ['Adjust', 'amber'],
  revert: ['Undo', 'slate'],
};
const LOC = {
  supplier: 'Supplier', master: 'Master', active: 'Active store', shop: 'Shop floor', scrap: 'Scrap',
  active_damaged: 'Active store (damaged)', master_damaged: 'Master (damaged)',
};
const MASTER_ONLY_KINDS = ['purchase', 'scrap'];

const dayLabel = (d) => new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeLabel = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const signed = (r) => ((r.kind === 'adjust' || (r.kind === 'revert' && r.from_loc === r.to_loc)) && r.qty > 0 ? '+' : '') + r.qty;
const describe = (r) => `${KIND[r.kind]?.[0] || r.kind} ${signed(r)} (${LOC[r.from_loc] || r.from_loc || ''}${r.from_loc !== r.to_loc ? ` → ${LOC[r.to_loc] || r.to_loc}` : ''})`;
const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export default function HistoryPage() {
  const { tools, profile, reload, notify } = useApp();
  const isMaster = profile.role === 'master';
  const [rows, setRows] = useState([]);
  const [reports, setReports] = useState([]);
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    let qb = sb()
      .from('movements')
      .select('*, tool:tools(name, code, unit), user:profiles!movements_user_id_fkey(full_name, email), undoer:profiles!movements_reverted_by_fkey(full_name, email)')
      .order('id', { ascending: false })
      .limit(1000);
    if (kind !== 'all') qb = qb.eq('kind', kind);
    if (from) qb = qb.gte('created_at', new Date(from).toISOString());
    if (to) qb = qb.lte('created_at', new Date(to).toISOString());
    const [mv, rp] = await Promise.all([
      qb,
      sb().from('corrections')
        .select('*, requester:profiles!corrections_requested_by_fkey(full_name, email), movement:movements(id, op_id, kind, qty, from_loc, to_loc, ref, remark, created_at, tool:tools(name, code, unit))')
        .eq('status', 'open').order('id', { ascending: false }),
    ]);
    if (mv.error) notify('Could not load history: ' + mv.error.message, 'error');
    setRows(mv.data || []);
    setReports(rp.data || []);
  }, [kind, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load, tools]);

  const reportedOps = new Set(reports.map((r) => r.movement?.op_id));
  const list = rows.filter((r) =>
    `${r.tool?.code} ${r.tool?.name} ${r.ref || ''} ${r.remark || ''} ${r.user?.full_name || ''} ${KIND[r.kind]?.[0] || ''}`.toLowerCase().includes(q.toLowerCase()));
  const groupOf = (m) => rows.filter((r) => r.op_id === m.op_id);
  const done = async (msg) => { await reload(); await load(); notify(msg); };

  function today() {
    const s = new Date(); s.setHours(0, 0, 0, 0);
    setFrom(localInput(s)); setTo('');
  }

  function exportCsv() {
    const head = ['Date', 'Time', 'Type', 'Brand', 'Tool', 'Qty', 'From', 'To', 'Ref', 'Remark', 'User', 'Undone'];
    const esc = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = list.map((r) => [
      new Date(r.created_at).toLocaleDateString('en-IN'), timeLabel(r.created_at), KIND[r.kind]?.[0] || r.kind, r.tool?.code, r.tool?.name,
      r.qty, LOC[r.from_loc] || r.from_loc, LOC[r.to_loc] || r.to_loc, r.ref, r.remark, r.user?.full_name || r.user?.email,
      r.reverted_at ? `Yes – ${fmtDate(r.reverted_at)}` : '',
    ].map(esc).join(','));
    const blob = new Blob(['\uFEFF' + [head.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tool-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  let lastDay = '';
  return (
    <div>
      <PageHeader
        title="History"
        subtitle={isMaster
          ? 'Every stock movement, newest first. Undo reverses a wrong entry – the undo is logged too.'
          : 'Stock movements of the Active store and shop floor. Spotted a mistake? Click “Report mistake” and the master will correct it.'}
        actions={<Btn variant="ghost" onClick={exportCsv}>Export CSV</Btn>}
      />

      {reports.length > 0 && (
        <Card className="mb-5 border-red-300 p-4">
          <h2 className="mb-1 font-semibold">{isMaster ? 'Mistake reports from the Active store' : 'Your reported mistakes – waiting for master'} ({reports.length})</h2>
          {isMaster && <p className="mb-2 text-xs text-slate-500">Check each one. Undo reverses the wrong entry and corrects the stock; Dismiss if the entry was right.</p>}
          <ul className="divide-y divide-slate-100 text-sm">
            {reports.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  {c.movement && <Pill tone={KIND[c.movement.kind]?.[1]}>{KIND[c.movement.kind]?.[0]}</Pill>}{' '}
                  <b>{c.movement?.tool?.name}</b> <span className="font-mono text-xs text-slate-500">{c.movement?.tool?.code}</span>{' '}
                  · {c.movement?.qty} · {c.movement?.ref} · {c.movement && fmtDate(c.movement.created_at)}
                  <span className="block text-xs text-slate-600">“{c.reason}” – {c.requester?.full_name || c.requester?.email}, {fmtDate(c.requested_at)}</span>
                </span>
                {isMaster && c.movement && (
                  <span className="flex gap-1">
                    <Btn variant="red" onClick={() => setModal({ type: 'undo', row: c.movement, reason: c.reason })}>Undo entry</Btn>
                    <Btn variant="ghost" onClick={() => setModal({ type: 'dismiss', report: c })}>Dismiss</Btn>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <select aria-label="Movement type" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm">
          <option value="all">All movements</option>
          {Object.entries(KIND).filter(([k]) => isMaster || !MASTER_ONLY_KINDS.includes(k)).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <SearchBox value={q} onChange={setQ} placeholder="Tool, ref, remark, user…" />
        <label className="text-xs text-slate-500">From
          <input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-0.5 block rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800" />
        </label>
        <label className="text-xs text-slate-500">To
          <input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className="mt-0.5 block rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800" />
        </label>
        <Btn variant="ghost" onClick={today}>Today</Btn>
        {(from || to) && <Btn variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</Btn>}
      </div>

      <Table head={['Time', 'Type', 'Tool', 'Qty', 'From → To', 'Ref', 'Remark', 'By', '']} empty={list.length === 0 && 'No movements for this search.'}>
        {list.map((r) => {
          const day = dayLabel(r.created_at);
          const divider = day !== lastDay;
          lastDay = day;
          const undone = !!r.reverted_at;
          return (
            <Fragment key={r.id}>
              {divider && (
                <tr className="bg-slate-50/80">
                  <td colSpan={9} className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">{day}</td>
                </tr>
              )}
              <tr className={undone ? 'bg-slate-50/50 text-slate-400' : ''}>
                <Td className="whitespace-nowrap text-xs text-slate-500">{timeLabel(r.created_at)}</Td>
                <Td>
                  <Pill tone={KIND[r.kind]?.[1]}>{KIND[r.kind]?.[0] || r.kind}</Pill>
                  {undone && <span className="mt-1 block"><Pill>Undone</Pill></span>}
                </Td>
                <Td className={undone ? 'line-through' : ''}><span className="font-mono text-xs text-slate-500">{r.tool?.code}</span> {r.tool?.name}</Td>
                <Td className={`font-semibold tabular-nums ${undone ? 'line-through' : ''}`}>{signed(r)}</Td>
                <Td className="whitespace-nowrap text-xs">{LOC[r.from_loc] || r.from_loc}{r.from_loc !== r.to_loc && <> → {LOC[r.to_loc] || r.to_loc}</>}</Td>
                <Td className="text-xs">{r.ref}</Td>
                <Td className="max-w-64 text-xs text-slate-600">
                  {r.remark}
                  {undone && <span className="block text-slate-400">Undone {fmtDate(r.reverted_at)}{r.undoer ? ` by ${r.undoer.full_name || r.undoer.email}` : ''}</span>}
                </Td>
                <Td className="text-xs text-slate-500">{r.user?.full_name || r.user?.email}</Td>
                <Td>
                  {!undone && r.kind !== 'revert' && (isMaster
                    ? <Btn variant="ghost" className="!px-2.5 !py-0.5 !text-xs" onClick={() => setModal({ type: 'undo', row: r })}>Undo</Btn>
                    : reportedOps.has(r.op_id)
                      ? <Pill tone="amber">Reported</Pill>
                      : <Btn variant="ghost" className="!px-2.5 !py-0.5 !text-xs" onClick={() => setModal({ type: 'report', row: r })}>Report mistake</Btn>)}
                </Td>
              </tr>
            </Fragment>
          );
        })}
      </Table>
      {rows.length >= 1000 && <p className="mt-2 text-xs text-slate-500">Showing the newest 1000 entries – narrow the dates to see older ones.</p>}

      {modal?.type === 'undo' && (() => {
        const grp = groupOf(modal.row);
        const parts = (grp.length ? grp : [modal.row]).map(describe).join(' + ');
        return (
          <FormModal
            title={`Undo – ${modal.row.tool?.name || 'entry'}`}
            intro={`This reverses: ${parts}${modal.row.ref ? ` [${modal.row.ref}]` : ''}, and corrects the stock. The original stays in History marked “Undone”, and an Undo entry is added. Entries for the same issue must be undone newest first.`}
            fields={[{ name: 'reason', label: 'Reason for the undo', required: true, placeholder: 'e.g. exchange entered twice' }]}
            initial={{ reason: modal.reason || '' }}
            submitLabel="Undo entry"
            variant="red"
            onClose={() => setModal(null)}
            onSubmit={async (v) => {
              if (!v.reason) throw new Error('Give a reason');
              await rpc('undo_movement', { p_movement: modal.row.id, p_reason: v.reason });
              await done('Entry undone – stock corrected');
            }}
          />
        );
      })()}

      {modal?.type === 'report' && (
        <FormModal
          title="Report a mistake to the master"
          intro={`${describe(modal.row)} · ${modal.row.tool?.code} ${modal.row.tool?.name} · ${modal.row.ref || ''} · ${fmtDate(modal.row.created_at)}. The master will check it and undo it if it is wrong.`}
          fields={[{ name: 'reason', label: 'What is wrong?', type: 'textarea', required: true }]}
          submitLabel="Send to master"
          variant="red"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            if (!v.reason) throw new Error('Describe the mistake');
            await rpc('report_mistake', { p_movement: modal.row.id, p_reason: v.reason });
            await done('Mistake reported to the master');
          }}
        />
      )}

      {modal?.type === 'dismiss' && (
        <FormModal
          title="Dismiss mistake report"
          intro={`“${modal.report.reason}” – the entry stays as it is.`}
          fields={[{ name: 'note', label: 'Note (optional)' }]}
          submitLabel="Dismiss"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            await rpc('dismiss_correction', { p_id: modal.report.id, p_note: v.note || null });
            await done('Report dismissed');
          }}
        />
      )}
    </div>
  );
}
