import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCalendarEvents,
  type CalendarSource,
  monthGrid,
  overdueInvoices,
  relativeDayLabel,
  summarizeEvents,
} from '@/lib/calendar-events';
import { occurrencesInMonth } from '@/lib/schedule';
import type {
  Card,
  Income,
  PiggyBank,
  RecurringExpense,
} from '@/types/finance';

const TODAY = '2026-12-14';
const MONTH = '2026-12';

const EMPTY: CalendarSource = {
  expenses: [],
  incomes: [],
  cards: [],
  piggyBanks: [],
  piggyMovements: [],
  assetTransactions: [],
};

function expense(patch: Partial<RecurringExpense>): RecurringExpense {
  return {
    id: 'e1',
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

function income(patch: Partial<Income>): Income {
  return {
    id: 'i1',
    name: 'Salário',
    amount: 4200,
    type: 'salario',
    frequency: 'mensal',
    receiveDay: 5,
    startsAt: '2026-01-05',
    receipts: [],
    ...patch,
  };
}

function card(patch: Partial<Card>): Card {
  return {
    id: 'c1',
    name: 'Nubank',
    closingDay: 18,
    committed: 0,
    available: null,
    ...patch,
  };
}

function bank(patch: Partial<PiggyBank>): PiggyBank {
  return {
    id: 'p1',
    name: 'Viagem',
    goalAmount: 500,
    targetDate: '2027-02-28',
    monthlyGoal: 200,
    autoDebitPaidThisMonth: false,
    autoDebit: true,
    autoDebitDay: 28,
    isEmergency: false,
    yieldEnabled: false,
    cdiPercent: 0,
    interestAccruedThrough: null,
    archivedAt: null,
    completedAt: null,
    balance: 0,
    progress: 0,
    remaining: 500,
    createdAt: '2026-10-01T12:00:00.000Z',
    updatedAt: '2026-10-01T12:00:00.000Z',
    ...patch,
  };
}

function build(patch: Partial<CalendarSource>, month = MONTH, today = TODAY) {
  return buildCalendarEvents({ ...EMPTY, ...patch }, month, today);
}

test('weekly items use the real weekday of the first occurrence', () => {
  const schedule = {
    frequency: 'semanal' as const,
    dayOfMonth: 3,
    startsAt: '2026-12-03',
  };
  assert.deepEqual(occurrencesInMonth(schedule, '2026-12'), [
    '2026-12-03',
    '2026-12-10',
    '2026-12-17',
    '2026-12-24',
    '2026-12-31',
  ]);
  assert.deepEqual(occurrencesInMonth(schedule, '2027-01'), [
    '2027-01-07',
    '2027-01-14',
    '2027-01-21',
    '2027-01-28',
  ]);
  assert.deepEqual(occurrencesInMonth(schedule, '2026-11'), []);
  assert.deepEqual(
    occurrencesInMonth({ ...schedule, endsAt: '2026-12-17' }, '2026-12'),
    ['2026-12-03', '2026-12-10', '2026-12-17'],
  );
});

test('monthly items clamp day 31 and respect start and end', () => {
  const schedule = {
    frequency: 'mensal' as const,
    dayOfMonth: 31,
    startsAt: '2027-01-31',
    endsAt: '2027-03-15',
  };
  assert.deepEqual(occurrencesInMonth(schedule, '2026-12'), []);
  assert.deepEqual(occurrencesInMonth(schedule, '2027-02'), ['2027-02-28']);
  assert.deepEqual(occurrencesInMonth(schedule, '2028-02'), []);
  assert.deepEqual(occurrencesInMonth(schedule, '2027-03'), []);
});

test('a legacy item without startsAt never shows before it was created', () => {
  const legacy = expense({
    startsAt: undefined,
    createdAt: '2026-11-25T12:00:00.000Z',
  });
  assert.equal(build({ expenses: [legacy] }, '2026-11').length, 0);
  assert.equal(build({ expenses: [legacy] }, '2026-12').length, 1);
});

test('an upcoming monthly expense is pending and payable only this month', () => {
  const [event] = build({ expenses: [expense({})] });
  assert.equal(event?.day, '2026-12-20');
  assert.equal(event?.status, 'pending');
  assert.equal(event?.action?.kind, 'pay');

  const [next] = build({ expenses: [expense({})] }, '2027-01');
  assert.equal(next?.status, 'pending');
  assert.equal(next?.action, null);
});

test('a due day already reached counts as done but still asks to confirm', () => {
  const [event] = build({
    expenses: [expense({ dueDay: 14, startsAt: '2026-01-14' })],
  });
  assert.equal(event?.status, 'done');
  assert.equal(event?.note?.text, 'Já no saldo; confirme quando pagar');
  assert.equal(event?.action?.kind, 'pay');
});

test('a paid cycle stays on the due day with the amount saved at payment', () => {
  const [event, ...rest] = build({
    expenses: [
      expense({
        amount: 900,
        paidForMonth: MONTH,
        payments: [
          { month: MONTH, amount: 100, paidAt: '2026-12-02T15:00:00.000Z' },
        ],
      }),
    ],
  });
  assert.equal(rest.length, 0);
  assert.equal(event?.day, '2026-12-20');
  assert.equal(event?.status, 'done');
  assert.equal(event?.amount, 100);
  assert.equal(event?.action, null);
  assert.equal(event?.note?.text, 'Pagamento confirmado em 02/12/2026');
});

test('an archived recurrence keeps its payments and stops repeating', () => {
  const archived = expense({
    archivedAt: '2026-12-10T12:00:00.000Z',
    payments: [
      { month: '2026-11', amount: 100, paidAt: '2026-11-20T15:00:00.000Z' },
    ],
  });
  assert.equal(build({ expenses: [archived] }, '2026-11').length, 1);
  assert.equal(build({ expenses: [archived] }, '2026-12').length, 0);
});

test('past months keep unrecorded schedules out of the totals', () => {
  const events = build(
    {
      expenses: [
        expense({
          id: 'paid',
          payments: [
            {
              month: '2026-11',
              amount: 80,
              paidAt: '2026-11-20T15:00:00.000Z',
            },
          ],
        }),
        expense({ id: 'unknown', amount: 50 }),
      ],
    },
    '2026-11',
  );
  assert.deepEqual(events.map((event) => event.status).sort(), [
    'done',
    'unrecorded',
  ]);
  assert.deepEqual(summarizeEvents(events, true), {
    income: 0,
    expense: 80,
    open: 50,
  });
  assert.ok(events.every((event) => event.action === null));
});

test('card charges are shown but only the invoice moves the balance', () => {
  const netflix = expense({
    id: 'netflix',
    name: 'Netflix',
    amount: 44.9,
    category: 'assinatura',
    cardId: 'c1',
    dueDay: 15,
    startsAt: '2026-01-15',
  });
  const events = build({
    expenses: [netflix],
    cards: [card({ committed: 638.4, lastInvoicedOn: '2026-11-18' })],
  });
  assert.deepEqual(
    events.map((event) => [event.name, event.day, event.cash]),
    [
      ['Netflix', '2026-12-15', 0],
      ['Fatura do cartão Nubank', '2026-12-18', 638.4],
    ],
  );
  assert.equal(events[0]?.action, null);
  assert.equal(events[0]?.detail, 'Mensal · Nubank');
  assert.deepEqual(summarizeEvents(events), {
    income: 0,
    expense: 638.4,
    open: 638.4,
  });
});

test('later invoices add up the recurring charges of each cycle', () => {
  const events = build(
    {
      expenses: [
        // Weekly on the card: 24/12, 31/12, 07/01 and 14/01 fall in the cycle.
        expense({
          id: 'weekly',
          amount: 10.1,
          frequency: 'semanal',
          cardId: 'c1',
          dueDay: 3,
          startsAt: '2026-12-03',
        }),
        // 50/50 split: only the card half belongs to the invoice.
        expense({
          id: 'split',
          amount: 100,
          cardId: 'c1',
          dueDay: 10,
          startsAt: '2026-01-10',
          splits: [
            { kind: 'pix', percent: 50, amount: 50 },
            { kind: 'card', cardId: 'c1', percent: 50, amount: 50 },
          ],
        }),
      ],
      cards: [card({ committed: 999 })],
    },
    '2027-01',
  );
  const invoice = events.find((event) => event.id.startsWith('closing:'));
  assert.equal(invoice?.day, '2027-01-18');
  assert.equal(invoice?.amount, 90.4);
  const split = events.find((event) => event.id.startsWith('expense:split'));
  assert.equal(split?.amount, 100);
  assert.equal(split?.cash, 50);
});

test('a closed cycle is not forecast again next to its real invoice', () => {
  const invoice = expense({
    id: 'inv',
    name: 'Fatura do cartão Nubank',
    amount: 300,
    frequency: 'unica',
    isInvoice: true,
    billingPeriodEnd: '2026-12-10',
    dueDay: undefined,
    startsAt: undefined,
  });
  const source = {
    expenses: [invoice],
    cards: [
      card({ closingDay: 10, committed: 40, lastInvoicedOn: '2026-12-10' }),
    ],
  };
  const december = build(source);
  // Seen from January, December only counts what was paid.
  assert.deepEqual(summarizeEvents(december, true), {
    income: 0,
    expense: 0,
    open: 300,
  });
  assert.deepEqual(
    december.map((event) => [event.id, event.status, event.action?.kind]),
    [['invoice:inv', 'pending', 'pay']],
  );
  assert.equal(build(source, '2027-01')[0]?.amount, 40);
});

test('a paid invoice moves to the day the money left', () => {
  const invoice = expense({
    id: 'inv',
    amount: 300,
    frequency: 'unica',
    isInvoice: true,
    billingPeriodEnd: '2026-11-28',
    payments: [
      // 01:30 UTC is still the day before in São Paulo.
      { month: '2026-11', amount: 300, paidAt: '2026-12-06T01:30:00.000Z' },
    ],
  });
  assert.equal(build({ expenses: [invoice] }, '2026-11').length, 0);
  const [event] = build({ expenses: [invoice] });
  assert.equal(event?.day, '2026-12-05');
  assert.equal(event?.detail, 'Fechou em 28/11/2026');
  assert.deepEqual(overdueInvoices([invoice], TODAY), []);
});

test('only unpaid invoices from earlier months are overdue', () => {
  const invoice = (id: string, end: string) =>
    expense({
      id,
      isInvoice: true,
      frequency: 'unica',
      billingPeriodEnd: end,
    });
  const events = overdueInvoices(
    [
      invoice('this-month', '2026-12-10'),
      invoice('nov', '2026-11-28'),
      invoice('oct', '2026-10-28'),
      expense({ id: 'monthly' }),
    ],
    TODAY,
  );
  assert.deepEqual(
    events.map((event) => event.id),
    ['invoice:oct', 'invoice:nov'],
  );
});

test('salary uses the rate of the month and honours receipts and holds', () => {
  const versions = [
    { month: '2026-01', amount: 4000, receiveDay: 5 },
    { month: '2027-01', amount: 5000, receiveDay: 7 },
  ];
  const salary = income({ salaryVersions: versions });
  assert.equal(build({ incomes: [salary] })[0]?.status, 'done');
  const [january] = build({ incomes: [salary] }, '2027-01');
  assert.equal(january?.day, '2027-01-07');
  assert.equal(january?.amount, 5000);
  assert.equal(january?.status, 'pending');
  assert.equal(january?.action, null);

  const [held] = build({
    incomes: [income({ salaryHolds: [{ month: MONTH }] })],
  });
  assert.equal(held?.status, 'pending');
  assert.equal(held?.action?.kind, 'receive');

  const [received] = build({
    incomes: [
      income({
        receipts: [
          {
            month: MONTH,
            amount: 4100,
            receivedAt: '2026-12-04T15:00:00.000Z',
          },
        ],
      }),
    ],
  });
  assert.equal(received?.day, '2026-12-05');
  assert.equal(received?.amount, 4100);
  assert.equal(received?.action, null);
});

test('a one-off income stays a forecast until it is confirmed', () => {
  const freelance = income({
    id: 'f',
    name: 'Freelance',
    amount: 850,
    type: 'freelance',
    frequency: 'unica',
    date: '2026-12-10',
  });
  const [planned] = build({ incomes: [freelance] });
  assert.equal(planned?.status, 'pending');
  assert.equal(planned?.note?.text, 'Aguardando confirmação');
  assert.equal(planned?.action?.kind, 'receive');

  const [confirmed] = build({
    incomes: [
      {
        ...freelance,
        receipts: [
          { month: MONTH, amount: 850, receivedAt: '2026-12-12T15:00:00.000Z' },
        ],
      },
    ],
  });
  assert.equal(confirmed?.day, '2026-12-12');
  assert.equal(confirmed?.status, 'done');
});

test('auto-debit forecasts stop at the goal, the target date and when paid', () => {
  const amounts = (target: PiggyBank) =>
    ['2026-12', '2027-01', '2027-02', '2027-03'].map(
      (month) => build({ piggyBanks: [target] }, month)[0]?.amount ?? 0,
    );
  assert.deepEqual(amounts(bank({})), [200, 200, 100, 0]);
  assert.deepEqual(
    amounts(bank({ autoDebitPaidThisMonth: true, remaining: 300 })),
    [0, 200, 100, 0],
  );
  assert.deepEqual(amounts(bank({ targetDate: '2027-01-15' })), [200, 0, 0, 0]);
  assert.deepEqual(amounts(bank({ autoDebit: false })), [0, 0, 0, 0]);
  assert.deepEqual(
    amounts(bank({ goalAmount: null, monthlyGoal: 0, remaining: 0 })),
    [0, 0, 0, 0],
  );
});

test('piggy and asset movements count once and only with a cash effect', () => {
  const trade = {
    id: 't1',
    asset: 'BTC' as const,
    type: 'BUY' as const,
    quantity: '0.01',
    cashAmountBrl: '300.00',
    feeAmountBrl: '0',
    feePercent: null,
    costBasisKnown: true,
    date: '2026-12-09T03:00:00.000Z',
    note: null,
    expenseId: 'x',
    entryId: null,
    createdAt: '2026-12-09T03:00:00.000Z',
  };
  const events = build({
    piggyMovements: [
      { type: 'deposit', amount: 50, date: '2026-12-01' },
      { type: 'withdraw', amount: 20, date: '2026-12-31' },
      { type: 'deposit', amount: 99, date: '2026-11-30' },
    ],
    assetTransactions: [trade, { ...trade, id: 't2', expenseId: null }],
  });
  assert.deepEqual(summarizeEvents(events), {
    income: 20,
    expense: 350,
    open: 0,
  });
});

test('cents add up without floating point drift', () => {
  const events = build({
    expenses: [0.1, 0.2, 0.7].map((amount, index) =>
      expense({ id: `e${index}`, amount }),
    ),
  });
  assert.equal(summarizeEvents(events).open, 1);
});

test('month grid starts on Sunday and only has whole weeks', () => {
  const december = monthGrid('2026-12');
  assert.equal(december.length, 35);
  assert.deepEqual(december.slice(0, 3), [null, null, '2026-12-01']);
  assert.equal(monthGrid('2026-02').length, 28);
  assert.equal(monthGrid('2027-01').length, 42);
});

test('relative day labels', () => {
  assert.equal(relativeDayLabel('2026-12-14', TODAY), 'Hoje');
  assert.equal(relativeDayLabel('2026-12-15', TODAY), 'Amanhã');
  assert.equal(relativeDayLabel('2026-12-20', TODAY), 'Faltam 6 dias');
  assert.equal(relativeDayLabel('2026-12-13', TODAY), 'Ontem');
  assert.equal(relativeDayLabel('2026-12-11', TODAY), 'Há 3 dias');
});
