-- ============================================================
-- Migration v9 – optional "Location" for each tool (where it is kept, e.g. Rack A3)
-- Run once in Supabase → SQL Editor (after migration_v8.sql). Safe to run again.
-- Existing tools simply have no location until you add one with Edit.
-- ============================================================

alter table public.tools add column if not exists location text;
alter table public.tools drop constraint if exists tools_location_len;
alter table public.tools add  constraint tools_location_len check (length(coalesce(location, '')) <= 120);
grant update (location) on public.tools to authenticated;

drop function if exists public.add_tool(text, text, text, text, text, int, int, int);
drop function if exists public.update_pending_tool(bigint, text, text, text, text, text, int, int);

create or replace function public.add_tool(
  p_code text, p_name text, p_type text, p_spec text, p_unit text,
  p_master_min int, p_secondary_min int, p_opening int default 0, p_location text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare r text := public.my_role(); new_id bigint;
begin
  perform public._require('storekeeper','master');
  if coalesce(trim(p_code),'') = '' or coalesce(trim(p_name),'') = '' then
    raise exception 'Tool brand and name are required';
  end if;
  if public._tool_exists(p_code, p_name, p_spec) then
    raise exception 'A tool "% – %" already exists',
      trim(p_code), trim(p_name) || coalesce(' (' || nullif(trim(p_spec), '') || ')', '');
  end if;
  insert into public.tools(code, name, tool_class, tool_type, spec, unit, master_min, secondary_min, location,
                           approved, created_by, approved_by, approved_at)
  values (trim(p_code), trim(p_name),
          case when p_type = 'Insert' then 'insert' else 'returnable' end,
          coalesce(nullif(p_type, ''), 'Other'), nullif(trim(p_spec), ''),
          coalesce(nullif(trim(p_unit), ''), 'pcs'),
          greatest(coalesce(p_master_min, 0), 0), greatest(coalesce(p_secondary_min, 0), 0),
          nullif(trim(p_location), ''),
          r = 'master', auth.uid(),
          case when r = 'master' then auth.uid() end,
          case when r = 'master' then now() end)
  returning id into new_id;
  if r = 'master' and coalesce(p_opening, 0) > 0 then
    perform public.receive_purchase(new_id, p_opening, 'Opening stock', null);
  end if;
  return new_id;
end $$;

create or replace function public.update_pending_tool(
  p_tool bigint, p_code text, p_name text, p_type text, p_spec text, p_unit text,
  p_master_min int, p_secondary_min int, p_location text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tools;
begin
  perform public._require('storekeeper','master');
  select * into t from public.tools where id = p_tool for update;
  if t.id is null or t.approved then
    raise exception 'This tool is not waiting for approval any more';
  end if;
  if public.my_role() <> 'master' and t.created_by is distinct from auth.uid() then
    raise exception 'Only the person who sent this tool (or the master) can change it';
  end if;
  if coalesce(trim(p_code),'') = '' or coalesce(trim(p_name),'') = '' then
    raise exception 'Tool brand and name are required';
  end if;
  if public._tool_exists(p_code, p_name, p_spec, p_tool) then
    raise exception 'A tool with this brand, name and specification already exists';
  end if;
  update public.tools set
    code = trim(p_code), name = trim(p_name),
    tool_class = case when p_type = 'Insert' then 'insert' else 'returnable' end,
    tool_type = coalesce(nullif(p_type, ''), 'Other'),
    spec = nullif(trim(p_spec), ''),
    unit = coalesce(nullif(trim(p_unit), ''), 'pcs'),
    master_min = greatest(coalesce(p_master_min, 0), 0),
    secondary_min = greatest(coalesce(p_secondary_min, 0), 0),
    location = nullif(trim(p_location), '')
  where id = p_tool;
end $$;

revoke execute on function public.add_tool(text, text, text, text, text, int, int, int, text) from public, anon;
revoke execute on function public.update_pending_tool(bigint, text, text, text, text, text, int, int, text) from public, anon;
grant  execute on function public.add_tool(text, text, text, text, text, int, int, int, text) to authenticated;
grant  execute on function public.update_pending_tool(bigint, text, text, text, text, text, int, int, text) to authenticated;

notify pgrst, 'reload schema';