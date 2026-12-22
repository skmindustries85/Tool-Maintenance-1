'use client';
import { sb, CLASS_LABEL, level } from '@/lib/supabase';

// Quote a cell for CSV and stop spreadsheet formula injection (=, +, -, @ …)
function cell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename, head, rows) {
  const text = [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  // BOM so Excel shows symbols like Ø correctly
  const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const STATUS = { empty: 'EMPTY', low: 'LOW', ok: 'OK' };

// Current stock of every approved tool, at all three levels.
// Store users get no Master storage columns.
export async function downloadStockReport(tools, { includeMaster = true } = {}) {
  const { data, error } = await sb().from('issues').select('tool_id, qty').eq('status', 'open');
  if (error) throw new Error('Could not load shop floor stock: ' + error.message);
  const onFloor = {};
  (data || []).forEach((r) => { onFloor[r.tool_id] = (onFloor[r.tool_id] || 0) + r.qty; });

  const list = tools.filter((t) => t.approved).sort((a, b) => a.code.localeCompare(b.code));
  const head = [
    'Brand', 'Tool', 'Class', 'Type', 'Recommended use', 'Location', 'Unit',
    ...(includeMaster ? ['Master stock', 'Master min', 'Master status', 'Damaged with master'] : []),
    'Active store stock', 'Active store min', 'Active store status', 'Damaged in active store',
    'On shop floor', ...(includeMaster ? ['Total good stock'] : []), 'Tool status',
  ];
  const rows = list.map((t) => {
    const floor = onFloor[t.id] || 0;
    return [
      t.code, t.name, CLASS_LABEL[t.tool_class], t.tool_type, t.spec || '', t.location || '', t.unit,
      ...(includeMaster ? [t.master_qty, t.master_min, STATUS[level(t.master_qty, t.master_min)], t.master_damaged || 0] : []),
      t.secondary_qty, t.secondary_min, STATUS[level(t.secondary_qty, t.secondary_min)], t.active_damaged || 0,
      floor, ...(includeMaster ? [t.master_qty + t.secondary_qty + floor] : []), t.active ? 'Active' : 'Inactive',
    ];
  });
  const now = new Date();
  rows.push([]);
  rows.push(['Report generated', now.toLocaleString()]);
  const stamp = now.toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
  downloadCsv(`stock-report-${stamp}.csv`, head, rows);
  return list.length;
}