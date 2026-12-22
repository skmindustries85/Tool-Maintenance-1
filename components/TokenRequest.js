'use client';
import { FormModal } from '@/components/ui';
import { rpc, tokenNo } from '@/lib/supabase';

// Active store asks Master for stock (kind 'restock'),
// or sends damaged pcs to Master for new ones (kind 'exchange').
export default function TokenRequest({ tools, tool, kind = 'restock', onClose, onDone }) {
  const exchange = kind === 'exchange';
  const list = tools.filter((t) => t.active && t.approved && (!exchange || (t.active_damaged || 0) > 0));
  const suggest = (t) => (exchange ? t.active_damaged || 1 : Math.max(t.secondary_min * 2 - t.secondary_qty, 1));
  return (
    <FormModal
      title={exchange ? 'Exchange damaged with Master' : 'Request token'}
      intro={
        exchange
          ? tool
            ? `${tool.code} ${tool.name} – Active store holds ${tool.active_damaged || 0} damaged ${tool.unit}. Send them to Master; Master sends the same number of new pcs.`
            : 'Send damaged pcs to Master. Master sends the same number of new pcs to the Active store.'
          : tool
            ? `${tool.code} ${tool.name} – Active store has ${tool.secondary_qty} ${tool.unit}, minimum ${tool.secondary_min}.`
            : 'Ask Master storage to send stock to the Active store. Master sends the stock, you mark it received, then Master closes the token.'
      }
      fields={[
        ...(tool
          ? []
          : [{ name: 'tool', label: 'Tool', type: 'select', numeric: true, options: list.map((t) => ({
              value: t.id,
              label: exchange ? `${t.code} – ${t.name} (damaged ${t.active_damaged})` : `${t.code} – ${t.name} (active ${t.secondary_qty})`,
            })) }]),
        { name: 'qty', label: exchange ? 'Damaged pcs to exchange' : 'Quantity needed', type: 'number', min: 1,
          max: exchange && tool ? tool.active_damaged : undefined, required: true },
        { name: 'note', label: 'Note', type: 'textarea' },
      ]}
      initial={{ qty: tool ? suggest(tool) : 1 }}
      submitLabel={exchange ? 'Send for exchange' : 'Raise token'}
      variant="green"
      onClose={onClose}
      onSubmit={async (v) => {
        const id = await rpc('raise_token', { p_tool: tool ? tool.id : v.tool, p_qty: v.qty, p_note: v.note || null, p_kind: kind });
        await onDone?.(exchange ? `Exchange token ${tokenNo(id)} sent to Master` : `Token ${tokenNo(id)} raised`);
      }}
    />
  );
}
