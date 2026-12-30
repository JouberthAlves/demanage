import { lazy, Suspense, useEffect, useState } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';

import { AppBottomNav } from '@/components/layout/app-bottom-nav';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { AppTopbar } from '@/components/layout/app-topbar';
import { useCards } from '@/hooks/use-cards';
import { useEntries } from '@/hooks/use-entries';
import { useExpenses } from '@/hooks/use-expenses';
import { usePiggyBanks } from '@/hooks/use-piggy-banks';

const loadQuickEntry = () => import('@/components/quick-entry/quick-entry');

// Forms and date pickers stay out of the first download.
const QuickEntry = lazy(async () => ({
  default: (await loadQuickEntry()).QuickEntry,
}));

export function AppLayout() {
  const { pathname } = useLocation();
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [quickEntryUsed, setQuickEntryUsed] = useState(false);

  useEffect(() => {
    // Ready before the first tap; opening it tries again if this fails.
    loadQuickEntry().catch(() => undefined);
  }, []);

  function openQuickEntry() {
    setQuickEntryUsed(true);
    setQuickEntryOpen(true);
  }

  // Keep card billing maintenance at session entry: it affects invoices and
  // financial balances even when the user first opens another section.
  useCards();

  // Avoid fetching entries, expenses and piggy transactions for unrelated tabs.
  useEntries(pathname === '/' || pathname === '/patrimonio');
  useExpenses(pathname === '/' || pathname === '/perfil' || pathname === '/patrimonio');
  // Patrimony needs fresh piggy interest; Dashboard and PiggyPage fetch it
  // themselves. Maintenance runs at most once per account QueryClient.
  usePiggyBanks(false, pathname === '/patrimonio');

  return (
    <div className='flex min-h-screen bg-background text-foreground'>
      <ScrollRestoration />
      <AppSidebar />
      <div className='flex min-w-0 flex-1 flex-col'>
        <AppTopbar onQuickEntry={openQuickEntry} />
        <main className='flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-8 lg:py-6'>
          <Outlet />
        </main>
      </div>
      <AppBottomNav onQuickEntry={openQuickEntry} />
      {quickEntryUsed ? (
        <Suspense fallback={null}>
          <QuickEntry
            open={quickEntryOpen}
            onOpenChange={setQuickEntryOpen}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
