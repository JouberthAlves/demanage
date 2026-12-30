import { Outlet, ScrollRestoration, useLocation } from 'react-router';

import { AppBottomNav } from '@/components/layout/app-bottom-nav';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { AppTopbar } from '@/components/layout/app-topbar';
import { useCards } from '@/hooks/use-cards';
import { useEntries } from '@/hooks/use-entries';
import { useExpenses } from '@/hooks/use-expenses';
import { usePiggyBanks } from '@/hooks/use-piggy-banks';

export function AppLayout() {
  const { pathname } = useLocation();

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
        <AppTopbar />
        <main className='relative flex-1 px-4 py-5 pb-24 sm:px-6 md:pb-6 lg:px-8 lg:py-6'>
          <div className='pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,184,0,0.04),transparent_35%)]' />
          <div className='relative w-full'>
            <Outlet />
          </div>
        </main>
      </div>
      <AppBottomNav />
    </div>
  );
}
