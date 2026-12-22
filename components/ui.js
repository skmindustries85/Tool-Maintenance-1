'use client';
import { useEffect, useId, useState } from 'react';
import { level, CLASS_LABEL } from '@/lib/supabase';

// Brand mark: audio-style bars in blue gradient
export function Logo({ light = false }) {
  const h = [8, 14, 20, 12, 18, 10, 16];
  return (
    <span className="flex h-7 items-center gap-[2px]">
      {h.map((v, i) => (
        <span key={i} style={{ height: v }} className={`w-[3px] rounded-full ${light ? 'bg-white' : 'bg-gradient-to-b from-blue-600 to-sky-400'}`} />
      ))}
    </span>
  );
}

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-1 ring-red-200',
  blue: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200',
  orange: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200',
  violet: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200',
  slate: 'bg-slate-50 text-slate-600 ring-1 ring-slate-200',
};

export function Pill({ tone = 'slate', children }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function ClassPill({ cls }) {
  return <Pill tone={cls === 'insert' ? 'violet' : 'blue'}>{CLASS_LABEL[cls]}</Pill>;
}

export function StockCell({ qty, min, unit = 'pcs' }) {
  const l = level(qty, min);
  const color = l === 'empty' ? 'text-red-600' : l === 'low' ? 'text-amber-600' : 'text-slate-900';
  return (
    <div className="flex items-center gap-2">
      <span className={`text-base font-semibold tabular-nums ${color}`}>{qty}</span>
      <span className="text-xs text-slate-400">{unit}</span>
      {l === 'empty' && <Pill tone="red">Empty</Pill>}
      {l === 'low' && <Pill tone="amber">Low</Pill>}
    </div>
  );
}

export function PageHeader({ title, subtitle, accent = 'slate', actions }) {
  const dot = { blue: 'from-blue-600 to-sky-400', green: 'from-emerald-500 to-teal-300', orange: 'from-orange-500 to-amber-300', slate: 'from-slate-500 to-slate-300' }[accent];
  const m = /^(\d+)\.\s*(.*)$/.exec(title);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.25em] text-slate-500">
          <span className={`h-3 w-3 rounded-full bg-gradient-to-br ${dot}`} />
          {m ? `Level ${m[1]}` : 'Tool store'}
        </p>
        <h1 className="text-3xl font-medium tracking-tight text-slate-900 md:text-4xl">{m ? m[2] : title}</h1>
        {subtitle && <p className="mt-1.5 max-w-xl text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Btn({ variant = 'primary', className = '', ...props }) {
  const v = {
    primary: 'bg-[#0b2a6f] text-white shadow-md shadow-blue-900/20 hover:bg-[#123a91]',
    blue: 'bg-gradient-to-r from-blue-700 to-sky-500 text-white shadow-md shadow-blue-600/25 hover:brightness-110',
    green: 'bg-[#0b2a6f] text-white shadow-md shadow-blue-900/20 hover:bg-[#123a91]',
    orange: 'bg-gradient-to-r from-orange-500 to-amber-400 text-white shadow-md shadow-orange-500/25 hover:brightness-105',
    red: 'bg-red-600 text-white hover:bg-red-500',
    ghost: 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${v} ${className}`}
    />
  );
}

export function Tabs({ value, onChange, options }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto whitespace-nowrap rounded-full bg-slate-100 p-1 text-sm">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-full px-4 py-1 transition ${value === o.value ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const CLASS_TABS = [
  { value: 'all', label: 'All' },
  { value: 'insert', label: 'Inserts' },
  { value: 'returnable', label: 'Drills / Taps / Cutters' },
];

export function SearchBox({ value, onChange, placeholder = 'Search…' }) {
  return (
    <input
      type="search"
      aria-label={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-full border sm:w-64 border-slate-200 bg-white px-4 py-2 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
    />
  );
}

export function Card({ className = '', children }) {
  return <div className={`rounded-3xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/50 ${className}`}>{children}</div>;
}

export function Table({ head, children, empty, dense = false }) {
  return (
    <Card className="overflow-x-auto">
      <table className={`w-full min-w-[820px] text-sm [&_td_.flex-wrap]:flex-nowrap ${dense ? '[&_td]:px-2.5 [&_th]:px-2.5' : ''}`}>
        <thead>
          <tr className="border-b border-slate-100 text-left text-[11px] uppercase tracking-[0.15em] text-slate-400">
            {head.map((h, i) => (
              <th key={i} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {empty && <p className="p-8 text-center text-sm text-slate-400">{empty}</p>}
    </Card>
  );
}

export const Td = ({ className = '', children }) => <td className={`px-4 py-3 align-middle ${className}`}>{children}</td>;

export function Modal({ title, onClose, children, wide = false }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`max-h-[90vh] w-full ${wide ? 'max-w-5xl' : 'max-w-md'} overflow-y-auto rounded-3xl bg-white shadow-2xl`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <h3 id={titleId} className="text-lg font-medium tracking-tight">{title}</h3>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full text-xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700">×</button>
        </div>
        <div className="px-6 pb-6 pt-2">{children}</div>
      </div>
    </div>
  );
}

/**
 * Generic form dialog.
 * fields: [{ name, label, type: 'text'|'number'|'select'|'textarea', options:[{value,label}], required, min, max, hint, numeric }]
 */
export function FormModal({ title, intro, fields, initial = {}, submitLabel = 'Save', variant = 'primary', onSubmit, onClose }) {
  const [values, setValues] = useState(() => {
    const v = {};
    fields.forEach((f) => {
      v[f.name] = initial[f.name] ?? (f.type === 'select' ? f.options?.[0]?.value ?? '' : '');
    });
    return v;
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setValues((s) => ({ ...s, [k]: v }));

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const out = {};
      fields.forEach((f) => {
        const raw = values[f.name];
        if (f.type === 'number' || f.numeric) out[f.name] = raw === '' || raw == null ? null : Number(raw);
        else out[f.name] = typeof raw === 'string' ? raw.trim() : raw;
      });
      await onSubmit(out);
      onClose();
    } catch (e2) {
      setErr(e2.message || String(e2));
    } finally {
      setBusy(false);
    }
  }

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-100';
  return (
    <Modal title={title} onClose={onClose}>
      {intro && <div className="mb-4 rounded-2xl bg-gradient-to-br from-blue-50 to-sky-50 p-3.5 text-sm text-slate-600">{intro}</div>}
      <form onSubmit={submit} className="space-y-3.5">
        {fields.map((f) => (
          <label key={f.name} className="block">
            <span className="mb-1 block text-sm font-medium text-slate-700">
              {f.label} {f.required && <span className="text-red-500">*</span>}
            </span>
            {f.type === 'select' ? (
              <select className={inputCls} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)}>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea className={inputCls} rows={2} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />
            ) : (
              <input
                className={inputCls}
                type={f.type || 'text'}
                required={f.required}
                min={f.min}
                max={f.max}
                placeholder={f.placeholder}
                value={values[f.name]}
                onChange={(e) => set(f.name, e.target.value)}
              />
            )}
            {f.hint && <span className="mt-1 block text-xs text-slate-500">{f.hint}</span>}
          </label>
        ))}
        {err && <p className="rounded-xl bg-red-50 p-2.5 text-sm text-red-700">{err}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Btn type="button" variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" variant={variant} disabled={busy} className="px-5 py-2">{busy ? 'Saving…' : submitLabel}</Btn>
        </div>
      </form>
    </Modal>
  );
}