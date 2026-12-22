'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { sb, rpc, must, classForType, fmtDate } from '@/lib/supabase';
import { Btn, Card, ClassPill, FormModal, PageHeader, Pill, SearchBox, StockCell, Table, Tabs, Td, CLASS_TABS } from '@/components/ui';
import { toolFields, toolDefaults, addToolArgs } from '@/components/toolForm';
import { downloadStockReport } from '@/lib/csv';

export default function MasterPage() {
  const { tools, profile, reload, notify } = useApp();
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('all');
  const [showInactive, setShowInactive] = useState(false);
  const [modal, setModal] = useState(null);
  const [notes, setNotes] = useState([]);
  const [creators, setCreators] = useState({});

  const pendingTools = tools.filter((t) => !t.approved);

  const loadExtra = useCallback(async () => {
    const [n, p] = await Promise.all([
      sb().from('notes').select('*').eq('acknowledged', false).order('created_at', { ascending: false }),
      sb().from('profiles').select('id, full_name, email'),
    ]);
    setNotes(n.data || []);
    const m = {};
    (p.data || []).forEach((u) => { m[u.id] = u.full_name || u.email; });
    setCreators(m);
  }, []);
  useEffect(() => { loadExtra(); }, [loadExtra, tools]);

  if (profile.role !== 'master') return null;

  const list = tools.filter(
    (t) => t.approved && (showInactive || t.active) && (cls === 'all' || t.tool_class === cls) &&
      `${t.code} ${t.name} ${t.tool_type} ${t.spec || ''} ${t.location || ''}`.toLowerCase().includes(q.toLowerCase())
  );
  const done = async (msg) => { await reload(); await loadExtra(); notify(msg); };
  const act = async (fn, args, msg) => {
    try { await rpc(fn, args); await done(msg); } catch (e) { notify(e.message, 'error'); }
  };
  const close = () => setModal(null);
  const exportStock = async () => {
    try { const n = await downloadStockReport(tools); notify(`Stock report downloaded (${n} tools)`); }
    catch (e) { notify(e.message, 'error'); }
  };
  const toolRow = (v) => ({
    code: v.code, name: v.name, tool_type: v.tool_type, tool_class: classForType(v.tool_type),
    spec: v.spec || null, location: v.location || null, unit: v.unit || 'pcs', master_min: v.master_min ?? 0, secondary_min: v.secondary_min ?? 0,
  });

  return (
    <div>
      <PageHeader
        accent="blue"
        title="01. Master Storage"
        subtitle="Central inventory – new purchases are received here and sent to the Active store."
        actions={
          <>
            <Btn variant="ghost" onClick={exportStock}>⬇ Stock report (CSV)</Btn>
            <Btn variant="blue" onClick={() => setModal({ type: 'add' })}>+ Add tool</Btn>
          </>
        }
      />

      {pendingTools.length > 0 && (
        <Card className="mb-5 border-violet-300 p-4">
          <h2 className="mb-1 font-semibold">Tools waiting for your approval ({pendingTools.length})</h2>
          <p className="mb-3 text-xs text-slate-500">Added by the Active store. Check the details – edit if needed – then approve or reject.</p>
          <ul className="divide-y divide-slate-100">
            {pendingTools.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{t.name} <span className="font-mono text-xs text-slate-500">{t.code}</span></p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <ClassPill cls={t.tool_class} />
                    <span>{t.tool_type}{t.spec ? ` · ${t.spec}` : ''}</span>
                    <span>min master {t.master_min} · active {t.secondary_min}</span>
                    <span>by {creators[t.created_by] || '—'} · {fmtDate(t.created_at)}</span>
                  </div>
                </div>
                <div className="flex gap-1">
                  <Btn variant="green" onClick={() => act('approve_tool', { p_tool: t.id }, `${t.name} approved`)}>Approve</Btn>
                  <Btn variant="ghost" className="!px-3" onClick={() => setModal({ type: 'edit', tool: t })}>Edit</Btn>
                  <Btn variant="ghost" onClick={() => { if (confirm(`Reject and delete ${t.name}?`)) act('reject_tool', { p_tool: t.id }, `${t.name} rejected`); }}>Reject</Btn>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {tools.some((t) => (t.master_damaged || 0) > 0) && (
        <Card className="mb-5 border-red-200 p-4">
          <h2 className="mb-1 font-semibold">Damaged tools with master</h2>
          <p className="mb-2 text-xs text-slate-500">Received from the Active store in exchange for new pcs. Scrap them once disposed of.</p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {tools.filter((t) => (t.master_damaged || 0) > 0).map((t) => (
              <li key={t.id}>
                <button className="rounded-full border border-red-200 bg-red-50 px-3 py-1 hover:bg-red-100" onClick={() => setModal({ type: 'scrap', tool: t })}>
                  <span className="font-mono text-xs">{t.code}</span> {t.name} · <b className="text-red-700">{t.master_damaged}</b>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={cls} onChange={setCls} options={CLASS_TABS} />
        <SearchBox value={q} onChange={setQ} placeholder="Search brand, name, use, location…" />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive
        </label>
      </div>

      <Table
        dense
        head={['Brand', 'Tool', 'Class', 'Master stock', 'Min', 'Active store', 'Damaged from Active', 'Actions']}
        empty={list.length === 0 && (tools.length === 0 ? 'No tools yet – click “Add tool”.' : 'Nothing matches.')}
      >
        {list.map((t) => (
          <tr key={t.id} className={t.active ? '' : 'opacity-50'}>
            <Td className="font-mono text-xs">{t.code}</Td>
            <Td>
              <p className="font-medium">{t.name}</p>
              <p className="text-xs text-slate-500">{t.tool_type}{t.spec ? ` · ${t.spec}` : ''}</p>
              {t.location && <p className="text-xs text-slate-500">📍 {t.location}</p>}
            </Td>
            <Td><ClassPill cls={t.tool_class} /> {!t.active && <Pill>inactive</Pill>}</Td>
            <Td>
              <StockCell qty={t.master_qty} min={t.master_min} unit={t.unit} />
            </Td>
            <Td className="tabular-nums text-slate-500">{t.master_min}</Td>
            <Td className="tabular-nums">
              {t.secondary_qty}
            </Td>
            <Td>
              {(t.master_damaged || 0) > 0 ? (
                <span className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums text-red-600">{t.master_damaged} <span className="text-xs font-normal">{t.unit}</span></span>
                  <Btn variant="ghost" className="!px-2.5 !py-0.5 !text-xs" onClick={() => setModal({ type: 'scrap', tool: t })}>Scrap</Btn>
                </span>
              ) : <span className="tabular-nums text-slate-400">0</span>}
              {(t.active_damaged || 0) > 0 && <span className="mt-0.5 block text-xs text-slate-500">+{t.active_damaged} still in Active store</span>}
            </Td>
            <Td>
              <div className="flex flex-wrap gap-1">
                <Btn variant="ghost" className="!px-3" onClick={() => setModal({ type: 'receive', tool: t })}>Receive</Btn>
                <Btn variant="ghost" className="!px-3" onClick={() => setModal({ type: 'transfer', tool: t })}>Send → Active</Btn>
                <Btn variant="ghost" className="!px-3" onClick={() => setModal({ type: 'adjust', tool: t })}>Adjust</Btn>
                <Btn variant="ghost" className="!px-3" onClick={() => setModal({ type: 'edit', tool: t })}>Edit</Btn>
                <Btn variant="ghost" className="!border-red-200 !px-3 !text-red-600 hover:!bg-red-50" onClick={() => setModal({ type: 'delete', tool: t })}>Delete</Btn>
              </div>
            </Td>
          </tr>
        ))}
      </Table>

      {notes.length > 0 && (
        <Card className="mt-6 p-4">
          <h2 className="mb-3 font-semibold">Notes ({notes.length})</h2>
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.id} className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border p-3 text-sm ${n.kind === 'master_low' ? 'border-blue-200 bg-blue-50' : 'border-amber-200 bg-amber-50'}`}>
                <span>{n.message} <span className="text-xs text-slate-500">· {fmtDate(n.created_at)}</span></span>
                <button className="text-xs font-medium text-slate-700 hover:underline" onClick={() => act('acknowledge_note', { p_note: n.id }, 'Note acknowledged')}>Acknowledge</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {modal?.type === 'add' && (
        <FormModal
          title="Add new tool"
          fields={[...toolFields, { name: 'opening', label: 'Opening stock in Master', type: 'number', min: 0, hint: 'Optional. Recorded as a purchase.' }]}
          initial={toolDefaults}
          submitLabel="Add tool"
          variant="blue"
          onClose={close}
          onSubmit={async (v) => {
            await rpc('add_tool', addToolArgs(v));
            await done(`${v.name} added`);
          }}
        />
      )}

      {modal?.type === 'edit' && (
        <FormModal
          title={`Edit ${modal.tool.code}`}
          fields={[...toolFields, { name: 'active', label: 'Status', type: 'select', options: [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive (hidden)' }] }]}
          initial={{ ...modal.tool, spec: modal.tool.spec || '', location: modal.tool.location || '', active: String(modal.tool.active) }}
          onClose={close}
          onSubmit={async (v) => {
            await must(sb().from('tools').update({ ...toolRow(v), active: v.active === 'true' }).eq('id', modal.tool.id));
            await done('Tool updated');
          }}
        />
      )}

      {modal?.type === 'receive' && (
        <FormModal
          title={`Receive purchase – ${modal.tool.name}`}
          intro={`Newly purchased stock goes into Master storage. Now: ${modal.tool.master_qty} ${modal.tool.unit}.`}
          fields={[
            { name: 'qty', label: 'Quantity received', type: 'number', min: 1, required: true },
            { name: 'ref', label: 'PO / invoice no.' },
            { name: 'remark', label: 'Remark', type: 'textarea' },
          ]}
          submitLabel="Receive"
          variant="blue"
          onClose={close}
          onSubmit={async (v) => {
            await rpc('receive_purchase', { p_tool: modal.tool.id, p_qty: v.qty, p_ref: v.ref || null, p_remark: v.remark || null });
            await done(`${v.qty} ${modal.tool.unit} received into Master`);
          }}
        />
      )}

      {modal?.type === 'transfer' && (
        <FormModal
          title={`Send to Active store – ${modal.tool.name}`}
          intro={`Authorized stock transfer. Master has ${modal.tool.master_qty}, Active store has ${modal.tool.secondary_qty} ${modal.tool.unit}. (To answer a request, use the Tokens page instead.)`}
          fields={[
            { name: 'qty', label: 'Quantity to send', type: 'number', min: 1, max: modal.tool.master_qty, required: true },
            { name: 'remark', label: 'Remark', type: 'textarea' },
          ]}
          submitLabel="Transfer"
          variant="green"
          onClose={close}
          onSubmit={async (v) => {
            await rpc('transfer_to_active', { p_tool: modal.tool.id, p_qty: v.qty, p_remark: v.remark || null });
            await done(`${v.qty} ${modal.tool.unit} sent to Active store`);
          }}
        />
      )}

      {modal?.type === 'delete' && (
        <FormModal
          title={`Delete ${modal.tool.name}`}
          intro={`This permanently deletes the tool ${modal.tool.code} ${modal.tool.name}${modal.tool.spec ? ` (${modal.tool.spec})` : ''} and ALL its history – stock movements, shop-floor issues, token requests and notes – for both Master and Active store. Current stock: Master ${modal.tool.master_qty}, Active store ${modal.tool.secondary_qty} ${modal.tool.unit}. This cannot be undone. To keep the history, set the tool Inactive with Edit instead.`}
          fields={[{ name: 'confirm', label: `Type the brand “${modal.tool.code}” to confirm`, required: true, placeholder: modal.tool.code }]}
          submitLabel="Delete permanently"
          variant="red"
          onClose={close}
          onSubmit={async (v) => {
            if ((v.confirm || '').trim() !== modal.tool.code) throw new Error(`Type ${modal.tool.code} exactly to confirm`);
            await rpc('delete_tool', { p_tool: modal.tool.id, p_confirm: v.confirm.trim() });
            await done(`${modal.tool.name} and its history deleted`);
          }}
        />
      )}

      {modal?.type === 'scrap' && (
        <FormModal
          title={`Scrap damaged – ${modal.tool.name}`}
          intro={`Master holds ${modal.tool.master_damaged} damaged ${modal.tool.unit} received from the Active store. Scrapped pcs leave the store for good (logged in History).`}
          fields={[
            { name: 'qty', label: 'Damaged pcs to scrap', type: 'number', min: 1, max: modal.tool.master_damaged, required: true },
            { name: 'remark', label: 'Remark', placeholder: 'e.g. sent for regrinding / scrap bin' },
          ]}
          initial={{ qty: modal.tool.master_damaged }}
          submitLabel="Scrap"
          variant="red"
          onClose={close}
          onSubmit={async (v) => {
            await rpc('scrap_damaged', { p_tool: modal.tool.id, p_qty: v.qty, p_remark: v.remark || null });
            await done(`${v.qty} damaged ${modal.tool.name} scrapped`);
          }}
        />
      )}

      {modal?.type === 'adjust' && (
        <FormModal
          title={`Stock correction – ${modal.tool.name}`}
          intro={`Use after a physical count. Master: ${modal.tool.master_qty}, Active store: ${modal.tool.secondary_qty}, damaged in Active store: ${modal.tool.active_damaged || 0}, damaged with master: ${modal.tool.master_damaged || 0}. The change is logged in History. To reverse a wrong entry, use Undo in History instead.`}
          fields={[
            { name: 'loc', label: 'Location', type: 'select', options: [
              { value: 'master', label: 'Master storage' }, { value: 'active', label: 'Active store' },
              { value: 'active_damaged', label: 'Active store – damaged' }, { value: 'master_damaged', label: 'Master – damaged' },
            ] },
            { name: 'qty', label: 'Correct quantity', type: 'number', min: 0, required: true },
            { name: 'reason', label: 'Reason', required: true, placeholder: 'e.g. Physical count Dec' },
          ]}
          submitLabel="Save correction"
          variant="orange"
          onClose={close}
          onSubmit={async (v) => {
            await rpc('adjust_stock', { p_tool: modal.tool.id, p_location: v.loc, p_new_qty: v.qty, p_reason: v.reason });
            await done('Stock corrected');
          }}
        />
      )}
    </div>
  );
}