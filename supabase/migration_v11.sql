-- ============================================================
-- Migration v11 – act on tokens straight from Telegram
--   Token alerts get buttons: "✅ Send N pcs" and "❌ Reject".
--   Pressing a button runs the same action as Tokens → Send tool / Reject,
--   as the master that Telegram account is linked to.
--   Telegram calls the website (/api/telegram) with a secret code; the website
--   passes the press to telegram_webhook() below, which checks everything.
-- Run once in Supabase → SQL Editor (after migration_v10.sql). Safe to run again.
-- ============================================================

alter table public.notify_settings add column if not exists webhook_secret text;
alter table public.notify_settings add column if not exists site_url       text;

-- chats that have messaged the bot (Telegram stops offering getUpdates once buttons are on)
create table if not exists public.telegram_seen (
  chat_id    bigint primary key,
  name       text,
  type       text,
  last_seen  timestamptz not null default now()
);
alter table public.telegram_seen enable row level security;
revoke all on public.telegram_seen from public, anon, authenticated;

-- ------------------------------------------------------------ Telegram API helper
create or replace function public._tg_call(p_method text, p_body jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare tok text;
begin
  select bot_token into tok from public.notify_settings where id = 1;
  if tok is null then return; end if;
  perform net.http_post(url := 'https://api.telegram.org/bot' || tok || '/' || p_method,
                        body := p_body, headers := '{"Content-Type": "application/json"}'::jsonb);
exception when others then
  raise warning 'Telegram call % failed: %', p_method, sqlerrm;
end $$;

-- send to every chat, optionally with buttons (never raises)
create or replace function public._tg_send(p_text text, p_flag text default null, p_buttons jsonb default null)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare s public.notify_settings; c jsonb; enabled boolean := true; body jsonb;
begin
  select * into s from public.notify_settings where id = 1;
  if s.bot_token is null or jsonb_array_length(s.chats) = 0 then return; end if;
  if p_flag is not null then
    execute format('select ($1).%I', p_flag) into enabled using s;
    if not coalesce(enabled, false) then return; end if;
  end if;
  for c in select * from jsonb_array_elements(s.chats) loop
    body := jsonb_build_object('chat_id', c->'id', 'text', left(p_text, 4000), 'disable_web_page_preview', true);
    if p_buttons is not null and s.webhook_secret is not null then
      body := body || jsonb_build_object('reply_markup', jsonb_build_object('inline_keyboard', p_buttons));
    end if;
    perform net.http_post(
      url     := 'https://api.telegram.org/bot' || s.bot_token || '/sendMessage',
      body    := body,
      headers := '{"Content-Type": "application/json"}'::jsonb);
  end loop;
exception when others then
  raise warning 'Telegram alert not sent: %', sqlerrm;
end $$;
drop function if exists public._tg_send(text, text);

-- token alerts now carry buttons
create or replace function public._tg_on_token() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.tools; who text; n int;
begin
  select * into t from public.tools where id = new.tool_id;
  select coalesce(full_name, email) into who from public.profiles where id = new.requested_by;
  n := least(new.qty_requested, t.master_qty);
  perform public._tg_send(
    case when new.kind = 'exchange'
      then format(E'♻️ Damaged exchange %s\n%s %s\n%s damaged %s sent to Master – please send new ones.\nMaster has %s.\nBy %s%s',
                  public._token_no(new.id), t.code, t.name, new.qty_requested, t.unit, t.master_qty, coalesce(who, '—'),
                  coalesce(E'\nNote: ' || nullif(new.note, ''), ''))
      else format(E'🎫 Token %s raised\n%s %s – %s %s needed\nActive store has %s, Master has %s.\nBy %s%s',
                  public._token_no(new.id), t.code, t.name, new.qty_requested, t.unit,
                  t.secondary_qty, t.master_qty, coalesce(who, '—'),
                  coalesce(E'\nNote: ' || nullif(new.note, ''), ''))
    end,
    'on_tokens',
    case when n > 0 then jsonb_build_array(jsonb_build_array(
        jsonb_build_object('text', format('✅ Send %s %s%s', n, case when new.kind = 'exchange' then 'new ' else '' end, t.unit),
                           'callback_data', 'send:' || new.id),
        jsonb_build_object('text', '❌ Reject', 'callback_data', 'reject:' || new.id)))
      else jsonb_build_array(jsonb_build_array(
        jsonb_build_object('text', '❌ Reject (Master has none)', 'callback_data', 'reject:' || new.id)))
    end);
  return null;
end $$;

-- ------------------------------------------------------------ the button press
-- Called by the website's /api/telegram route (anon key). The secret proves it came from Telegram.
create or replace function public.telegram_webhook(p_secret text, p_update jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.notify_settings; cq jsonb; msg jsonb; ch jsonb; data text; act text; tok_id bigint;
        actor jsonb; tk public.tokens; t public.tools; n int; who text; reply text; done_line text;
begin
  select * into s from public.notify_settings where id = 1;
  if s.webhook_secret is null or p_secret is distinct from s.webhook_secret then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- remember chats that talk to the bot (used by "Find chats")
  ch := coalesce(p_update->'message'->'chat', p_update->'my_chat_member'->'chat', p_update->'callback_query'->'message'->'chat');
  if ch ? 'id' then
    insert into public.telegram_seen(chat_id, name, type)
    values ((ch->>'id')::bigint,
            left(coalesce(ch->>'title', trim(coalesce(ch->>'first_name', '') || ' ' || coalesce(ch->>'last_name', ''))), 120),
            ch->>'type')
    on conflict (chat_id) do update set name = coalesce(nullif(excluded.name, ''), telegram_seen.name),
                                        type = coalesce(excluded.type, telegram_seen.type), last_seen = now();
  end if;

  -- a plain message: answer /start in private chats
  msg := p_update->'message';
  if msg is not null and msg->>'text' like '/start%' then
    perform public._tg_call('sendMessage', jsonb_build_object('chat_id', msg->'chat'->'id',
      'text', E'Hi! This is the Tool Store alert bot.\nAsk the master to add this chat in Tool Store → Users → Telegram alerts → Find chats.'));
    return jsonb_build_object('ok', true);
  end if;

  cq := p_update->'callback_query';
  if cq is null then return jsonb_build_object('ok', true); end if;
  data := cq->>'data';
  act := split_part(data, ':', 1);
  tok_id := nullif(regexp_replace(split_part(data, ':', 2), '\D', '', 'g'), '')::bigint;

  -- who pressed? must be a chat marked "can send tools" and linked to a current master
  select c into actor from jsonb_array_elements(s.chats) c
   where (c->>'id') = (cq->'from'->>'id') and c->>'act_as' is not null;
  if actor is null or not exists (select 1 from public.profiles where id = (actor->>'act_as')::uuid and role = 'master') then
    reply := '⛔ Not allowed – only a master can do this.';
  elsif act not in ('send', 'reject') or tok_id is null then
    reply := 'Unknown button.';
  else
    select coalesce(full_name, email) into who from public.profiles where id = (actor->>'act_as')::uuid;
    perform set_config('request.jwt.claim.sub', actor->>'act_as', true);   -- act as that master
    select * into tk from public.tokens where id = tok_id;
    if tk.id is null then
      reply := 'Token not found (maybe deleted).';
    elsif tk.status <> 'open' then
      reply := format('%s is already %s.', public._token_no(tk.id), tk.status);
    else
      select * into t from public.tools where id = tk.tool_id;
      begin
        if act = 'send' then
          n := least(tk.qty_requested, t.master_qty);
          if n <= 0 then raise exception 'Master has no % – receive a purchase first', t.name; end if;
          perform public.dispatch_token(tk.id, n, 'Sent from Telegram');
          reply := format('✅ Sent %s %s', n, t.unit);
          done_line := format(E'\n\n✅ Sent %s %s by %s · %s', n, t.unit, who, to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'));
        else
          perform public.reject_token(tk.id, 'Rejected from Telegram');
          reply := '❌ Rejected';
          done_line := format(E'\n\n❌ Rejected by %s · %s', who, to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'));
        end if;
      exception when others then
        reply := '⚠️ ' || left(sqlerrm, 180);
        done_line := null;
      end;
    end if;
  end if;

  perform public._tg_call('answerCallbackQuery', jsonb_build_object(
    'callback_query_id', cq->>'id', 'text', left(reply, 190), 'show_alert', reply not like '✅%' and reply not like '❌%'));
  if done_line is not null and cq->'message' is not null then
    perform public._tg_call('editMessageText', jsonb_build_object(
      'chat_id', cq->'message'->'chat'->'id', 'message_id', cq->'message'->'message_id',
      'text', left(coalesce(cq->'message'->>'text', '') || done_line, 4000)));
  end if;
  return jsonb_build_object('ok', true, 'result', reply);
end $$;

-- ------------------------------------------------------------ settings
create or replace function public.get_notify_settings()
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.notify_settings;
begin
  perform public._require('master');
  select * into s from public.notify_settings where id = 1;
  return jsonb_build_object(
    'token_set', s.bot_token is not null,
    'token_hint', case when s.bot_token is not null then '…' || right(s.bot_token, 4) end,
    'chats', s.chats, 'on_tokens', s.on_tokens, 'on_purchase', s.on_purchase,
    'on_active_low', s.on_active_low, 'on_mistakes', s.on_mistakes, 'on_approvals', s.on_approvals,
    'buttons_on', s.webhook_secret is not null, 'site_url', s.site_url,
    'masters', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', coalesce(full_name, email)) order by full_name), '[]'::jsonb)
                  from public.profiles where role = 'master'));
end $$;

-- switch buttons on: store the site address, make a secret, tell Telegram where to send presses
create or replace function public.telegram_enable_buttons(p_site_url text)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare tok text; secret text; url text;
begin
  perform public._require('master');
  select bot_token into tok from public.notify_settings where id = 1;
  if tok is null then raise exception 'Save the bot token first'; end if;
  url := regexp_replace(trim(coalesce(p_site_url, '')), '/+$', '');
  if url !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' then
    raise exception 'Enter the website address starting with https:// (e.g. https://tool-maintenance.vercel.app)';
  end if;
  secret := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update public.notify_settings set webhook_secret = secret, site_url = url, updated_at = now() where id = 1;
  return net.http_post(url := 'https://api.telegram.org/bot' || tok || '/setWebhook',
    body := jsonb_build_object('url', url || '/api/telegram', 'secret_token', secret,
                               'allowed_updates', jsonb_build_array('message', 'callback_query', 'my_chat_member'),
                               'drop_pending_updates', true),
    headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;

create or replace function public.telegram_disable_buttons()
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare tok text;
begin
  perform public._require('master');
  select bot_token into tok from public.notify_settings where id = 1;
  update public.notify_settings set webhook_secret = null, updated_at = now() where id = 1;
  if tok is null then return null; end if;
  return net.http_post(url := 'https://api.telegram.org/bot' || tok || '/deleteWebhook',
                       body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;

-- read any Telegram answer (null = not arrived yet)
create or replace function public.telegram_read_response(p_request bigint)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare r record;
begin
  perform public._require('master');
  select status_code, content, error_msg into r from net._http_response where id = p_request;
  if not found then return null; end if;
  if r.status_code is distinct from 200 then
    return jsonb_build_object('ok', false, 'error',
      coalesce((r.content::jsonb)->>'description', r.error_msg, 'HTTP ' || r.status_code));
  end if;
  return r.content::jsonb;
exception when invalid_text_representation then
  return jsonb_build_object('ok', false, 'error', left(coalesce(r.content, r.error_msg, ''), 200));
end $$;

-- chats seen by the website (used by "Find chats" while buttons are on)
create or replace function public.telegram_seen_chats()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public._require('master');
  return coalesce((select jsonb_agg(jsonb_build_object('id', chat_id, 'name', name, 'type', type) order by last_seen desc)
                     from public.telegram_seen), '[]'::jsonb);
end $$;

revoke execute on function public._tg_call(text, jsonb)               from public, anon, authenticated;
revoke execute on function public._tg_send(text, text, jsonb)         from public, anon, authenticated;
revoke execute on function public._tg_on_token()                      from public, anon, authenticated;
revoke execute on function public.telegram_webhook(text, jsonb)       from public;
revoke execute on function public.get_notify_settings()               from public, anon;
revoke execute on function public.telegram_enable_buttons(text)       from public, anon;
revoke execute on function public.telegram_disable_buttons()          from public, anon;
revoke execute on function public.telegram_read_response(bigint)      from public, anon;
revoke execute on function public.telegram_seen_chats()               from public, anon;
grant execute on function public.telegram_webhook(text, jsonb)        to anon, authenticated;
grant execute on function public.get_notify_settings()                to authenticated;
grant execute on function public.telegram_enable_buttons(text)        to authenticated;
grant execute on function public.telegram_disable_buttons()           to authenticated;
grant execute on function public.telegram_read_response(bigint)       to authenticated;
grant execute on function public.telegram_seen_chats()                to authenticated;

notify pgrst, 'reload schema';