'use client';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/AppShell';
import { rpc } from '@/lib/supabase';
import { Btn, Card, Pill } from '@/components/ui';

const ALERTS = [
  ['on_tokens', 'Token raised by the Active store (stock or damaged exchange)'],
  ['on_purchase', 'Master stock at or below minimum – purchase needed'],
  ['on_mistakes', 'Mistake reported from the Active store'],
  ['on_approvals', 'New tool sent for approval'],
  ['on_active_low', 'Active store stock at or below minimum'],
];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Master-only card on the Users page: Telegram alerts set-up.
export default function TelegramSettings() {
  const { notify } = useApp();
  const [s, setS] = useState(null);
  const [token, setToken] = useState('');
  const [editToken, setEditToken] = useState(false);
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState('');
  const [site, setSite] = useState('');
  useEffect(() => { setSite(window.location.origin.startsWith('https://') ? window.location.origin : ''); }, []);

  const load = useCallback(async () => {
    try { setS(await rpc('get_notify_settings')); }
    catch (e) { setS({ error: e.message }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (label, fn) => {
    setBusy(label);
    try { await fn(); } catch (e) { notify(e.message, 'error'); } finally { setBusy(''); }
  };
  const save = (args, msg) => run('save', async () => { await rpc('save_notify_settings', args); await load(); if (msg) notify(msg); });

  // wait for Telegram's answer to a request the database made
  async function answer(id) {
    for (let i = 0; i < 10; i++) {
      await wait(1000);
      const r = await rpc('telegram_read_response', { p_request: id });
      if (r) return r;
    }
    throw new Error('Telegram did not answer – try again in a moment.');
  }

  async function buttons(on) {
    await run('buttons', async () => {
      if (on) {
        const id = await rpc('telegram_enable_buttons', { p_site_url: site });
        const r = await answer(id);
        if (!r.ok) { await rpc('telegram_disable_buttons'); throw new Error('Telegram refused: ' + (r.error || r.description)); }
        notify('Buttons switched on – token alerts now have Send / Reject');
      } else {
        await rpc('telegram_disable_buttons');
        notify('Buttons switched off');
      }
      await load();
    });
  }

  async function findChats() {
    if (s.buttons_on) {
      return run('find', async () => {
        const list = await rpc('telegram_seen_chats');
        setFound(list);
        if (!list.length) notify('No chats yet – open the bot in Telegram and tap Start, then try again.', 'error');
      });
    }
    await run('find', async () => {
      const id = await rpc('telegram_fetch_chats');
      for (let i = 0; i < 10; i++) {
        await wait(1000);
        const list = await rpc('telegram_read_chats', { p_request: id });
        if (list) { setFound(list); if (!list.length) notify('No messages found – open the bot in Telegram, tap Start, then try again.', 'error'); return; }
      }
      throw new Error('Telegram did not answer – try again in a moment.');
    });
  }

  if (!s) return null;
  if (s.error) {
    return (
      <Card className="mt-6 p-4 text-sm">
        <h2 className="font-semibold">Telegram alerts</h2>
        <p className="mt-1 text-red-700">Not available yet – run <b>migration_v10.sql</b> in Supabase first. ({s.error})</p>
      </Card>
    );
  }
  const chats = s.chats || [];
  const newChats = (found || []).filter((f) => !chats.some((c) => String(c.id) === String(f.id)));

  return (
    <Card className="mt-6 p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Telegram alerts</h2>
        {s.token_set && chats.length > 0
          ? <Pill tone="green">On – {chats.length} chat{chats.length > 1 ? 's' : ''}</Pill>
          : <Pill>Not set up</Pill>}
      </div>
      <p className="mt-1 text-slate-600">Get a Telegram message when tokens are raised or stock needs buying. Free – messages are sent by your own Telegram bot.</p>

      <ol className="mt-4 space-y-5">
        <li>
          <p className="font-medium">1. Bot token</p>
          {s.token_set && !editToken ? (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-slate-600">Saved <span className="font-mono">{s.token_hint}</span></span>
              <Btn variant="ghost" onClick={() => setEditToken(true)}>Change</Btn>
              <Btn variant="ghost" className="!text-red-600" disabled={!!busy} onClick={() => { if (confirm('Remove the bot token? Alerts will stop.')) save({ p_token: '' }, 'Bot token removed'); }}>Remove</Btn>
            </div>
          ) : (
            <>
              <p className="mt-1 text-xs text-slate-500">
                In Telegram, open <b>@BotFather</b> → send <b>/newbot</b> → choose a name (e.g. “Tool Store Alerts”) and a username ending in “bot” → copy the token it gives you (looks like 123456789:AAH…).
              </p>
              <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); save({ p_token: token }, 'Bot token saved').then(() => { setToken(''); setEditToken(false); }); }}>
                <input aria-label="Bot token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste bot token"
                  className="min-w-0 flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 font-mono text-sm outline-none focus:border-blue-400 focus:bg-white" />
                <Btn type="submit" variant="blue" disabled={!token.trim() || !!busy}>Save token</Btn>
                {editToken && <Btn type="button" variant="ghost" onClick={() => { setEditToken(false); setToken(''); }}>Cancel</Btn>}
              </form>
            </>
          )}
        </li>

        <li className={s.token_set ? '' : 'opacity-50'}>
          <p className="font-medium">2. Who gets the alerts</p>
          <p className="mt-1 text-xs text-slate-500">
            Each person opens your bot in Telegram (search its username) and taps <b>Start</b>. For a group: add the bot to the group and send <b>/start</b> there. Then click “Find chats”.
          </p>
          {chats.length > 0 && (
            <ul className="mt-2 space-y-1">
              {chats.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-1.5">
                  <span>{c.name || c.id} <span className="text-xs text-slate-400">{c.type === 'private' ? 'person' : c.type || ''}</span></span>
                  {c.type === 'private' && (
                    <label className="ml-auto flex items-center gap-1 text-xs text-slate-500">
                      Buttons:
                      <select aria-label={`Who ${c.name} acts as`} value={c.act_as || ''} disabled={!!busy}
                        onChange={(e) => save({ p_chats: chats.map((x) => (x.id === c.id ? { ...x, act_as: e.target.value || undefined } : x)) },
                          e.target.value ? `${c.name} can now send tools from Telegram` : `${c.name} can no longer press buttons`)}
                        className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700">
                        <option value="">not allowed</option>
                        {(s.masters || []).map((m) => <option key={m.id} value={m.id}>acts as {m.name} (master)</option>)}
                      </select>
                    </label>
                  )}
                  <button className="text-xs text-red-600 hover:underline" disabled={!!busy}
                    onClick={() => save({ p_chats: chats.filter((x) => x.id !== c.id) }, `${c.name} removed`)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Btn variant="ghost" disabled={!s.token_set || !!busy} onClick={findChats}>{busy === 'find' ? 'Looking…' : 'Find chats'}</Btn>
            {newChats.map((c) => (
              <Btn key={c.id} variant="green" disabled={!!busy} onClick={() => save({ p_chats: [...chats, c] }, `${c.name} will get alerts`)}>
                + {c.name || c.id}{c.type !== 'private' ? ' (group)' : ''}
              </Btn>
            ))}
            {found && newChats.length === 0 && found.length > 0 && <span className="text-xs text-slate-500">Everyone found is already added.</span>}
          </div>
        </li>

        <li className={s.token_set ? '' : 'opacity-50'}>
          <p className="font-medium">3. What to send</p>
          <div className="mt-1 space-y-1">
            {ALERTS.map(([k, label]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={!!s[k]} disabled={!s.token_set || !!busy}
                  onChange={(e) => { const v = e.target.checked; setS({ ...s, [k]: v }); save({ [`p_${k}`]: v }); }} />
                {label}
              </label>
            ))}
          </div>
        </li>
      </ol>

      <div className={`mt-5 border-t border-slate-100 pt-4 ${s.token_set ? '' : 'opacity-50'}`}>
        <p className="font-medium">4. Send / Reject buttons on token alerts</p>
        <p className="mt-1 text-xs text-slate-500">
          Press <b>✅ Send</b> or <b>❌ Reject</b> in Telegram and it happens here, as the master chosen in “Buttons” above.
          Only chats set to “acts as … (master)” can use the buttons – anyone else gets “not allowed”.
        </p>
        {s.buttons_on ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Pill tone="green">On – {s.site_url}</Pill>
            <Btn variant="ghost" disabled={!!busy} onClick={() => buttons(false)}>Switch off</Btn>
          </div>
        ) : (
          <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); buttons(true); }}>
            <input aria-label="Website address" value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://tool-maintenance.vercel.app"
              className="min-w-0 flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm outline-none focus:border-blue-400 focus:bg-white" />
            <Btn type="submit" variant="blue" disabled={!s.token_set || !site.trim() || !!busy}>{busy === 'buttons' ? 'Connecting…' : 'Switch on'}</Btn>
          </form>
        )}
        {s.buttons_on && !chats.some((c) => c.act_as) && (
          <p className="mt-2 text-xs font-medium text-amber-700">⚠ No chat can press buttons yet – set “Buttons: acts as …” on your own chat above.</p>
        )}
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <Btn variant="blue" disabled={!s.token_set || chats.length === 0 || !!busy}
          onClick={() => run('test', async () => { await rpc('telegram_test'); notify('Test message sent – check Telegram'); })}>
          {busy === 'test' ? 'Sending…' : 'Send test message'}
        </Btn>
      </div>
    </Card>
  );
}