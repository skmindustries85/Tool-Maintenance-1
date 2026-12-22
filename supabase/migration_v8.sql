-- ============================================================
-- Migration v8
--   1. Damaged stock: returned / exchanged damaged pcs are kept as
--      "Active store damaged" (not thrown away straight from the shop floor).
--   2. Exchange tokens: Active store sends damaged pcs to Master and gets new
--      pcs back. Damaged pcs then sit in "Master damaged" until Master scraps them.
--   3. Employees and Machines lists, linked to every shop-floor issue.
--   4. Master may issue on behalf of the Active store; the store user accepts it.
--   6. Mistake reports + Undo of any history entry (Undo is logged in History).
--   7. Store users no longer see Master-only history (purchases, master adjustments,
--      scrapping).
-- Run once in Supabase → SQL Editor (after migration_v7.sql). Safe to run again.
-- Existing data is kept: old shop-floor names are copied into the new
-- Employees / Machines lists and linked to their issues.
-- ============================================================

-- ------------------------------------------------------------ 1/2. damaged stock
alter table public.tools add column if not exists active_damaged int not null default 0;
alter table public.tools add column if not exists master_damaged int not null default 0;
alter table public.tools drop constraint if exists tools_damaged_chk;
alter table public.tools add  constraint tools_damaged_chk check (active_damaged >= 0 and master_damaged >= 0
  and active_damaged <= 10000000 and master_damaged <= 10000000);

-- tokens: 'restock' = get stock, 'exchange' = swap damaged pcs for new
alter table public.tokens add column if not exists kind text not null default 'restock';
alter table public.tokens drop constraint if exists tokens_kind_chk;
alter table public.tokens add  constraint tokens_kind_chk check (kind in ('restock','exchange'));

-- movements: new kinds, grouping of one operation, undo bookkeeping, visibility
alter table public.movements drop constraint if exists movements_kind_check;
alter table public.movements add  constraint movements_kind_check check (kind in
  ('purchase','transfer','issue','return','damage','exchange','adjust','damage_return','scrap','revert'));
alter table public.movements add column if not exists op_id       bigint;
alter table public.movements add column if not exists scope       text;
alter table public.movements add column if not exists reverted_at timestamptz;
alter table public.movements add column if not exists reverted_by uuid references public.profiles(id);
alter table public.movements add column if not exists revert_of   bigint references public.movements(id) on delete set null;

-- rows written in one action (same tool, same moment, same reference) form one operation
update public.movements m set op_id = g.op
  from (select id, min(id) over (partition by tool_id, created_at, ref) as op from public.movements) g
 where m.id = g.id and m.op_id is null;
update public.movements set scope =
  case when kind in ('purchase','scrap') or (kind = 'adjust' and from_loc in ('master','master_damaged'))
       then 'master' else 'shared' end
 where scope is null;
alter table public.movements alter column scope set not null;
alter table public.movements drop constraint if exists movements_scope_chk;
alter table public.movements add  constraint movements_scope_chk check (scope in ('shared','master'));
create index if not exists movements_op_idx  on public.movements(op_id);
create index if not exists movements_ref_idx on public.movements(ref);

create or replace function public._movement_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.op_id is null then
    select min(id) into new.op_id from public.movements
     where tool_id is not distinct from new.tool_id and created_at = new.created_at
       and ref is not distinct from new.ref;
    new.op_id := coalesce(new.op_id, new.id);
  end if;
  if new.scope is null then
    new.scope := case when new.kind in ('purchase','scrap')
                        or (new.kind = 'adjust' and new.from_loc in ('master','master_damaged'))
                      then 'master' else 'shared' end;
  end if;
  return new;
end $$;
drop trigger if exists movements_defaults on public.movements;
create trigger movements_defaults before insert on public.movements
for each row execute function public._movement_defaults();

-- ------------------------------------------------------------ 3. employees & machines
create table if not exists public.employees (
  id          bigint generated always as identity primary key,
  name        text not null check (length(name) between 1 and 120),
  emp_no      text check (length(coalesce(emp_no, '')) <= 40),
  department  text check (length(coalesce(department, '')) <= 80),
  active      boolean not null default true,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create table if not exists public.machines (
  id          bigint generated always as identity primary key,
  name        text not null check (length(name) between 1 and 120),
  area        text check (length(coalesce(area, '')) <= 80),
  active      boolean not null default true,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create unique index if not exists machines_name_uq on public.machines (lower(name));

alter table public.issues add column if not exists employee_id bigint references public.employees(id);
alter table public.issues add column if not exists machine_id  bigint references public.machines(id);
create index if not exists issues_employee_idx on public.issues(employee_id);
create index if not exists issues_machine_idx  on public.issues(machine_id);

-- copy names already used on the shop floor into the new lists
insert into public.employees(name, created_by)
select distinct on (lower(trim(i.issued_to))) trim(i.issued_to), null
  from public.issues i
 where trim(i.issued_to) <> ''
   and not exists (select 1 from public.employees e where lower(e.name) = lower(trim(i.issued_to)))
 order by lower(trim(i.issued_to)), i.id;
insert into public.machines(name, created_by)
select distinct on (lower(trim(i.machine))) trim(i.machine), null
  from public.issues i
 where trim(coalesce(i.machine, '')) <> ''
   and not exists (select 1 from public.machines m where lower(m.name) = lower(trim(i.machine)))
 order by lower(trim(i.machine)), i.id;
update public.issues i set employee_id = e.id from public.employees e
 where i.employee_id is null and lower(trim(i.issued_to)) = lower(e.name);
update public.issues i set machine_id = m.id from public.machines m
 where i.machine_id is null and lower(trim(i.machine)) = lower(m.name);

-- ------------------------------------------------------------ 4. acceptance of master-issued tools
alter table public.issues add column if not exists accepted    boolean not null default true;
alter table public.issues add column if not exists accepted_by uuid references public.profiles(id);
alter table public.issues add column if not exists accepted_at timestamptz;
alter table public.issues drop constraint if exists issues_status_check;
alter table public.issues add  constraint issues_status_check check (status in ('open','closed','cancelled'));

-- ------------------------------------------------------------ 6. mistake reports
create table if not exists public.corrections (
  id            bigint generated always as identity primary key,
  movement_id   bigint not null references public.movements(id) on delete cascade,
  reason        text not null check (length(reason) between 1 and 500),
  status        text not null default 'open' check (status in ('open','done','dismissed')),
  requested_by  uuid references public.profiles(id) default auth.uid(),
  requested_at  timestamptz not null default now(),
  resolved_by   uuid references public.profiles(id),
  resolved_at   timestamptz,
  master_note   text check (length(coalesce(master_note, '')) <= 500)
);
create index if not exists corrections_open_idx on public.corrections(status) where status = 'open';

-- ------------------------------------------------------------ helpers
create or replace function public._loc_label(p_loc text) returns text
language sql immutable as $$
  select case p_loc when 'master' then 'Master storage' when 'active' then 'Active store'
                    when 'active_damaged' then 'Active store damaged stock'
                    when 'master_damaged' then 'Master damaged stock' else p_loc end
$$;

-- add (or take, when negative) stock at one of the four stored locations
create or replace function public._bal_add(p_tool bigint, p_loc text, p_delta int) returns void
language plpgsql security definer set search_path = public as $$
declare cur int;
begin
  if coalesce(p_delta, 0) = 0 or p_loc not in ('master','active','active_damaged','master_damaged') then return; end if;
  select case p_loc when 'master' then master_qty when 'active' then secondary_qty
                    when 'active_damaged' then active_damaged else master_damaged end
    into cur from public.tools where id = p_tool for update;
  if cur is null then raise exception 'Tool not found'; end if;
  if cur + p_delta < 0 then
    raise exception '% has only % – cannot take out %', public._loc_label(p_loc), cur, -p_delta;
  end if;
  update public.tools set
    master_qty     = master_qty     + case when p_loc = 'master'         then p_delta else 0 end,
    secondary_qty  = secondary_qty  + case when p_loc = 'active'         then p_delta else 0 end,
    active_damaged = active_damaged + case when p_loc = 'active_damaged' then p_delta else 0 end,
    master_damaged = master_damaged + case when p_loc = 'master_damaged' then p_delta else 0 end
   where id = p_tool;
end $$;

-- ------------------------------------------------------------ shop floor: damaged pcs kept
create or replace function public.return_issue(p_issue bigint, p_ok int, p_damaged int, p_remark text default null)
returns void language plpgsql security definer set search_path = public as $$
declare i public.issues%rowtype;
begin
  perform public._require('storekeeper','master');
  select * into i from public.issues where id = p_issue for update;
  if not found then raise exception 'Issue not found'; end if;
  if i.status <> 'open' then raise exception 'This issue is already closed'; end if;
  p_ok := coalesce(p_ok, 0); p_damaged := coalesce(p_damaged, 0);
  if p_ok < 0 or p_damaged < 0 or p_ok + p_damaged <> i.qty then
    raise exception 'Good + damaged must equal the % pcs on the shop floor', i.qty;
  end if;
  if p_ok > 0 then
    perform public._bal_add(i.tool_id, 'active', p_ok);
    insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark)
    values (i.tool_id, 'return', p_ok, 'shop', 'active', 'Issue #' || i.id, p_remark);
  end if;
  if p_damaged > 0 then
    perform public._bal_add(i.tool_id, 'active_damaged', p_damaged);
    insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark)
    values (i.tool_id, 'damage', p_damaged, 'shop', 'active_damaged', 'Issue #' || i.id, p_remark);
  end if;
  update public.issues
     set status = 'closed', returned_ok_qty = returned_ok_qty + p_ok, damaged_qty = damaged_qty + p_damaged,
         remark = coalesce(nullif(p_remark, ''), remark), closed_by = auth.uid(), closed_at = now()
   where id = p_issue;
  perform public._check_low(i.tool_id,
    case when p_damaged > 0 then format('%s pcs returned damaged', p_damaged) else 'return' end);
end $$;

create or replace function public.exchange_issue(p_issue bigint, p_damaged int, p_remark text default null)
returns void language plpgsql security definer set search_path = public as $$
declare i public.issues%rowtype; v int;
begin
  perform public._require('storekeeper','master');
  select * into i from public.issues where id = p_issue for update;
  if not found then raise exception 'Issue not found'; end if;
  if i.status <> 'open' then raise exception 'This issue is already closed'; end if;
  if p_damaged is null or p_damaged < 1 or p_damaged > i.qty then
    raise exception 'Damaged quantity must be between 1 and %', i.qty;
  end if;
  select secondary_qty into v from public.tools where id = i.tool_id for update;
  if v < p_damaged then
    raise exception 'Active store has only % – cannot exchange %. Raise a token first.', v, p_damaged;
  end if;
  perform public._bal_add(i.tool_id, 'active', -p_damaged);
  perform public._bal_add(i.tool_id, 'active_damaged', p_damaged);
  insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark) values
    (i.tool_id, 'damage',   p_damaged, 'shop',   'active_damaged', 'Issue #' || i.id, p_remark),
    (i.tool_id, 'exchange', p_damaged, 'active', 'shop',           'Issue #' || i.id, 'Replacement for damaged');
  update public.issues
     set exchanged_qty = exchanged_qty + p_damaged, damaged_qty = damaged_qty + p_damaged,
         remark = coalesce(nullif(p_remark, ''), remark)
   where id = p_issue;
  perform public._check_low(i.tool_id, format('exchange of %s damaged pcs', p_damaged));
end $$;

-- issue now uses the Employees / Machines lists; master-issued tools wait for store acceptance
drop function if exists public.issue_tool(bigint, int, text, text, text);
create or replace function public.issue_tool(p_tool bigint, p_qty int, p_employee bigint,
                                             p_machine bigint default null, p_job text default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare t public.tools%rowtype; e public.employees%rowtype; mc public.machines%rowtype;
        new_id bigint; is_store boolean := public.my_role() = 'storekeeper';
begin
  perform public._require('storekeeper','master');
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  select * into e from public.employees where id = p_employee and active;
  if not found then raise exception 'Choose an employee from the list'; end if;
  if p_machine is not null then
    select * into mc from public.machines where id = p_machine and active;
    if not found then raise exception 'Choose a machine from the list'; end if;
  end if;
  select * into t from public.tools where id = p_tool for update;
  if not found or not t.active then raise exception 'Tool not found or inactive'; end if;
  if t.secondary_qty < p_qty then
    raise exception 'Active store has only % % of % – raise a token to get more from Master', t.secondary_qty, t.unit, t.name;
  end if;
  perform public._bal_add(p_tool, 'active', -p_qty);
  insert into public.issues(tool_id, qty, issued_to, employee_id, machine, machine_id, job, issued_by,
                            accepted, accepted_by, accepted_at)
  values (p_tool, p_qty, e.name, e.id, mc.name, mc.id, nullif(trim(p_job), ''), auth.uid(),
          is_store, case when is_store then auth.uid() end, case when is_store then now() end)
  returning id into new_id;
  insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark)
  values (p_tool, 'issue', p_qty, 'active', 'shop', 'Issue #' || new_id,
          concat_ws(' / ', e.name, mc.name, nullif(trim(p_job), ''))
          || case when is_store then '' else ' (issued by master for Active store)' end);
  perform public._check_low(p_tool, 'issue to shop floor');
  return new_id;
end $$;

create or replace function public.accept_issue(p_issue bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require('storekeeper');
  update public.issues set accepted = true, accepted_by = auth.uid(), accepted_at = now()
   where id = p_issue and not accepted;
  if not found then raise exception 'Issue not found or already accepted'; end if;
end $$;

-- ------------------------------------------------------------ employees / machines (store users + master)
create or replace function public.save_employee(p_id bigint, p_name text, p_emp_no text default null,
                                                p_department text default null, p_active boolean default true)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  perform public._require('storekeeper','master');
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the employee name'; end if;
  if exists (select 1 from public.employees
              where lower(name) = lower(trim(p_name))
                and lower(coalesce(emp_no, '')) = lower(coalesce(nullif(trim(p_emp_no), ''), ''))
                and id is distinct from p_id) then
    raise exception 'Employee % is already in the list', trim(p_name);
  end if;
  if p_id is null then
    insert into public.employees(name, emp_no, department, active)
    values (trim(p_name), nullif(trim(p_emp_no), ''), nullif(trim(p_department), ''), coalesce(p_active, true))
    returning id into v_id;
  else
    update public.employees set name = trim(p_name), emp_no = nullif(trim(p_emp_no), ''),
           department = nullif(trim(p_department), ''), active = coalesce(p_active, true)
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Employee not found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.save_machine(p_id bigint, p_name text, p_area text default null,
                                               p_active boolean default true)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  perform public._require('storekeeper','master');
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the machine name'; end if;
  if exists (select 1 from public.machines where lower(name) = lower(trim(p_name)) and id is distinct from p_id) then
    raise exception 'Machine % is already in the list', trim(p_name);
  end if;
  if p_id is null then
    insert into public.machines(name, area, active)
    values (trim(p_name), nullif(trim(p_area), ''), coalesce(p_active, true)) returning id into v_id;
  else
    update public.machines set name = trim(p_name), area = nullif(trim(p_area), ''), active = coalesce(p_active, true)
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Machine not found'; end if;
  end if;
  return v_id;
end $$;

-- ------------------------------------------------------------ 2. exchange tokens + master damaged stock
drop function if exists public.raise_token(bigint, int, text);
create or replace function public.raise_token(p_tool bigint, p_qty int, p_note text default null,
                                              p_kind text default 'restock')
returns bigint language plpgsql security definer set search_path = public as $$
declare new_id bigint; t public.tools%rowtype; waiting int;
begin
  perform public._require('storekeeper','master');
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  if coalesce(p_kind, 'restock') not in ('restock','exchange') then raise exception 'Unknown token type'; end if;
  select * into t from public.tools where id = p_tool;
  if not found then raise exception 'Tool not found'; end if;
  if p_kind = 'exchange' then
    select coalesce(sum(qty_requested), 0) into waiting from public.tokens
     where tool_id = p_tool and kind = 'exchange' and status = 'open';
    if p_qty > t.active_damaged - waiting then
      raise exception 'Active store has % damaged pcs not yet sent for exchange – cannot send %',
        greatest(t.active_damaged - waiting, 0), p_qty;
    end if;
  end if;
  insert into public.tokens(tool_id, qty_requested, note, requested_by, kind)
  values (p_tool, p_qty, p_note, auth.uid(), coalesce(p_kind, 'restock')) returning id into new_id;
  return new_id;
end $$;

create or replace function public.dispatch_token(p_token bigint, p_qty int, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare tk public.tokens%rowtype;
begin
  perform public._require('master');
  select * into tk from public.tokens where id = p_token for update;
  if not found then raise exception 'Token not found'; end if;
  if tk.status <> 'open' then raise exception 'Token % is already %', public._token_no(tk.id), tk.status; end if;
  if tk.kind = 'exchange' and p_qty > tk.qty_requested then
    raise exception 'Only % damaged pcs were sent for exchange', tk.qty_requested;
  end if;
  perform public._move_master_to_active(tk.tool_id, p_qty, public._token_no(tk.id), p_note);
  if tk.kind = 'exchange' then
    perform public._bal_add(tk.tool_id, 'active_damaged', -p_qty);
    perform public._bal_add(tk.tool_id, 'master_damaged', p_qty);
    insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark)
    values (tk.tool_id, 'damage_return', p_qty, 'active_damaged', 'master_damaged', public._token_no(tk.id),
            'Damaged pcs exchanged for new');
  end if;
  update public.tokens set status = 'dispatched', qty_dispatched = p_qty, master_note = p_note,
         dispatched_by = auth.uid(), dispatched_at = now()
   where id = p_token;
end $$;

create or replace function public.scrap_damaged(p_tool bigint, p_qty int, p_remark text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require('master');
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  perform public._bal_add(p_tool, 'master_damaged', -p_qty);
  insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark)
  values (p_tool, 'scrap', p_qty, 'master_damaged', 'scrap', 'Scrapped', p_remark);
end $$;

-- adjust can now also correct the two damaged counts
create or replace function public.adjust_stock(p_tool bigint, p_location text, p_new_qty int, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare old int;
begin
  perform public._require('master');
  if p_location not in ('master','active','active_damaged','master_damaged') then raise exception 'Unknown location'; end if;
  if p_new_qty is null or p_new_qty < 0 then raise exception 'Quantity cannot be negative'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the adjustment'; end if;
  select case p_location when 'master' then master_qty when 'active' then secondary_qty
                         when 'active_damaged' then active_damaged else master_damaged end
    into old from public.tools where id = p_tool for update;
  if old is null then raise exception 'Tool not found'; end if;
  perform public._bal_add(p_tool, p_location, p_new_qty - old);
  insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark)
  values (p_tool, 'adjust', p_new_qty - old, p_location, p_location, format('%s → %s', old, p_new_qty), p_reason);
  perform public._check_low(p_tool, 'stock adjustment');
end $$;

-- ------------------------------------------------------------ 6. mistake reports & undo
create or replace function public.report_mistake(p_movement bigint, p_reason text)
returns bigint language plpgsql security definer set search_path = public as $$
declare m public.movements%rowtype; new_id bigint;
begin
  perform public._require('storekeeper','master');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Describe the mistake'; end if;
  select * into m from public.movements where id = p_movement;
  if not found or (m.scope = 'master' and public.my_role() <> 'master') then raise exception 'History entry not found'; end if;
  if m.kind = 'revert' then raise exception 'An undo entry cannot be reported'; end if;
  if m.reverted_at is not null then raise exception 'This entry has already been undone'; end if;
  if exists (select 1 from public.corrections c join public.movements x on x.id = c.movement_id
              where x.op_id = m.op_id and c.status = 'open') then
    raise exception 'This mistake is already reported and waiting for the master';
  end if;
  insert into public.corrections(movement_id, reason) values (p_movement, left(trim(p_reason), 500))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.dismiss_correction(p_id bigint, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require('master');
  update public.corrections set status = 'dismissed', resolved_by = auth.uid(), resolved_at = now(),
         master_note = left(nullif(trim(p_note), ''), 500)
   where id = p_id and status = 'open';
  if not found then raise exception 'Report not found or already handled'; end if;
end $$;

-- Undo one history entry (with the rows written together with it). The undo is logged.
create or replace function public.undo_movement(p_movement bigint, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare g bigint; v_tool bigint; v_ref text; kinds text[]; m public.movements%rowtype;
        v_issue bigint; v_token bigint; r_ok int; r_dmg int; r_exc int;
begin
  perform public._require('master');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the undo'; end if;
  select op_id, tool_id into g, v_tool from public.movements where id = p_movement;
  if g is null then raise exception 'History entry not found'; end if;
  perform 1 from public.tools where id = v_tool for update;
  select array_agg(kind order by id), min(ref) into kinds, v_ref from public.movements where op_id = g;
  if 'revert' = any(kinds) then raise exception 'An undo entry cannot be undone'; end if;
  if exists (select 1 from public.movements where op_id = g and reverted_at is not null) then
    raise exception 'This entry has already been undone';
  end if;

  if v_ref like 'Issue #%' then
    v_issue := nullif(regexp_replace(v_ref, '\D', '', 'g'), '')::bigint;
    perform 1 from public.issues where id = v_issue for update;
    if exists (select 1 from public.movements
                where ref = v_ref and op_id > g and reverted_at is null and kind <> 'revert') then
      raise exception 'Newer entries for % exist – undo those first (newest first)', v_ref;
    end if;
  elsif v_ref like 'TK-%' then
    v_token := nullif(regexp_replace(v_ref, '\D', '', 'g'), '')::bigint;
  end if;

  for m in select * from public.movements where op_id = g order by id desc loop
   begin
    if m.kind = 'adjust' then
      perform public._bal_add(m.tool_id, m.from_loc, -m.qty);
      insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark, revert_of, scope)
      values (m.tool_id, 'revert', -m.qty, m.from_loc, m.to_loc, 'Undo #' || g, trim(p_reason), m.id, m.scope);
    else
      perform public._bal_add(m.tool_id, m.to_loc, -m.qty);
      perform public._bal_add(m.tool_id, m.from_loc, m.qty);
      insert into public.movements(tool_id, kind, qty, from_loc, to_loc, ref, remark, revert_of, scope)
      values (m.tool_id, 'revert', m.qty, m.to_loc, m.from_loc, 'Undo #' || g, trim(p_reason), m.id, m.scope);
    end if;
    update public.movements set reverted_at = now(), reverted_by = auth.uid() where id = m.id;
   exception when raise_exception then
    raise exception '% – a newer entry has already moved this stock. Undo the newer entry first (newest first).', sqlerrm;
   end;
  end loop;

  if v_issue is not null then
    if 'issue' = any(kinds) then
      update public.issues set status = 'cancelled', closed_by = auth.uid(), closed_at = now(),
             remark = left(concat_ws(' · ', remark, 'Issue undone: ' || trim(p_reason)), 500)
       where id = v_issue;
    else
      select coalesce(sum(qty) filter (where kind = 'return'), 0),
             coalesce(sum(qty) filter (where kind = 'damage'), 0),
             coalesce(sum(qty) filter (where kind = 'exchange'), 0)
        into r_ok, r_dmg, r_exc from public.movements where op_id = g;
      update public.issues set
             returned_ok_qty = greatest(returned_ok_qty - r_ok, 0),
             damaged_qty     = greatest(damaged_qty - r_dmg, 0),
             exchanged_qty   = greatest(exchanged_qty - r_exc, 0),
             status    = case when 'exchange' = any(kinds) then status else 'open' end,
             closed_by = case when 'exchange' = any(kinds) then closed_by end,
             closed_at = case when 'exchange' = any(kinds) then closed_at end
       where id = v_issue;
    end if;
  end if;

  if v_token is not null and 'transfer' = any(kinds) then
    update public.tokens set status = 'open', qty_dispatched = 0,
           dispatched_by = null, dispatched_at = null, received_by = null, received_at = null,
           closed_by = null, closed_at = null,
           master_note = left(concat_ws(' · ', master_note, 'Sending undone: ' || trim(p_reason)), 500)
     where id = v_token and status in ('dispatched','received','closed');
  end if;

  update public.corrections set status = 'done', resolved_by = auth.uid(), resolved_at = now(),
         master_note = left(trim(p_reason), 500)
   where status = 'open' and movement_id in (select id from public.movements where op_id = g);

  perform public._check_low(v_tool, 'undo of a history entry');
end $$;

-- ------------------------------------------------------------ security
alter table public.employees   enable row level security;
alter table public.machines    enable row level security;
alter table public.corrections enable row level security;

drop policy if exists employees_read   on public.employees;
drop policy if exists machines_read    on public.machines;
drop policy if exists corrections_read on public.corrections;
drop policy if exists movements_read   on public.movements;
create policy employees_read   on public.employees   for select to authenticated
  using (public.my_role() in ('storekeeper','master'));
create policy machines_read    on public.machines    for select to authenticated
  using (public.my_role() in ('storekeeper','master'));
create policy corrections_read on public.corrections for select to authenticated
  using (public.my_role() in ('storekeeper','master'));
-- store users see shared history only; master sees everything
create policy movements_read   on public.movements   for select to authenticated
  using (public.my_role() = 'master' or (public.my_role() = 'storekeeper' and scope = 'shared'));

revoke all on public.employees, public.machines, public.corrections from anon;
revoke insert, update, delete, truncate on public.employees, public.machines, public.corrections from authenticated;
grant select on public.employees, public.machines, public.corrections to authenticated;

revoke execute on function public._movement_defaults()             from public, anon, authenticated;
revoke execute on function public._bal_add(bigint, text, int)      from public, anon, authenticated;
revoke execute on function public._loc_label(text)                 from public, anon, authenticated;
revoke execute on function public.issue_tool(bigint, int, bigint, bigint, text)      from public, anon;
revoke execute on function public.accept_issue(bigint)                               from public, anon;
revoke execute on function public.save_employee(bigint, text, text, text, boolean)  from public, anon;
revoke execute on function public.save_machine(bigint, text, text, boolean)         from public, anon;
revoke execute on function public.raise_token(bigint, int, text, text)              from public, anon;
revoke execute on function public.dispatch_token(bigint, int, text)                 from public, anon;
revoke execute on function public.scrap_damaged(bigint, int, text)                  from public, anon;
revoke execute on function public.adjust_stock(bigint, text, int, text)             from public, anon;
revoke execute on function public.return_issue(bigint, int, int, text)              from public, anon;
revoke execute on function public.exchange_issue(bigint, int, text)                 from public, anon;
revoke execute on function public.report_mistake(bigint, text)                      from public, anon;
revoke execute on function public.dismiss_correction(bigint, text)                  from public, anon;
revoke execute on function public.undo_movement(bigint, text)                       from public, anon;
grant execute on function public.issue_tool(bigint, int, bigint, bigint, text)      to authenticated;
grant execute on function public.accept_issue(bigint)                               to authenticated;
grant execute on function public.save_employee(bigint, text, text, text, boolean)  to authenticated;
grant execute on function public.save_machine(bigint, text, text, boolean)         to authenticated;
grant execute on function public.raise_token(bigint, int, text, text)              to authenticated;
grant execute on function public.dispatch_token(bigint, int, text)                 to authenticated;
grant execute on function public.scrap_damaged(bigint, int, text)                  to authenticated;
grant execute on function public.adjust_stock(bigint, text, int, text)             to authenticated;
grant execute on function public.return_issue(bigint, int, int, text)              to authenticated;
grant execute on function public.exchange_issue(bigint, int, text)                 to authenticated;
grant execute on function public.report_mistake(bigint, text)                      to authenticated;
grant execute on function public.dismiss_correction(bigint, text)                  to authenticated;
grant execute on function public.undo_movement(bigint, text)                       to authenticated;

notify pgrst, 'reload schema';
