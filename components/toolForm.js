'use client';
import { TOOL_TYPES } from '@/lib/supabase';

const typeOptions = TOOL_TYPES.map((t) => ({ value: t, label: t === 'Insert' ? 'Insert  (exchange when damaged)' : `${t}  (use & return)` }));

// Fields shared by "Add tool" (master and Active store) and "Edit tool" (master)
export const toolFields = [
  { name: 'code', label: 'Tool brand', required: true, placeholder: 'e.g. SECO' },
  { name: 'name', label: 'Name', required: true, placeholder: 'e.g. CNMG 120408 insert' },
  { name: 'tool_type', label: 'Type', type: 'select', options: typeOptions },
  { name: 'spec', label: 'Recommended use', placeholder: 'e.g. Steel roughing, cast iron finishing' },
  { name: 'location', label: 'Location', placeholder: 'optional – where it is kept, e.g. Rack A3 / Cabinet 2' },
  { name: 'unit', label: 'Unit', placeholder: 'pcs' },
  { name: 'master_min', label: 'Master minimum (warn at or below)', type: 'number', min: 0, required: true },
  { name: 'secondary_min', label: 'Active store minimum (warn at or below)', type: 'number', min: 0, required: true },
];

export const toolDefaults = { unit: 'pcs', master_min: 5, secondary_min: 2, opening: 0 };

export const addToolArgs = (v) => ({
  p_code: v.code, p_name: v.name, p_type: v.tool_type, p_spec: v.spec || null, p_unit: v.unit || 'pcs',
  p_master_min: v.master_min ?? 0, p_secondary_min: v.secondary_min ?? 0, p_opening: v.opening ?? 0,
  p_location: v.location || null,
});

// For correcting a tool that is still waiting for approval
export const pendingToolArgs = (id, v) => ({
  p_tool: id, p_code: v.code, p_name: v.name, p_type: v.tool_type, p_spec: v.spec || null, p_unit: v.unit || 'pcs',
  p_master_min: v.master_min ?? 0, p_secondary_min: v.secondary_min ?? 0,
  p_location: v.location || null,
});