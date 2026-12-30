import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCalendarEvents,
  overdueInvoices,
  summarizeEvents,
} from '@/lib/calendar-events';
import {
  ALL_MONTHS,
  expenseCashInMonth,
  expenseMonthOptions,
  expenseMonthRows,
  expensesInMonth,
  groupExpenseRows,
  type MonthFilter,
} from '@/lib/expense-month';
import type { Card, RecurringExpense } from '@/types/finance';

const TODAY = '2026-12-14';
const CARDS: Card[] = [
  { id: 'c1', name: 'Nubank', committed: 0, available: null },
];

function expense(patch: Partial<RecurringExpense>): RecurringExpense {
  return {
    id: patch.name ?? 'e1',
    name: 'Aluguel',
    amount: 100,
    category: 'outro',
    frequency: 'mensal',
    dueDay: 20,
    startsAt: '2026-01-20',
    payments: [],
    ...patch,
  };
}

function oneOff(day: string, patch: Partial<RecurringExpense> = {}) {
  return expense({
    frequency: 'unica',
    dueDay: undefined,
    startsAt: undefined,
    occurredAt: `${day}T15:00:00.000Z`,
    registeredAt: day,
    ...patch,
  });
}

function invoice(closed: string, patch: Partial<RecurringExpense> = {}) {
  return oneOff(closed, {
    isInvoice: true,
    billingPeriodEnd: closed,
    cardId: 'c1',
    ...patch,
  });
}

const paid = (month: string, day: string, amount = 100) => ({
  month,
  amount,
  paidAt: `${day}T15:00:00.000Z`,
});

const inMonth = (item: RecurringExpense, month: string) =>
  expensesInMonth([item], month, TODAY, CARDS).length === 1;

function row(item: RecurringExpense, filter: MonthFilter) {
  const [first] = expenseMonthRows([item], filter, TODAY, CARDS);
  assert.ok(first);
  return first;
}

test('recurring expenses are listed only where they happen or were paid', () => {
  const ended = expense({ endsAt: '2026-10-20' });
  assert.equal(inMonth(ended, '2026-10'), true);
  assert.equal(inMonth(ended, '2026-11'), false);
  assert.equal(inMonth(ended, '2025-12'), false);
  const paidLater = { ...ended, payments: [paid('2026-11', '2026-11-20')] };
  assert.equal(inMonth(paidLater, '2026-11'), true);
});

test('one-off expenses belong to the month they were registered', () => {
  const item = oneOff('2026-11-30');
  assert.equal(inMonth(item, '2026-11'), true);
  assert.equal(inMonth(item, '2026-12'), false);
});

test('unpaid invoices follow the current month until paid', () => {
  const open = invoice('2026-10-28');
  assert.equal(inMonth(open, '2026-10'), true);
  assert.equal(inMonth(open, '2026-11'), false);
  assert.equal(inMonth(open, '2026-12'), true);
  assert.equal(inMonth(open, '2027-01'), false);

  const settled = invoice('2026-10-28', {
    payments: [paid('2026-10', '2026-11-05')],
  });
  assert.equal(inMonth(settled, '2026-10'), true);
  assert.equal(inMonth(settled, '2026-11'), true);
  assert.equal(inMonth(settled, '2026-12'), false);
});

test('an invoice paid near midnight counts in the São Paulo month', () => {
  const item = invoice('2026-10-28', {
    payments: [
      { month: '2026-10', amount: 100, paidAt: '2026-12-01T01:00:00.000Z' },
    ],
  });
  assert.equal(inMonth(item, '2026-11'), true);
  assert.equal(inMonth(item, '2026-12'), false);
});

test('month options go from next month back to the oldest expense', () => {
  assert.deepEqual(expenseMonthOptions([], TODAY), ['2027-01', '2026-12']);
  assert.deepEqual(
    expenseMonthOptions(
      [expense({ startsAt: '2026-11-20' }), oneOff('2026-10-02')],
      TODAY,
    ),
    ['2027-01', '2026-12', '2026-11', '2026-10'],
  );
});

test('current month rows say what needs the owner', () => {
  const cases: Array<[RecurringExpense, string, string, boolean]> = [
    [invoice('2026-11-28'), 'attention', 'fechou em 28/11', true],
    [expense({ dueDay: 11 }), 'attention', 'venceu dia 11', true],
    [expense({ dueDay: 14 }), 'attention', 'vence hoje', true],
    [expense({ dueDay: 20 }), 'upcoming', 'dia 20', true],
    [
      expense({ dueDay: 15, cardId: 'c1' }),
      'upcoming',
      'dia 15, no Nubank',
      false,
    ],
    [
      expense({ dueDay: 3, cardId: 'c1' }),
      'invoiced',
      'dia 3, no Nubank',
      false,
    ],
    [
      expense({ frequency: 'semanal', startsAt: '2026-12-03' }),
      'upcoming',
      'quintas, próxima dia 17',
      false,
    ],
    [oneOff('2026-12-10'), 'settled', 'dia 10', false],
    [
      expense({
        paidForMonth: '2026-12',
        payments: [paid('2026-12', '2026-12-09')],
      }),
      'settled',
      'paga em 09/12',
      false,
    ],
  ];
  for (const [item, group, support, payable] of cases) {
    const result = row(item, '2026-12');
    assert.deepEqual(
      [result.group, result.support, result.payable],
      [group, support, payable],
    );
  }
});

test('split payments name every part', () => {
  const item = expense({
    dueDay: 22,
    splits: [
      { kind: 'pix', percent: 50, amount: 50 },
      { kind: 'card', cardId: 'c1', percent: 50, amount: 50 },
    ],
  });
  assert.equal(row(item, '2026-12').support, 'dia 22, PIX e Nubank');
});

test('other months tell what happened and never offer a payment', () => {
  const rent = expense({ payments: [paid('2026-11', '2026-11-19', 95)] });
  const november = row(rent, '2026-11');
  assert.equal(november.group, 'settled');
  assert.equal(november.amount, 95);
  assert.equal(november.note?.text, 'Pago em 19/11/2026');

  const october = row(rent, '2026-10');
  assert.equal(october.group, 'unrecorded');
  assert.equal(october.note?.text, 'Sem registro de pagamento');

  const january = row(rent, '2027-01');
  assert.equal(january.group, 'upcoming');
  assert.equal(january.note?.text, 'Previsto para 20/01/2027');

  const openInvoice = row(invoice('2026-11-28'), '2026-11');
  assert.equal(openInvoice.group, 'unrecorded');
  for (const item of [november, october, january, openInvoice]) {
    assert.equal(item.payable, false);
    assert.equal(item.current, false);
  }
});

test('all months keeps every expense, with full dates for the old ones', () => {
  const ended = row(expense({ endsAt: '2026-10-20' }), ALL_MONTHS);
  assert.deepEqual(
    [ended.group, ended.support],
    ['ended', 'terminou em 20/10'],
  );
  const later = row(expense({ startsAt: '2027-02-20' }), ALL_MONTHS);
  assert.deepEqual(
    [later.group, later.support],
    ['upcoming', 'começa em 20/02/2027'],
  );
  const old = row(oneOff('2025-11-20'), ALL_MONTHS);
  assert.deepEqual([old.group, old.support], ['settled', '20/11/2025']);
  assert.equal(row(expense({}), ALL_MONTHS).payable, true);
});

test('groups are ordered, never empty, and newest first once settled', () => {
  const rows = expenseMonthRows(
    [
      oneOff('2026-12-02', { name: 'Padaria' }),
      oneOff('2026-12-10', { name: 'Mercado' }),
      expense({ name: 'Luz', dueDay: 11 }),
    ],
    '2026-12',
    TODAY,
    CARDS,
  );
  assert.deepEqual(
    groupExpenseRows(rows).map(({ group, rows: items }) => [
      group,
      items.map((item) => item.expense.name),
    ]),
    [
      ['attention', ['Luz']],
      ['settled', ['Mercado', 'Padaria']],
    ],
  );
});

test('the open value of the listed rows matches the calendar', () => {
  const expenses = [
    invoice('2026-11-28', { name: 'Fatura', amount: 212.3 }),
    expense({ name: 'Luz', dueDay: 11, amount: 180.45 }),
    expense({ name: 'Academia', dueDay: 20, amount: 109.9 }),
    expense({ name: 'Netflix', dueDay: 15, cardId: 'c1' }),
  ];
  const events = [
    ...buildCalendarEvents(
      {
        expenses,
        incomes: [],
        cards: [],
        piggyBanks: [],
        piggyMovements: [],
        assetTransactions: [],
      },
      '2026-12',
      TODAY,
    ),
    ...overdueInvoices(expenses, TODAY, CARDS),
  ];
  const open = expenseMonthRows(expenses, '2026-12', TODAY, CARDS)
    .filter((item) => item.status === 'pending')
    .reduce((sum, item) => sum + Math.round(item.cash * 100), 0);
  assert.equal(open, Math.round(summarizeEvents(events).open * 100));
});

test('filter totals count what left, or what is planned for next month', () => {
  const rent = expense({ payments: [paid('2026-11', '2026-11-19', 95)] });
  assert.equal(expenseCashInMonth(rent, '2026-11', TODAY, CARDS), 95);
  assert.equal(expenseCashInMonth(rent, '2026-10', TODAY, CARDS), 0);
  assert.equal(expenseCashInMonth(rent, '2026-12', TODAY, CARDS), 0);
  assert.equal(expenseCashInMonth(rent, '2027-01', TODAY, CARDS), 100);
  assert.equal(
    expenseCashInMonth(oneOff('2026-12-10'), ALL_MONTHS, TODAY, CARDS),
    100,
  );
});

test('an expense paused between months tells its real next or last day', () => {
  const support = (patch: Partial<RecurringExpense>) => {
    const result = row(expense(patch), ALL_MONTHS);
    return [result.group, result.support, result.note?.text];
  };
  // Ends on the 18th, before the charge of the 20th; today is the 14th.
  assert.deepEqual(support({ endsAt: '2026-12-18' }), [
    'ended',
    'termina em 18/12',
    'Termina em 18/12/2026',
  ]);
  // Started on the 10th with the charge on the 5th: the first one is ahead.
  assert.deepEqual(support({ dueDay: 5, startsAt: '2026-12-10' }), [
    'upcoming',
    'começa em 05/01/2027',
    'Começa em 05/01/2027',
  ]);
  assert.deepEqual(
    support({
      dueDay: 5,
      startsAt: undefined,
      createdAt: '2026-12-10T12:00:00.000Z',
    }),
    ['upcoming', 'começa em 05/01/2027', 'Começa em 05/01/2027'],
  );
});

test('day 31 and the turn of the year stay in the right month', () => {
  const last = expense({ dueDay: 31, startsAt: '2026-01-31' });
  assert.equal(row(last, '2026-02').day, '2026-02-28');
  assert.equal(row(last, '2026-11').day, '2026-11-30');
  assert.equal(row(last, '2027-01').day, '2027-01-31');

  const open = invoice('2025-12-28');
  assert.equal(
    expensesInMonth([open], '2026-01', '2026-01-05', CARDS).length,
    1,
  );
  assert.deepEqual(expenseMonthOptions([open], '2026-01-05'), [
    '2026-02',
    '2026-01',
    '2025-12',
  ]);
});

test('a mistyped year does not make the month list endless', () => {
  // "202-12-10" is how the browser formats the year 202 of an instant.
  for (const item of [
    expense({ startsAt: '0202-12-10' }),
    oneOff('202-12-10'),
  ]) {
    assert.deepEqual(expenseMonthOptions([item], TODAY), [
      '2027-01',
      '2026-12',
    ]);
  }
});

test('archived expenses only show what was paid', () => {
  const archivedAt = '2026-12-01T12:00:00.000Z';
  assert.equal(inMonth(expense({ archivedAt }), '2026-12'), false);
  assert.equal(
    inMonth(invoice('2026-11-28', { archivedAt }), '2026-12'),
    false,
  );
  const settled = expense({
    archivedAt,
    payments: [paid('2026-11', '2026-11-20')],
  });
  assert.equal(inMonth(settled, '2026-11'), true);
  assert.equal(inMonth(settled, '2026-12'), false);
});

test('an invoice with a due day is listed in the month it is due', () => {
  const cards: Card[] = [{ ...CARDS[0]!, dueDay: 5 }];
  const late = invoice('2026-11-28', { name: 'Atrasada', amount: 200 });
  const ahead = invoice('2026-12-10', { name: 'Em dia', amount: 80 });
  const listed = (month: string) =>
    expenseMonthRows([late, ahead], month, TODAY, cards).map((item) => [
      item.expense.name,
      item.group,
      item.support,
      item.payable,
    ]);
  // Closed in November and December, due on 05/12 and 05/01.
  assert.deepEqual(listed('2026-11'), []);
  assert.deepEqual(listed('2026-12'), [
    ['Atrasada', 'attention', 'venceu em 05/12', true],
  ]);
  assert.deepEqual(listed('2027-01'), [
    ['Em dia', 'upcoming', 'vence em 05/01/2027', true],
  ]);
  assert.deepEqual(
    listed(ALL_MONTHS).map(([name, group]) => [name, group]),
    [
      ['Atrasada', 'attention'],
      ['Em dia', 'upcoming'],
    ],
  );
  assert.equal(expenseCashInMonth(ahead, '2027-01', TODAY, cards), 80);

  for (const month of ['2026-12', '2027-01']) {
    const source = {
      expenses: [late, ahead],
      incomes: [],
      cards,
      piggyBanks: [],
      piggyMovements: [],
      assetTransactions: [],
    };
    const { open } = summarizeEvents(buildCalendarEvents(source, month, TODAY));
    const rows = expenseMonthRows([late, ahead], month, TODAY, cards);
    assert.equal(
      rows.reduce((sum, item) => sum + item.cash, 0),
      open,
    );
  }
});
