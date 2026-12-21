-- ============================================================
-- Migration v6 – Master can delete a tool together with ALL its history
-- Run once in Supabase → SQL Editor (after migration_v5.sql).
-- Safe to run again. It only ADDS a function; no data is changed by running it.
-- ============================================================

-- Deletes the tool and everything recorded for it:
-- stock movements (History), shop-floor issues, token requests and notes.
-- p_confirm must be the tool's code – a second check against accidental clicks.
create or replace function public.delete_tool(p_tool bigint, p_confirm text)
returns void language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  perform public._require('master');
  select code into v_code from public.tools where id = p_tool for update;
  if v_code is null then
    raise exception 'Tool not found';
  end if;
  if coalesce(trim(p_confirm), '') <> v_code then
    raise exception 'Confirmation does not match the tool code (%). Nothing was deleted.', v_code;
  end if;

  delete from public.movements where tool_id = p_tool;
  delete from public.issues    where tool_id = p_tool;
  delete from public.tokens    where tool_id = p_tool;
  delete from public.notes     where tool_id = p_tool;
  delete from public.tools     where id = p_tool;
end $$;

revoke execute on function public.delete_tool(bigint, text) from public, anon;
grant  execute on function public.delete_tool(bigint, text) to authenticated;

notify pgrst, 'reload schema';