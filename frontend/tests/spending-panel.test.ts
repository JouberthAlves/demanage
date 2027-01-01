import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import assert from 'node:assert/strict';
import test from 'node:test';

import { spendingByCategory } from '@/components/dashboard/spending-by-category';
import { SpendingPanel } from '@/components/dashboard/spending-panel';
import {
  useMonthlyExpenses,
  useMonthlyIncome,
} from '@/hooks/use-monthly-history';
import { addDays, addMonths, instantForDayKey } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { queryKeys } from '@/lib/query-keys';
import { useCalendarStore } from '@/stores/calendar-store';
import type { RecurringExpense } from '@/types/finance';
import type { AssetTransaction } from '@/types/patrimony';

const NOW = new Date('2026-12-14T15:00:00.000Z');

function expense(patch: Partial<RecurringExpense>): RecurringExpense {
  return {
    id: 'e1',
    name: 'Luz',
    amount: 180.45,
    category: 'outro',
    frequency: 'mensal',
    dueDay: 11,
    startsAt: '2026-01-11',
    payments: [],
    ...patch,
  };
}

function trade(overrides: Partial<AssetTransaction>): AssetTransaction {
  return {
    id: 'btc-buy',
    asset: 'BTC',
    type: 'BUY',
    quantity: '0.01',
    cashAmountBrl: '1200',
    feeAmountBrl: '0',
    feePercent: null,
    costBasisKnown: true,
    date: useCalendarStore.getInitialState().dayKey,
    note: null,
    expenseId: 'internal-expense',
    entryId: null,
    createdAt: '2026-10-18T12:00:00.000Z',
    ...overrides,
  };
}

test('spending categories reconcile BTC/USD purchases with monthly expense KPI, excluding sales and adjustments', () => {
  const originalDayKey = useCalendarStore.getState().dayKey;
  // React SSR reads Zustand's initial snapshot rather than setState updates.
  // Use that financial day in the test data so the test survives month rollover.
  const financialDay = useCalendarStore.getInitialState().dayKey;
  const previousMonthDay = `${addMonths(financialDay.slice(0, 7), -1)}-01`;
  useCalendarStore.setState({ dayKey: financialDay });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });

  const manualInvestment: RecurringExpense = {
    id: 'manual-investment',
    name: 'Investimento avulso',
    amount: 75,
    category: 'investimento',
    frequency: 'unica',
    occurredAt: instantForDayKey(financialDay).toISOString(),
    registeredAt: financialDay,
    createdAt: instantForDayKey(financialDay).toISOString(),
  };
  client.setQueryData(queryKeys.financialHistory, {
    expenses: [manualInvestment],
    incomes: [],
  });
  client.setQueryData(queryKeys.piggyBanks.cashMovements, [
    { type: 'deposit', date: financialDay, amount: 200 },
  ]);
  client.setQueryData(queryKeys.assets.transactions('BTC'), [
    trade({}),
    trade({
      id: 'sell',
      type: 'SELL',
      expenseId: null,
      entryId: 'sale',
      cashAmountBrl: '300',
    }),
    trade({
      id: 'adjustment',
      type: 'MANUAL_ADJUSTMENT',
      expenseId: null,
      cashAmountBrl: '7777',
    }),
    trade({ id: 'unlinked-buy', expenseId: null, cashAmountBrl: '9000' }),
    trade({
      id: 'future-buy',
      date: addDays(financialDay, 5),
      cashAmountBrl: '5000',
    }),
    trade({ id: 'prior-buy', date: previousMonthDay, cashAmountBrl: '6000' }),
  ]);
  client.setQueryData(queryKeys.assets.transactions('USD'), [
    trade({ id: 'usd-buy', asset: 'USD', cashAmountBrl: '400' }),
  ]);

  function CashProbe() {
    const expenses = useMonthlyExpenses();
    const income = useMonthlyIncome();
    return createElement(
      'output',
      { 'data-income': income, 'data-expenses': expenses },
      createElement(SpendingPanel),
    );
  }

  try {
    const html = renderToString(
      createElement(QueryClientProvider, { client }, createElement(CashProbe)),
    );
    assert.match(html, /data-expenses="1875"/);
    assert.match(html, /data-income="300"/);
    assert.match(html, /Investimento/);
    const investmentRow = html
      .split('Investimento</span>')[1]
      ?.split('Cofrinho</span>')[0];
    assert.ok(investmentRow?.includes(formatCurrency(1675)));
    assert.match(html, /Cofrinho/);
    assert.ok(html.includes(`Para onde foi: ${formatCurrency(1875)}`));
  } finally {
    client.clear();
    useCalendarStore.setState({ dayKey: originalDayKey });
  }
});

test('only what already left the balance counts, grouped by tag and sorted', () => {
  const home = { id: 't1', name: 'Moradia', color: '#FFB800' };
  const { categories, total } = spendingByCategory({
    expenses: [
      expense({}),
      expense({ id: 'later', name: 'Academia', dueDay: 20 }),
      expense({ id: 'card', name: 'Netflix', dueDay: 1, cardId: 'c1' }),
      expense({ id: 'rent', name: 'Aluguel', amount: 1100, customTag: home }),
      expense({ id: 'net', name: 'Internet', amount: 99.9, customTag: home }),
      expense({
        id: 'archived',
        name: 'Seguro antigo',
        amount: 500,
        archivedAt: '2026-12-10T12:00:00.000Z',
        payments: [
          { month: '2026-12', amount: 70, paidAt: '2026-12-05T15:00:00.000Z' },
        ],
      }),
    ],
    piggyMovements: [
      { type: 'deposit', date: '2026-12-10', amount: 50 },
      { type: 'withdraw', date: '2026-12-11', amount: 30 },
      { type: 'deposit', date: '2026-11-10', amount: 999 },
    ],
    assetTransactions: [
      trade({ date: '2026-12-12', cashAmountBrl: '0.10' }),
      trade({
        id: 'usd',
        asset: 'USD',
        date: '2026-12-13',
        cashAmountBrl: '0.20',
      }),
    ],
    now: NOW,
  });
  assert.equal(total, 1500.65);
  assert.deepEqual(
    categories.map(({ name, value, items }) => [
      name,
      value,
      items.map((item) => item.name),
    ]),
    [
      ['Moradia', 1199.9, ['Aluguel', 'Internet']],
      ['Outro', 250.45, ['Luz', 'Seguro antigo']],
      ['Cofrinho', 50, ['Depósito em 10/12']],
      [
        'Investimento',
        0.3,
        ['Compra de dólar em 13/12', 'Compra de Bitcoin em 12/12'],
      ],
    ],
  );
});

test('a tag and a built-in category with the same name stay apart', () => {
  const { categories } = spendingByCategory({
    expenses: [
      expense({}),
      expense({
        id: 'tagged',
        customTag: { id: 't9', name: 'Outro', color: '#60A5FA' },
      }),
    ],
    piggyMovements: [],
    assetTransactions: [],
    now: NOW,
  });
  assert.deepEqual(categories.map((category) => category.key).sort(), [
    'outro',
    'tag:t9',
  ]);
});

test('no two categories share a color, and the biggest keeps its own', () => {
  const tag = (id: string, amount: number) =>
    expense({
      id,
      amount,
      customTag: { id, name: id, color: '#60a5fa' },
    });
  const { categories } = spendingByCategory({
    expenses: [
      tag('home', 500),
      tag('food', 400),
      expense({ id: 'tv', amount: 40, category: 'assinatura' }),
      expense({ id: 'tv2', amount: 30, category: 'parcela' }),
    ],
    piggyMovements: [],
    assetTransactions: [],
    now: NOW,
  });
  const colors = categories.map((category) => category.color.toUpperCase());
  assert.equal(colors[0], '#60A5FA');
  // Unique already, so it does not lose its color to a repeated one.
  assert.equal(colors[3], '#FFB800');
  assert.equal(new Set(colors).size, 4);
});

test('an empty month has no categories and a zero total', () => {
  assert.deepEqual(
    spendingByCategory({
      expenses: [],
      piggyMovements: [],
      assetTransactions: [],
      now: NOW,
    }),
    { categories: [], total: 0 },
  );
});

test('the bar is filled even when the whole month adds up to cents', () => {
  const originalDayKey = useCalendarStore.getState().dayKey;
  // Same reason as above: SSR reads the initial snapshot of the store.
  const day = useCalendarStore.getInitialState().dayKey;
  const client = new QueryClient();
  client.setQueryData(queryKeys.financialHistory, {
    expenses: [],
    incomes: [],
  });
  client.setQueryData(queryKeys.piggyBanks.cashMovements, [
    { type: 'deposit', date: day, amount: 0.3 },
  ]);
  client.setQueryData(queryKeys.assets.transactions('BTC'), []);
  client.setQueryData(queryKeys.assets.transactions('USD'), []);
  try {
    const html = renderToString(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SpendingPanel),
      ),
    );
    const grow = [...html.matchAll(/flex:([\d.]+) 1 0/g)].map((match) =>
      Number(match[1]),
    );
    assert.equal(grow.length, 1);
    // Flex items whose grow factors add up to less than 1 leave a gap.
    assert.ok(grow[0]! >= 1, `flex-grow ${grow[0]}`);
  } finally {
    client.clear();
    useCalendarStore.setState({ dayKey: originalDayKey });
  }
});
