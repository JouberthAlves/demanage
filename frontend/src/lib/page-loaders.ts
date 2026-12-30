/** The page files of the menu, shared by the router and the preload. */
export const pageLoaders = {
  dashboard: () => import('@/pages/dashboard-page'),
  expenses: () => import('@/pages/expenses-page'),
  income: () => import('@/pages/income-page'),
  calendar: () => import('@/pages/calendar-page'),
  piggy: () => import('@/pages/piggy-page'),
  profile: () => import('@/pages/profile-page'),
  patrimony: () => import('@/pages/patrimony-page'),
  currencies: () => import('@/pages/currencies-page'),
  integrations: () => import('@/pages/integrations-page'),
};

/**
 * Loads the files one at a time, so a tap never waits behind all of them.
 * Stops at the first failure; the next call starts over, and files already
 * loaded cost nothing.
 */
export function createPreloader(loaders: (() => Promise<unknown>)[]) {
  let running: Promise<void> | null = null;

  async function loadAll() {
    try {
      for (const load of loaders) await load();
    } catch {
      running = null;
    }
  }

  return () => (running ??= loadAll());
}

export const preloadPages = createPreloader(Object.values(pageLoaders));

/** The screen that follows a login, fetched while the person types. */
export function preloadDashboard() {
  pageLoaders.dashboard().catch(() => undefined);
}
