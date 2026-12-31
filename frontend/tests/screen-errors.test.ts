import { act, type ComponentType, createElement } from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AxiosError,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { Window } from 'happy-dom';
import assert from 'node:assert/strict';
import test from 'node:test';

import { api } from '@/lib/api';
import { addMonths, todayKey } from '@/lib/dates';
import type { PiggyBank } from '@/types/finance';

const RENT = {
  id: 'rent',
  name: 'Aluguel',
  amount: '1100.00',
  category: 'outro',
  frequency: 'mensal',
  cardId: null,
  dueDay: 1,
  startsAt: '2020-01-01T12:00:00.000Z',
  notes: null,
  createdAt: '2020-01-01T12:00:00.000Z',
  payments: [],
};
const INVOICE = {
  ...RENT,
  id: 'invoice',
  name: 'Fatura do cartão Inter',
  amount: '212.30',
  frequency: 'unica',
  dueDay: null,
  startsAt: null,
  cardId: 'c1',
  isInvoice: true,
  occurredAt: '2026-11-28T12:00:00.000Z',
  billingPeriodStart: '2026-10-28T12:00:00.000Z',
  billingPeriodEnd: '2026-11-28T12:00:00.000Z',
};
const CARD = {
  id: 'c1',
  name: 'Inter',
  limit: 3000,
  closingDay: 28,
  dueDay: null,
  committed: 0,
  available: 3000,
};
const EXTRA = {
  id: 'extra',
  name: 'Mesada',
  amount: '300.00',
  type: 'outro',
  frequency: 'mensal',
  receiveDay: 1,
  startsAt: '2020-01-01T12:00:00.000Z',
  endsAt: null,
  date: null,
  notes: null,
  createdAt: '2020-01-01T12:00:00.000Z',
  updatedAt: '2020-01-01T12:00:00.000Z',
  receipts: [],
};
const CONNECTION = {
  clientId: 'chatgpt-client-123',
  clientName: 'ChatGPT',
  scopes: ['finance:read', 'finance:write'],
  createdAt: '2026-10-01T12:00:00.000Z',
  connectedAt: '2026-10-01T12:00:00.000Z',
  status: 'token_issued',
};

const BANK = {
  id: 'p1',
  name: 'Viagem',
  balance: 1000,
  goalAmount: null,
  targetDate: null,
  monthlyGoal: null,
  progress: 0,
  remaining: 0,
  autoDebit: false,
};
const DEPOSIT = {
  id: 'd1',
  type: 'deposit',
  amount: 50,
  date: '2026-12-10',
  source: 'manual',
  expenseId: 'e1',
  note: null,
};

const SETTLE_MS = 5;

type Screen = {
  text: () => string;
  press: (name: string | RegExp) => Promise<void>;
  buttons: (name: string | RegExp) => HTMLButtonElement[];
  settle: () => Promise<void>;
  /** Paths that answer 500 from now on. */
  down: Set<string>;
  client: QueryClient;
};

/** Mounts a real page over a fake API whose endpoints can be taken down. */
async function withScreen(
  load: () => Promise<ComponentType>,
  down: string[],
  run: (screen: Screen) => Promise<void>,
) {
  const browser = new Window({ url: 'http://localhost:5180/' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  };
  const dom = browser as unknown as Record<string, unknown>;
  setGlobal('window', browser);
  setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  for (const key of [
    'document',
    'navigator',
    'location',
    'Element',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLButtonElement',
    'HTMLFormElement',
    'SVGElement',
    'DocumentFragment',
    'Node',
    'NodeFilter',
    'Event',
    'CustomEvent',
    'KeyboardEvent',
    'FocusEvent',
    'MutationObserver',
    'ResizeObserver',
  ]) {
    setGlobal(key, dom[key]);
  }
  setGlobal('getComputedStyle', browser.getComputedStyle.bind(browser));

  const failing = new Set(down);
  let paid = false;
  const answer = (path: string, method?: string) => {
    if (path === '/auth/trusted-device') return { devices: [] };
    if (path === '/oauth/connections') return { connections: [CONNECTION] };
    if (path === '/entries') return [EXTRA];
    if (path === '/cards') return [CARD];
    if (path === '/piggy-banks') return [BANK];
    if (path === '/piggy-banks/p1/transactions') return [DEPOSIT];
    if (method === 'post') {
      if (path.includes('invoice')) paid = true;
      return {};
    }
    const expenses = [
      RENT,
      paid
        ? {
            ...INVOICE,
            payments: [
              { month: '2026-11', amount: '212.30', paidAt: new Date() },
            ],
          }
        : INVOICE,
    ];
    if (path === '/expenses') return expenses;
    if (path === '/financial-history') {
      return {
        snapshot: '2026-12-14T15:00:00.000Z',
        expenses,
        incomes: [EXTRA],
        nextExpenseCursor: null,
        nextIncomeCursor: null,
      };
    }
    return [];
  };
  const originalAdapter = api.defaults.adapter;
  api.defaults.adapter = async (
    config: InternalAxiosRequestConfig,
  ): Promise<AxiosResponse> => {
    const path = (config.url ?? '').split('?')[0]!;
    const response = { config, headers: {}, statusText: '' };
    if (failing.has(path)) {
      throw new AxiosError('down', 'ERR_BAD_RESPONSE', config, undefined, {
        ...response,
        status: 500,
        data: {},
      });
    }
    return { ...response, status: 200, data: answer(path, config.method) };
  };

  const client = new QueryClient({
    defaultOptions: {
      mutations: { gcTime: 0 },
      queries: { gcTime: 0, retry: false, refetchOnWindowFocus: false },
    },
  });
  let root: import('react-dom/client').Root | undefined;
  try {
    const Page = await load();
    const { createRoot } = await import('react-dom/client');
    root = createRoot(document.body.appendChild(document.createElement('div')));
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
        });
      }
    };
    await act(async () => {
      root!.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(MemoryRouter, null, createElement(Page)),
        ),
      );
    });
    await settle();
    const buttons = (name: string | RegExp) =>
      [...document.querySelectorAll('button')].filter((button) => {
        const label =
          button.getAttribute('aria-label') ?? button.textContent ?? '';
        return typeof name === 'string' ? label === name : name.test(label);
      });
    await run({
      text: () => (document.body.textContent ?? '').replace(/\s/g, ' '),
      buttons,
      settle,
      down: failing,
      client,
      press: async (name) => {
        const button = buttons(name)[0];
        assert.ok(button, `no button ${name}`);
        await act(async () => {
          button.focus();
          button.click();
        });
        await settle();
      },
    });
  } finally {
    await act(async () => root?.unmount());
    client.clear();
    api.defaults.adapter = originalAdapter;
    await browser.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
}

const expensesPage = async () =>
  (await import('@/pages/expenses-page')).ExpensesPage;
const incomePage = async () => (await import('@/pages/income-page')).IncomePage;
const profilePage = async () =>
  (await import('@/pages/profile-page')).ProfilePage;
const piggyPage = async () => (await import('@/pages/piggy-page')).PiggyPage;
const dashboardPage = async () =>
  (await import('@/pages/dashboard-page')).DashboardPage;
const integrationsPage = async () =>
  (await import('@/pages/integrations-page')).IntegrationsPage;

const RETRY = 'Tentar novamente';

test('expenses: one button brings back the list and the totals', async () => {
  await withScreen(
    expensesPage,
    ['/expenses', '/financial-history'],
    async (screen) => {
      assert.match(screen.text(), /Não foi possível carregar as despesas/);
      assert.equal(screen.buttons(RETRY).length, 1);
      assert.doesNotMatch(screen.text(), /R\$ 0,00|Nenhuma despesa/);
      screen.down.clear();
      await screen.press(RETRY);
      assert.equal(screen.buttons(RETRY).length, 0);
      assert.match(screen.text(), /Aluguel/);
      assert.match(screen.text(), /Falta pagarR\$ 212,30/);
    },
  );
});

test('expenses: without the cards, what already left is still shown', async () => {
  await withScreen(expensesPage, ['/cards'], async (screen) => {
    assert.match(screen.text(), /Já no saldo neste mêsR\$ 1\.100,00/);
    assert.match(screen.text(), /Falta pagar—/);
    assert.match(screen.text(), /Não foi possível calcular quanto falta pagar/);
    assert.equal(screen.buttons(RETRY).length, 1);
  });
});

test('expenses: a failed refresh keeps the list on screen, with a warning', async () => {
  await withScreen(expensesPage, [], async (screen) => {
    screen.down.add('/expenses').add('/financial-history');
    await act(async () => {
      await screen.client.invalidateQueries();
    });
    await screen.settle();
    assert.match(screen.text(), /Aluguel/);
    assert.match(screen.text(), /A lista pode estar desatualizada/);
    assert.equal(screen.buttons(RETRY).length, 1);
    screen.down.clear();
    await screen.press(RETRY);
    assert.doesNotMatch(screen.text(), /desatualizada/);
    assert.equal(screen.buttons(RETRY).length, 0);
  });
});

test('income: a missing history is never shown as R$ 0,00', async () => {
  for (const source of [
    '/financial-history',
    '/assets/BTC/transactions',
    '/piggy-banks/cash-movements',
  ]) {
    await withScreen(incomePage, [source], async (screen) => {
      assert.match(screen.text(), /Não foi possível somar este mês/, source);
      assert.match(screen.text(), /Mesada/);
      assert.doesNotMatch(screen.text(), /R\$ 0,00/);
      screen.down.clear();
      await screen.press(RETRY);
      assert.match(screen.text(), /Já no saldo neste mêsR\$ 300,00/);
      assert.equal(screen.buttons(RETRY).length, 0);
    });
  }
});

test('income: a failed list has a button and no false count', async () => {
  await withScreen(incomePage, ['/entries'], async (screen) => {
    assert.match(screen.text(), /Não foi possível carregar as entradas/);
    assert.doesNotMatch(screen.text(), /0 entradas/);
    screen.down.clear();
    await screen.press(RETRY);
    assert.match(screen.text(), /Mesada/);

    screen.down.add('/entries');
    await act(async () => {
      await screen.client.invalidateQueries();
    });
    await screen.settle();
    assert.match(screen.text(), /Mesada/);
    assert.match(screen.text(), /A lista pode estar desatualizada/);
  });
});

test('profile: cards that did not load are not "0 cartões"', async () => {
  await withScreen(profilePage, ['/cards'], async (screen) => {
    assert.match(screen.text(), /Não foi possível carregar os cartões/);
    assert.doesNotMatch(screen.text(), /0 cartões|Nenhum cartão/);
    screen.down.clear();
    await screen.press(RETRY);
    assert.match(screen.text(), /1 cartão/);
  });
});

test('profile: trusted devices that did not load say so', async () => {
  await withScreen(profilePage, ['/auth/trusted-device'], async (screen) => {
    assert.match(screen.text(), /Não foi possível carregar os dispositivos/);
    screen.down.clear();
    await screen.press(RETRY);
    assert.doesNotMatch(screen.text(), /Não foi possível carregar/);
  });
});

test('profile: any button brings back both the cards and the devices', async () => {
  await withScreen(
    profilePage,
    ['/cards', '/auth/trusted-device'],
    async (screen) => {
      assert.match(screen.text(), /Não foi possível carregar os cartões/);
      assert.match(screen.text(), /Não foi possível carregar os dispositivos/);
      screen.down.clear();
      await screen.press(RETRY);
      assert.equal(screen.buttons(RETRY).length, 0);
    },
  );
});

test('piggy bank: a failed refresh keeps the history, and one button brings all back', async () => {
  await withScreen(piggyPage, [], async (screen) => {
    await screen.press('Histórico: Viagem');
    assert.match(screen.text(), /\+R\$ 50,00/);
    screen.down.add('/piggy-banks').add('/piggy-banks/p1/transactions');
    await act(async () => {
      await screen.client.invalidateQueries();
    });
    await screen.settle();
    assert.match(screen.text(), /\+R\$ 50,00/);
    assert.match(screen.text(), /O histórico pode estar desatualizado/);
    screen.down.clear();
    await screen.press(RETRY);
    assert.equal(screen.buttons(RETRY).length, 0);
  });
});

test('expenses: every payment button says what it pays, in the table too', async () => {
  await withScreen(expensesPage, [], async (screen) => {
    // One in the phone list and one in the table: only the CSS picks.
    assert.equal(screen.buttons('Já paguei: Aluguel').length, 2);
    assert.equal(screen.buttons('Já paguei: Fatura do cartão Inter').length, 2);
  });
});

test('integrations: a failure is not an empty list, and no codes are shown', async () => {
  await withScreen(integrationsPage, ['/oauth/connections'], async (screen) => {
    assert.match(screen.text(), /Não foi possível carregar/);
    assert.doesNotMatch(screen.text(), /Nenhum aplicativo/);
    screen.down.clear();
    await screen.press(RETRY);
    assert.match(screen.text(), /Pode ver e mudar seus dados/);
    assert.doesNotMatch(screen.text(), /chatgpt-client|finance:/);

    // Revoked, but the refresh failed: it must not look still connected.
    screen.down.add('/oauth/connections');
    await screen.press('Revogar acesso');
    await screen.press('Revogar');
    assert.doesNotMatch(screen.text(), /Pode ver e mudar/);
    assert.match(screen.text(), /Não foi possível atualizar/);
  });
});

test('dashboard: one button brings back the cards too', async () => {
  await withScreen(
    dashboardPage,
    ['/financial-history', '/cards'],
    async (screen) => {
      assert.match(screen.text(), /Saldo indisponível/);
      assert.doesNotMatch(screen.text(), /R\$ 0,00/);
      screen.down.clear();
      await screen.press(RETRY);
      assert.match(screen.text(), /Próximas contas/);
      assert.equal(screen.buttons(RETRY).length, 0);
    },
  );
});

test('dashboard: paying says which invoice and moves the focus to the title', async () => {
  await withScreen(dashboardPage, [], async (screen) => {
    const name = 'Já paguei: Fatura do cartão Inter';
    await screen.press(name);
    assert.match(
      screen.text(),
      /Fatura do cartão Inter, R\$ 212,30, fechada em 28\/11\/2026\./,
    );
    await screen.press('Confirmar pagamento');
    assert.equal(screen.buttons(name).length, 0);
    assert.equal(document.activeElement?.textContent, 'Próximas contas');
  });
});

test('piggy goal: the plural of the months is spelled right', async () => {
  const bank = {
    id: 'p1',
    name: 'Viagem',
    balance: 0,
    goalAmount: 2400,
    targetDate: `${addMonths(todayKey().slice(0, 7), 6)}-28`,
  } as PiggyBank;
  await withScreen(
    async () => {
      const { PiggyFormDialog } =
        await import('@/components/piggy/piggy-form-dialog');
      return () =>
        createElement(PiggyFormDialog, {
          open: true,
          onOpenChange: () => {},
          bank,
        });
    },
    [],
    async (screen) => {
      assert.match(screen.text(), /\d meses/);
      assert.doesNotMatch(screen.text(), /mêses/);
    },
  );
});
