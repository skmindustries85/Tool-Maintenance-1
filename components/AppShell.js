'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { sb, ROLE_LABEL, homeFor } from '@/lib/supabase';
import { Btn, FormModal, Logo } from '@/components/ui';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const NAV = [
  { href: '/master', label: 'Master Storage', dot: 'bg-blue-500', masterOnly: true, badge: 'approvals' },
  { href: '/active', label: 'Active Store', dot: 'bg-emerald-500' },
  { href: '/shopfloor', label: 'Shop Floor', dot: 'bg-orange-500', badge: 'toAccept' },
  { href: '/employees', label: 'Employees' },
  { href: '/machines', label: 'Machines' },
  { href: '/tokens', label: 'Tokens', masterOnly: true, badge: 'tokens' },
  { href: '/history', label: 'History', badge: 'corrections' },
  { href: '/users', label: 'Users', masterOnly: true, badge: 'pendingUsers' },
];
const MASTER_ONLY = ['/master', '/tokens', '/users'];
const STANDALONE = ['/reset-password'];

function Center({ children }) {
  return <div className="flex min-h-screen items-center justify-center p-6 text-center">{children}</div>;
}

// ------------------------------------------------------------------ warnings
function WarnList({ title, tone, items, render }) {
  if (!items.length) return null;
  const c = {
    red: 'border-red-300 bg-red-50 text-red-900',
    amber: 'border-amber-300 bg-amber-50 text-amber-900',
    blue: 'border-blue-300 bg-blue-50 text-blue-900',
  }[tone];
  return (
    <div className={`overflow-hidden rounded-2xl border ${c}`}>
      <p className="border-b border-black/10 px-3 py-2 text-sm font-bold">
        {title} <span className="ml-1 rounded-full bg-white/70 px-2 py-0.5 text-xs">{items.length}</span>
      </p>
      <ul className="max-h-56 divide-y divide-black/5 overflow-y-auto text-sm">
        {items.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
            <span className="min-w-0 truncate"><b>{t.name}</b> <span className="opacity-60">{t.code}</span></span>
            <span className="whitespace-nowrap font-semibold tabular-nums">{render(t)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function WarningPanel({ tools, isMaster, counts }) {
  const [open, setOpen] = useState(true);
  const live = tools.filter((t) => t.active && t.approved);
  const secEmpty = live.filter((t) => t.secondary_qty <= 0);
  const secLow = live.filter((t) => t.secondary_qty > 0 && t.secondary_qty <= t.secondary_min).sort((a, b) => a.secondary_qty - b.secondary_qty);
  const masLow = isMaster ? live.filter((t) => t.master_qty <= t.master_min).sort((a, b) => a.master_qty - b.master_qty) : [];
  const total = secEmpty.length + secLow.length + masLow.length;
  const extras = isMaster ? counts.approvals > 0 || counts.tokens > 0 || counts.corrections > 0 : counts.toAccept > 0;
  if (!total && !extras) return null;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-4">
      <div className={`rounded-3xl border-2 bg-white p-5 shadow-sm ${secEmpty.length ? 'border-red-400' : 'border-amber-400'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">
            ⚠ Stock warnings {total > 0 && <span className="text-slate-500">({total})</span>}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {isMaster && counts.tokens > 0 && (
              <Link href="/tokens" className="rounded-full bg-amber-100 px-3 py-1 font-medium text-amber-900 hover:bg-amber-200">
                {counts.tokens} token request{counts.tokens > 1 ? 's' : ''} open →
              </Link>
            )}
            {isMaster && counts.corrections > 0 && (
              <Link href="/history" className="rounded-full bg-red-100 px-3 py-1 font-medium text-red-900 hover:bg-red-200">
                {counts.corrections} mistake report{counts.corrections > 1 ? 's' : ''} →
              </Link>
            )}
            {!isMaster && counts.toAccept > 0 && (
              <Link href="/active" className="rounded-full bg-orange-100 px-3 py-1 font-medium text-orange-900 hover:bg-orange-200">
                {counts.toAccept} issue{counts.toAccept > 1 ? 's' : ''} by master to accept →
              </Link>
            )}
            {isMaster && counts.approvals > 0 && (
              <Link href="/master" className="rounded-full bg-violet-100 px-3 py-1 font-medium text-violet-900 hover:bg-violet-200">
                {counts.approvals} tool{counts.approvals > 1 ? 's' : ''} waiting for approval →
              </Link>
            )}
            {total > 0 && (
              <button onClick={() => setOpen(!open)} className="rounded-md border border-slate-300 px-3 py-1 text-slate-700 hover:bg-slate-50">
                {open ? 'Hide list' : 'Show list'}
              </button>
            )}
          </div>
        </div>
        {open && total > 0 && (
          <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <WarnList title="Active store – EMPTY" tone="red" items={secEmpty} render={() => '0 left'} />
            <WarnList title="Active store – running low" tone="amber" items={secLow} render={(t) => `${t.secondary_qty} / min ${t.secondary_min}`} />
            <WarnList title="Master storage – running out" tone="blue" items={masLow} render={(t) => `${t.master_qty} / min ${t.master_min}`} />
          </div>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ shell
export default function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState(undefined); // undefined = still loading
  const [profile, setProfile] = useState(null);
  const [tools, setTools] = useState([]);
  const [counts, setCounts] = useState({ tokens: 0, approvals: 0, pendingUsers: 0, corrections: 0, toAccept: 0 });
  const [toast, setToast] = useState(null);
  const [configError, setConfigError] = useState('');
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    let sub;
    try {
      const client = sb();
      client.auth.getSession().then(({ data }) => setSession(data.session ?? null));
      sub = client.auth.onAuthStateChange((event, s) => {
        if (event === 'PASSWORD_RECOVERY' && window.location.pathname !== '/reset-password') setRecovery(true);
        setSession(s ?? null);
      }).data.subscription;
    } catch (e) {
      setConfigError(e.message);
      setSession(null);
    }
    return () => sub?.unsubscribe();
  }, []);

  const userId = session?.user?.id;
  const loadProfile = useCallback(async () => {
    if (!userId) return setProfile(null);
    const { data, error } = await sb().from('profiles').select('*').eq('id', userId).maybeSingle();
    // A network/database error must not be shown as "waiting for approval"
    if (error) return setProfile({ id: userId, role: 'error', email: session?.user?.email, error: error.message });
    setProfile(data || { id: userId, role: 'pending', email: session?.user?.email });
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadProfile(); }, [loadProfile]);

  const notify = useCallback((msg, type = 'ok') => {
    const ms = type === 'error' ? 9000 : 4000; // errors stay longer
    setToast({ msg, type, at: Date.now(), ms });
    setTimeout(() => setToast((t) => (t && Date.now() - t.at >= t.ms - 100 ? null : t)), ms);
  }, []);

  const role = profile?.role;
  const isMaster = role === 'master';
  const reload = useCallback(async () => {
    if (!role || role === 'pending' || role === 'error' || role === 'removed') return;
    if (typeof document !== 'undefined' && document.hidden) return; // don't poll in background tabs
    const [t, tk, pu, co, ta] = await Promise.all([
      sb().from('tools').select('*').order('name'),
      isMaster ? sb().from('tokens').select('id', { count: 'exact', head: true }).eq('status', 'open') : Promise.resolve({ count: 0 }),
      isMaster ? sb().from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'pending') : Promise.resolve({ count: 0 }),
      isMaster ? sb().from('corrections').select('id', { count: 'exact', head: true }).eq('status', 'open') : Promise.resolve({ count: 0 }),
      !isMaster ? sb().from('issues').select('id', { count: 'exact', head: true }).eq('status', 'open').eq('accepted', false) : Promise.resolve({ count: 0 }),
    ]);
    if (t.error) return notify('Could not load tools: ' + t.error.message, 'error');
    if (t.data) setTools(t.data);
    setCounts({
      tokens: tk.count || 0,
      pendingUsers: pu.count || 0,
      corrections: co.count || 0,
      toAccept: ta.count || 0,
      approvals: (t.data || []).filter((x) => !x.approved).length,
    });
  }, [role, isMaster]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    reload();
    const i = setInterval(reload, 30000);
    const onVisible = () => { if (!document.hidden) reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', onVisible); };
  }, [reload]);

  // redirects: login, and keep Active store users out of master-only pages
  useEffect(() => {
    if (session === undefined || STANDALONE.includes(pathname)) return;
    if (!session && pathname !== '/login') router.replace('/login');
    // after login (or when opening the site's main address) go straight to the user's own screen
    if (session && role && role !== 'pending' && role !== 'error' && role !== 'removed' && (pathname === '/login' || pathname === '/')) router.replace(homeFor(role));
    if (role && role !== 'pending' && !isMaster && MASTER_ONLY.some((p) => pathname.startsWith(p))) router.replace(homeFor(role));
  }, [session, pathname, router, role, isMaster]);

  const signOut = async () => {
    await sb().auth.signOut();
    setProfile(null);
    setTools([]);
  };

  if (configError) {
    return (
      <Center>
        <div className="max-w-md rounded-xl border border-red-200 bg-white p-6">
          <h1 className="mb-2 font-semibold text-red-700">Setup needed</h1>
          <p className="text-sm text-slate-600">{configError}</p>
          <p className="mt-2 text-sm text-slate-500">Add them in Vercel → Project → Settings → Environment Variables (or in .env.local) and restart.</p>
        </div>
      </Center>
    );
  }
  // The reset-password page works on its own, with or without a session
  if (STANDALONE.includes(pathname)) return children;
  if (session === undefined) return <Center><p className="text-slate-400">Loading…</p></Center>;
  if (!session) return pathname === '/login' ? children : <Center><p className="text-slate-400">Redirecting…</p></Center>;
  // logged in but still on the login page: show a loader, not the login form, while we move on
  if (pathname === '/login' && profile && !['pending', 'error', 'removed'].includes(profile.role)) return <Center><p className="text-slate-400">Opening…</p></Center>;
  if (!profile) return <Center><p className="text-slate-400">Loading profile…</p></Center>;

  if (profile.role === 'error') {
    return (
      <Center>
        <div className="max-w-sm rounded-xl border border-red-200 bg-white p-6">
          <h1 className="mb-2 text-lg font-semibold">Could not load your account</h1>
          <p className="text-sm text-slate-600">{profile.error}</p>
          <div className="mt-4 flex justify-center gap-2">
            <Btn variant="ghost" onClick={loadProfile}>Try again</Btn>
            <Btn onClick={signOut}>Sign out</Btn>
          </div>
        </div>
      </Center>
    );
  }

  if (profile.role === 'removed') {
    return (
      <Center>
        <div className="max-w-sm rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="mb-2 text-lg font-semibold">Access removed</h1>
          <p className="text-sm text-slate-600">The master has removed this account from the tool store.</p>
          <div className="mt-4 flex justify-center"><Btn onClick={signOut}>Sign out</Btn></div>
        </div>
      </Center>
    );
  }

  if (profile.role === 'pending') {
    return (
      <Center>
        <div className="max-w-sm rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="mb-2 text-lg font-semibold">Waiting for approval</h1>
          <p className="text-sm text-slate-600">
            You are signed in as <b>{profile.email}</b>. The master needs to make you an Active store user before you can use the tool store.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Btn variant="ghost" onClick={loadProfile}>Check again</Btn>
            <Btn onClick={signOut}>Sign out</Btn>
          </div>
        </div>
      </Center>
    );
  }

  const navItems = NAV.filter((n) => !n.masterOnly || isMaster).map((n) => {
    const on = pathname.startsWith(n.href);
    const badge = n.badge ? counts[n.badge] : 0;
    return (
      <Link
        key={n.href}
        href={n.href}
        className={`flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition ${on ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}
      >
        {n.dot && <span className={`h-2 w-2 rounded-full ${n.dot}`} />}
        {n.label}
        {badge > 0 && <span className="rounded-full bg-gradient-to-r from-blue-600 to-sky-400 px-1.5 text-xs font-semibold text-white">{badge}</span>}
      </Link>
    );
  });

  return (
    <AppCtx.Provider value={{ session, profile, tools, counts, reload, notify, refreshProfile: loadProfile }}>
      <div className="min-h-screen">
        <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/85 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
            <Link href={homeFor(profile.role)} className="flex items-center gap-2 text-[17px] font-semibold tracking-tight text-slate-900">
              <Logo />
              toolstore
            </Link>
            <nav className="hidden items-center gap-1 rounded-full bg-slate-100/80 p-1 lg:flex">
              {navItems}
            </nav>
            <div className="flex items-center gap-2 text-sm">
              <span className="hidden text-right leading-tight sm:block">
                <span className="block font-medium text-slate-900">{profile.full_name || profile.email}</span>
                <span className="block text-xs text-slate-500">{ROLE_LABEL[profile.role]}</span>
              </span>
              <button onClick={signOut} className="rounded-full bg-[#0b2a6f] px-4 py-2 text-sm font-medium text-white shadow-md shadow-blue-900/20 hover:bg-[#123a91]">
                Sign out
              </button>
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-2 lg:hidden">{navItems}</nav>
        </header>

        <WarningPanel tools={tools} isMaster={isMaster} counts={counts} />

        <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
      </div>

      {recovery && (
        <FormModal
          title="Set a new password"
          fields={[{ name: 'password', label: 'New password', type: 'password', required: true }]}
          submitLabel="Update password"
          onClose={() => setRecovery(false)}
          onSubmit={async (v) => {
            if (!v.password || v.password.length < 6) throw new Error('Use at least 6 characters');
            const { error } = await sb().auth.updateUser({ password: v.password });
            if (error) throw new Error(error.message);
            notify('Password updated');
          }}
        />
      )}

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          onClick={() => setToast(null)}
          className={`fixed left-1/2 top-4 z-[60] max-w-lg -translate-x-1/2 cursor-pointer rounded-lg px-5 py-3 text-sm font-medium text-white shadow-xl ${toast.type === 'error' ? 'bg-red-600' : 'bg-slate-900'}`}
        >
          {toast.type === 'error' ? '✕ ' : '✓ '}{toast.msg}
        </div>
      )}
    </AppCtx.Provider>
  );
}
