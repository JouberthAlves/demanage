import { useEffect, useRef, useState } from 'react';
import { Outlet, ScrollRestoration, useLocation } from 'react-router';
import { useIsFetching } from '@tanstack/react-query';
import { toast } from 'sonner';

import { AppBottomNav } from '@/components/layout/app-bottom-nav';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { AppTopbar } from '@/components/layout/app-topbar';
import { PendingBar } from '@/components/layout/pending-bar';
import { useCards } from '@/hooks/use-cards';
import { useEntries } from '@/hooks/use-entries';
import { useExpenses } from '@/hooks/use-expenses';
import { useFocusKeeper } from '@/hooks/use-focus-keeper';
import { usePiggyBanks } from '@/hooks/use-piggy-banks';
import { preloadPages } from '@/lib/page-loaders';

// Forms and date pickers stay out of the first download.
const loadQuickEntry = async () =>
  (await import('@/components/quick-entry/quick-entry')).QuickEntry;

type QuickEntryComponent = Awaited<ReturnType<typeof loadQuickEntry>>;

/** Fetches the other pages once the first screen has all of its data. */
function PagePreloader() {
  const fetching = useIsFetching() > 0;
  useEffect(() => {
    if (fetching) return;
    const timer = window.setTimeout(() => {
      if (navigator.onLine) void preloadPages();
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [fetching]);
  return null;
}

export function AppLayout() {
  const { pathname } = useLocation();
  const [QuickEntry, setQuickEntry] = useState<QuickEntryComponent>();
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [quickEntryUsed, setQuickEntryUsed] = useState(false);
  const [quickEntryLoading, setQuickEntryLoading] = useState(false);
  const loadingRef = useRef(false);
  useFocusKeeper();

  useEffect(() => {
    // Ready before the first tap; opening it tries again if this fails.
    loadQuickEntry()
      .then((component) => setQuickEntry(() => component))
      .catch(() => undefined);
  }, []);

  async function openQuickEntry() {
    // Once loaded it opens inside the tap itself: iOS only shows the keyboard
    // for a focus that happens there.
    if (!QuickEntry) {
      if (loadingRef.current) return;
      loadingRef.current = true;
      setQuickEntryLoading(true);
      try {
        const component = await loadQuickEntry();
        setQuickEntry(() => component);
      } catch {
        toast.error(
          'Não foi possível abrir. Confira sua conexão e tente de novo.',
        );
        return;
      } finally {
        loadingRef.current = false;
        setQuickEntryLoading(false);
      }
    }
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
      <PagePreloader />
      <PendingBar loading={quickEntryLoading} />
      <AppSidebar />
      <div className='flex min-w-0 flex-1 flex-col'>
        <AppTopbar onQuickEntry={() => void openQuickEntry()} />
        <main className='flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-8 lg:py-6'>
          <Outlet />
        </main>
      </div>
      <AppBottomNav onQuickEntry={() => void openQuickEntry()} />
      {QuickEntry && quickEntryUsed ? (
        <QuickEntry open={quickEntryOpen} onOpenChange={setQuickEntryOpen} />
      ) : null}
    </div>
  );
}
