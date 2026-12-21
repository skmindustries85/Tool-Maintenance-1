'use client';
import { useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { sb, fmtDate } from '@/lib/supabase';
import { Btn, PageHeader, Pill, SearchBox, Table, Td } from '@/components/ui';

const KIND = {
  purchase: ['Purchase', 'blue'],
  transfer: ['Transfer', 'green'],
  issue: ['Issue', 'orange'],
  return: ['Return', 'green'],
  damage: ['Damaged', 'red'],
  exchange: ['Exchange', 'violet'],
  adjust: ['Adjust', 'amber'],
};
const LOC = { supplier: 'Supplier', master: 'Master', active: 'Active store', shop: 'Shop floor', scrap: 'Scrap' };

export default function HistoryPage() {
  const { tools, notify } = useApp();
  const [rows, setRows] = useState([]);
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    let qb = sb().from('movements').select('*, tool:tools(name, code, unit), user:profiles(full_name, email)').order('id', { ascending: false }).limit(500);
    if (kind !== 'all') qb = qb.eq('kind', kind);
    qb.then(({ data, error }) => {
      if (error) notify('Could not load history: ' + error.message, 'error');
      setRows(data || []);
    });
  }, [kind, tools]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = rows.filter((r) => `${r.tool?.code} ${r.tool?.name} ${r.ref || ''} ${r.remark || ''}`.toLowerCase().includes(q.toLowerCase()));

  function exportCsv() {
    const head = ['Date', 'Type', 'Brand', 'Tool', 'Qty', 'From', 'To', 'Ref', 'Remark', 'User'];
    // Prefix cells that Excel would run as a formula (=, +, -, @, tab, CR)
    const esc = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = list.map((r) => [new Date(r.created_at).toISOString(), r.kind, r.tool?.code, r.tool?.name, r.qty, r.from_loc, r.to_loc, r.ref, r.remark, r.user?.full_name || r.user?.email].map(esc).join(','));
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tool-movements-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  return (
    <div>
      <PageHeader title="History" subtitle="Every stock movement, newest first (last 500)." actions={<Btn variant="ghost" onClick={exportCsv}>Export CSV</Btn>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
          <option value="all">All movements</option>
          {Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <SearchBox value={q} onChange={setQ} placeholder="Tool, ref, remark…" />
      </div>
      <Table head={['When', 'Type', 'Tool', 'Qty', 'From → To', 'Ref', 'Remark', 'By']} empty={list.length === 0 && 'No movements yet.'}>
        {list.map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap text-xs text-slate-500">{fmtDate(r.created_at)}</Td>
            <Td><Pill tone={KIND[r.kind]?.[1]}>{KIND[r.kind]?.[0] || r.kind}</Pill></Td>
            <Td><span className="font-mono text-xs text-slate-500">{r.tool?.code}</span> {r.tool?.name}</Td>
            <Td className="font-semibold tabular-nums">{r.qty > 0 && r.kind === 'adjust' ? '+' : ''}{r.qty}</Td>
            <Td className="whitespace-nowrap text-xs">{LOC[r.from_loc]}{r.from_loc !== r.to_loc && <> → {LOC[r.to_loc]}</>}</Td>
            <Td className="text-xs">{r.ref}</Td>
            <Td className="max-w-64 text-xs text-slate-600">{r.remark}</Td>
            <Td className="text-xs text-slate-500">{r.user?.full_name || r.user?.email}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}