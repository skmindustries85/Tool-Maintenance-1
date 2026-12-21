'use client';
import { useState } from 'react';
import { sb } from '@/lib/supabase';
import { Logo } from '@/components/ui';

// Small gradient "orb" used inside the headline, like the reference design
function Orb({ kind = 'a' }) {
  return kind === 'a' ? (
    <span className="mx-1 inline-block h-[0.8em] w-[0.8em] translate-y-[0.08em] rounded-full bg-[radial-gradient(circle_at_30%_30%,#e0f2fe,#38bdf8_45%,#1d4ed8)] shadow-lg shadow-sky-400/40" />
  ) : (
    <span className="mx-1 inline-flex h-[0.85em] w-[0.85em] translate-y-[0.1em] items-center justify-center gap-[2px] rounded-full bg-gradient-to-br from-blue-600 to-sky-400 shadow-lg shadow-blue-500/30">
      {[6, 12, 18, 12, 6].map((h, i) => <span key={i} style={{ height: h }} className="w-[2px] rounded-full bg-white" />)}
    </span>
  );
}

function Stat({ icon, value, label }) {
  return (
    <div className="border-l-2 border-sky-300 pl-4">
      <div className="mb-2 flex -space-x-2">{icon}</div>
      <p className="text-2xl font-semibold tracking-tight">{value}</p>
      <p className="text-sm text-slate-500">{label}</p>
    </div>
  );
}
const Bubble = ({ children, cls = '' }) => (
  <span className={`grid h-8 w-8 place-items-center rounded-full border-2 border-white text-xs text-white ${cls}`}>{children}</span>
);

function Row({ label }) {
  return (
    <div className="flex items-center justify-between rounded-full bg-white/90 py-1 pl-4 pr-1 text-[13px] text-slate-700 shadow-sm">
      {label}
      <span className="grid h-6 w-6 place-items-center rounded-full bg-[#0b2a6f] text-xs text-white">→</span>
    </div>
  );
}

export default function LoginPage() {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function submit(e) {
    e.preventDefault();
    setErr(''); setMsg(''); setBusy(true);
    try {
      if (mode === 'signin') {
        const { error } = await sb().auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await sb().auth.signUp({
          email, password,
          options: { data: { full_name: name }, emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        // Supabase returns a user with no identities when the email is already registered
        if (data.user && (data.user.identities || []).length === 0) throw new Error('An account with this email already exists. Log in, or use “Forgot password?”.');
        if (!data.session) setMsg('Account created. Check your email to confirm it, then log in.');
      } else {
        const { data: exists, error: e1 } = await sb().rpc('email_exists', { p_email: email });
        if (e1) throw e1;
        if (!exists) throw new Error('No account found with this email.');
        const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        setMsg('Reset link sent – check your email. Open the link in this same browser.');
      }
    } catch (e2) {
      setErr(/rate limit/i.test(e2.message)
        ? 'Too many emails sent in the last hour (Supabase free email limit). Please wait about an hour and try again, or ask the master.'
        : e2.message);
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full rounded-full border border-slate-200 bg-white px-5 py-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100';

  return (
    <div className="min-h-screen bg-[#eef3fa] p-3 md:p-5">
      <div className="mx-auto grid min-h-[calc(100vh-2.5rem)] max-w-[1400px] gap-4 rounded-[2rem] bg-white p-4 shadow-xl shadow-blue-900/5 lg:grid-cols-[1fr_1.05fr] md:p-6">
        {/* ------------------------------------------------ left */}
        <div className="flex flex-col px-2 py-2 md:px-6">
          <div className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Logo /> toolstore
          </div>

          <div className="my-auto py-10">
            <p className="mb-5 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.3em] text-slate-700">
              <span className="text-base">✦</span> Welcome to Tool Store
            </p>
            <h1 className="text-4xl leading-[1.08] tracking-tight text-slate-950 md:text-[3.4rem]">
              Every T<Orb />ol, Tracked
              <br />
              from Store to <Orb kind="b" /> Spindle
            </h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-slate-500">
              Master storage, Active store and shop floor in one place – issue, return and exchange tools,
              raise tokens and never run out unnoticed.
            </p>

            <div className="mt-8 max-w-md">
              <form onSubmit={submit} className="space-y-3">
                {mode === 'signup' && <input className={input} aria-label="Full name" autoComplete="name" maxLength={120} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} required />}
                <input className={input} type="email" aria-label="Email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                {mode !== 'reset' && (
                  <input className={input} type="password" aria-label="Password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder="Password (min 6 characters)" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required />
                )}
                {err && <p className="rounded-2xl bg-red-50 px-4 py-2 text-sm text-red-700">{err}</p>}
                {msg && <p className="rounded-2xl bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{msg}</p>}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-[#0b2a6f] px-7 py-3 text-sm font-medium text-white shadow-lg shadow-blue-900/25 hover:bg-[#123a91] disabled:opacity-50">
                    {busy ? 'Please wait…' : mode === 'signin' ? 'Log in' : mode === 'signup' ? 'Create account' : 'Send reset link'} <span>→</span>
                  </button>
                  {mode === 'signin' ? (
                    <button type="button" onClick={() => setMode('signup')} className="rounded-full border border-slate-200 px-6 py-3 text-sm font-medium hover:bg-slate-50">
                      Create account
                    </button>
                  ) : (
                    <button type="button" onClick={() => setMode('signin')} className="rounded-full border border-slate-200 px-6 py-3 text-sm font-medium hover:bg-slate-50">
                      Back to log in
                    </button>
                  )}
                </div>
                {mode === 'signin' && (
                  <button type="button" onClick={() => setMode('reset')} className="pl-2 text-xs text-slate-500 hover:text-slate-900">Forgot password?</button>
                )}
              </form>
              <p className="mt-3 pl-2 text-xs text-slate-400">New accounts need approval from the master. You are logged out when the browser tab is closed.</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <Stat value="3" label="Storage levels" icon={<><Bubble cls="bg-blue-200" /><Bubble cls="bg-sky-300" /><Bubble cls="bg-blue-500">▦</Bubble></>} />
            <Stat value="2" label="Tool classes" icon={<><Bubble cls="bg-indigo-300">◆</Bubble><Bubble cls="bg-blue-600">⌀</Bubble></>} />
            <Stat value="100%" label="Movements logged" icon={<><Bubble cls="bg-sky-200" /><Bubble cls="bg-sky-400" /><Bubble cls="bg-blue-500">✓</Bubble></>} />
          </div>
        </div>

        {/* ------------------------------------------------ right: blue panel */}
        <div className="relative hidden overflow-hidden rounded-[1.75rem] bg-[radial-gradient(120%_90%_at_20%_10%,#2563eb_0%,#1d4ed8_35%,#0ea5e9_75%,#7dd3fc_100%)] lg:block">
          <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_30%_55%,rgba(255,255,255,0.18),transparent_70%)]" />
          {/* connector lines */}
          <div className="absolute left-[30%] top-[14%] h-[60%] border-l border-dashed border-white/40" />
          <div className="absolute left-[30%] top-[14%] w-[52%] border-t border-white/40" />
          <div className="absolute left-[82%] top-[14%] h-[24%] border-l border-white/40" />
          <span className="absolute left-[30%] top-[14%] h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
          <span className="absolute left-[82%] top-[14%] h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />

          <div className="absolute right-6 top-6 flex items-center gap-3">
            <span className="rounded-full bg-white/25 px-5 py-2 text-sm text-white backdrop-blur">Master</span>
            <span className="rounded-full bg-white px-5 py-2 text-sm font-medium text-slate-900">Active store</span>
          </div>

          {/* stat card */}
          <div className="absolute left-[12%] top-[20%] w-56 rounded-2xl border border-white/30 bg-white/15 p-5 text-center text-white shadow-xl backdrop-blur-md">
            <p className="text-4xl font-semibold tracking-tight">3-level</p>
            <p className="mt-1 text-sm text-white/85">Stock control</p>
            <div className="my-4 h-px bg-white/60" />
            <div className="flex items-center justify-between">
              <div className="flex -space-x-2">
                <Bubble cls="bg-blue-300">M</Bubble><Bubble cls="bg-sky-400">A</Bubble><Bubble cls="bg-white/40">+</Bubble>
              </div>
              <span className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-900">Live stock</span>
            </div>
          </div>

          <div className="absolute right-[9%] top-[27%] flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-lg">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-blue-100 text-blue-600">⚿</span>
            Secured<br />login
          </div>

          {/* actions card */}
          <div className="absolute left-[34%] top-[44%] w-72 rounded-2xl border border-white/30 bg-white/25 p-4 shadow-xl backdrop-blur-md">
            <p className="mb-3 text-sm leading-snug text-white">Choose an action to move tools through the store</p>
            <div className="space-y-2">
              <Row label="Receive purchase" />
              <Row label="Send to Active store" />
              <Row label="Issue to shop floor" />
              <Row label="Exchange damaged insert" />
            </div>
          </div>

          {/* token card */}
          <div className="absolute bottom-[8%] left-[16%] w-72 rounded-2xl bg-white p-4 shadow-xl">
            <span className="absolute -left-3 -top-3 grid h-9 w-9 place-items-center rounded-full border-4 border-[#dbeafe] bg-white text-[11px] font-semibold">TK</span>
            <p className="mb-2 text-lg font-medium tracking-tight">Token requests</p>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {['Open', 'Dispatched', 'Received', 'Closed'].map((t) => (
                <span key={t} className="rounded-full border border-blue-300 px-2.5 py-0.5 text-blue-700">{t}</span>
              ))}
              <span className="grid h-6 w-6 place-items-center rounded-full bg-[#0b2a6f] text-white">+</span>
            </div>
          </div>

          <div className="absolute bottom-[16%] right-[8%] grid h-28 w-28 place-items-center rounded-2xl bg-gradient-to-b from-sky-300 to-blue-800 text-center text-xs font-semibold uppercase leading-tight text-white shadow-2xl">
            <div><span className="mb-1 block text-2xl">⚠</span>Low stock<br />alerts</div>
          </div>
        </div>
      </div>
    </div>
  );
}