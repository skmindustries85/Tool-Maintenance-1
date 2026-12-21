'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/components/AppShell';
import { homeFor } from '@/lib/supabase';
import MasterPage from '@/app/master/page';
import ActivePage from '@/app/active/page';

// No dashboard: the main address shows each user's own screen
// (Master Storage for the master, Active Store for store users)
// and switches the address bar to it.
export default function Home() {
  const { profile } = useApp();
  const router = useRouter();
  useEffect(() => { router.replace(homeFor(profile.role)); }, [profile.role, router]);
  return profile.role === 'master' ? <MasterPage /> : <ActivePage />;
}