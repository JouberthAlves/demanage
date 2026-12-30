import assert from 'node:assert/strict';
import test from 'node:test';

import {
  billDayLabel,
  dayLabel,
  runwaySentence,
} from '@/components/dashboard/runway-text';
import type { CalendarSource } from '@/lib/calendar-events';
import { instantForDayKey } from '@/lib/dates';
import {
  financialExpenseThisMonth,
  financialIncomeThisMonth,
} from '@/lib/monthly-history';
import { buildRunway, nextPayday } from '@/lib/runway';
import type {
  Card,
  Income,
  PiggyBank,
  RecurringExpense,
} from '@/types/finance';

const TODAY = '2026-12-14';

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
    name: 'Academia',
    amount: 100,
    category: 'outro',
    frequency: 'mensal',
    dueDay: 20,
    startsAt: '2026-01-20',
    payments: [],
    ...patch,
  };
}

function salary(patch: Partial<Income> = {}): Income {
  return {
    id: 'salary',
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

function oneOff(patch: Partial<Income> = {}): Income {
  return {
    id: 'freela',
    name: 'Freelance',
    amount: 850,
    type: 'freelance',
    frequency: 'unica',
    date: '2026-12-20',
    receipts: [],
    ...patch,
  };
}

function invoice(patch: Partial<RecurringExpense> = {}): RecurringExpense {
  return {
    id: 'inv',
    name: 'Fatura do cartão Inter',
    amount: 212.3,
    category: 'outro',
    frequency: 'unica',
    isInvoice: true,
    cardId: 'c2',
    occurredAt: '2026-11-28T12:00:00.000Z',
    registeredAt: '2026-11-28',
    billingPeriodEnd: '2026-11-28',
    payments: [],
    ...patch,
  };
}

function card(patch: Partial<Card> = {}): Card {
  return {
    id: 'c1',
    name: 'Nubank',
    closingDay: 18,
    committed: 638.4,
    available: null,
    ...patch,
  };
}

function bank(patch: Partial<PiggyBank> = {}): PiggyBank {
  return {
    id: 'p1',
    name: 'Viagem',
    goalAmount: 2400,
    targetDate: '2027-06-30',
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
    balance: 1000,
    progress: 0.4,
    remaining: 1400,
    createdAt: '2026-01-02T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    ...patch,
  };
}

function build(patch: Partial<CalendarSource>, balance = 1000, today = TODAY) {
  return buildRunway({ balance, source: { ...EMPTY, ...patch }, today });
}

test('the whole path until the salary: every source, each one once', () => {
  const runway = build(
    {
      incomes: [salary(), oneOff()],
      expenses: [
        invoice(),
        expense({ amount: 109.9 }),
        expense({
          id: 'notebook',
          amount: 300,
          dueDay: 22,
          startsAt: '2026-01-22',
          splits: [
            { kind: 'pix', percent: 50, amount: 150 },
            { kind: 'card', cardId: 'c1', percent: 50, amount: 150 },
          ],
        }),
        expense({
          id: 'faxina',
          amount: 120,
          frequency: 'semanal',
          dueDay: 3,
          startsAt: '2026-12-03',
        }),
        // Only on the card: it leaves inside the invoice.
        expense({ id: 'netflix', dueDay: 15, cardId: 'c1' }),
      ],
      cards: [card()],
      piggyBanks: [bank()],
    },
    1249.55,
  );
  assert.equal(runway.payday, '2027-01-05');
  assert.equal(runway.endsOn, '2027-01-04');
  assert.equal(runway.points.length, 22);
  assert.equal(runway.outflow, 1670.6);
  assert.equal(runway.inflow, 850);
  assert.equal(runway.final, 428.95);
  // The late invoice already weighs today.
  assert.deepEqual(runway.points[0], { day: TODAY, balance: 1037.25 });
  assert.deepEqual(runway.lowest, { day: '2026-12-18', balance: 278.85 });
  assert.deepEqual(
    runway.bills.map((bill) => bill.day),
    [
      '2026-11-28',
      '2026-12-17',
      '2026-12-18',
      '2026-12-20',
      '2026-12-22',
      '2026-12-24',
      '2026-12-28',
      '2026-12-31',
    ],
  );
});

test('what is already in the balance is not counted again', () => {
  const settled = expense({
    id: 'paid-early',
    dueDay: 22,
    startsAt: '2026-01-22',
    paidForMonth: '2026-12',
    payments: [
      { month: '2026-12', amount: 100, paidAt: '2026-12-03T15:00:00.000Z' },
    ],
  });
  const debited = expense({
    id: 'debited',
    dueDay: 11,
    startsAt: '2026-01-11',
  });
  const incomes = [
    salary({ receiveDay: 5 }),
    oneOff({
      receipts: [
        { month: '2026-12', amount: 850, receivedAt: '2026-12-10T15:00:00Z' },
      ],
    }),
  ];
  const now = instantForDayKey(TODAY);
  assert.equal(financialExpenseThisMonth([settled, debited], now), 200);
  assert.equal(financialIncomeThisMonth(incomes, now), 5050);

  const runway = build({ incomes, expenses: [settled, debited] });
  assert.equal(runway.outflow, 0);
  assert.equal(runway.inflow, 0);
  assert.equal(runway.final, 1000);
  assert.deepEqual(runway.bills, []);
});

test('a balance built by the app moves only by the pending part each day', () => {
  // Walking the clock to the end of the path must land on the same balance.
  const expenses = [
    expense({ amount: 109.9 }),
    expense({
      id: 'faxina',
      amount: 120.1,
      frequency: 'semanal',
      dueDay: 3,
      startsAt: '2026-12-03',
    }),
  ];
  const balanceOn = (day: string) =>
    1000 - financialExpenseThisMonth(expenses, instantForDayKey(day));
  const runway = build({ expenses }, balanceOn(TODAY));
  assert.equal(runway.endsOn, '2026-12-31');
  for (const point of runway.points) {
    assert.equal(point.balance.toFixed(2), balanceOn(point.day).toFixed(2));
  }
});

test('the path crosses the month and repeats what repeats', () => {
  const runway = build(
    {
      incomes: [salary({ receiveDay: 10, startsAt: '2026-01-10' })],
      expenses: [expense({ dueDay: 7, startsAt: '2026-01-07' })],
    },
    1000,
    '2026-12-06',
  );
  // Salary on Dec 10: only the December rent is before it.
  assert.equal(runway.endsOn, '2026-12-09');
  assert.equal(runway.outflow, 100);

  const later = build(
    {
      incomes: [salary({ receiveDay: 10, startsAt: '2026-01-10' })],
      expenses: [expense({ dueDay: 7, startsAt: '2026-01-07' })],
    },
    1000,
    '2026-12-10',
  );
  assert.equal(later.payday, '2027-01-10');
  assert.deepEqual(
    later.bills.map((bill) => bill.day),
    ['2027-01-07'],
  );
});

test('bills on the salary day belong to the next path', () => {
  const runway = build({
    incomes: [salary()],
    expenses: [
      expense({ id: 'eve', dueDay: 4, startsAt: '2026-01-04' }),
      expense({ id: 'same-day', dueDay: 5, startsAt: '2026-01-05' }),
    ],
  });
  assert.deepEqual(
    runway.bills.map((bill) => bill.day),
    ['2027-01-04'],
  );
});

test('salary tomorrow leaves a path of one day', () => {
  const runway = build({
    incomes: [salary({ receiveDay: 15, startsAt: '2026-01-15' })],
  });
  assert.equal(runway.payday, '2026-12-15');
  assert.deepEqual(runway.points, [{ day: TODAY, balance: 1000 }]);
});

test('salary today or already confirmed ahead of its day looks for the next', () => {
  const today = salary({ receiveDay: 14, startsAt: '2026-01-14' });
  assert.equal(nextPayday([today], TODAY), '2027-01-14');
  const early = salary({
    receiveDay: 20,
    startsAt: '2026-01-20',
    receipts: [
      { month: '2026-12', amount: 4200, receivedAt: '2026-12-13T15:00:00Z' },
    ],
  });
  assert.equal(nextPayday([early], TODAY), '2027-01-20');
});

test('the nearest of two salaries wins, and other incomes are not salaries', () => {
  assert.equal(
    nextPayday(
      [
        salary(),
        salary({ id: 's2', receiveDay: 20, startsAt: '2026-01-20' }),
        oneOff({ date: '2026-12-16' }),
        salary({ id: 'rent', type: 'outro', receiveDay: 18 }),
      ],
      TODAY,
    ),
    '2026-12-20',
  );
});

test('without a salary in sight the path ends with the month', () => {
  assert.equal(build({}).payday, null);
  assert.equal(build({}).endsOn, '2026-12-31');
  // On the last day it goes through the next month, February included.
  assert.equal(build({}, 0, '2027-01-31').endsOn, '2027-02-28');
  assert.equal(
    build({ incomes: [salary({ startsAt: '2027-06-05' })] }).payday,
    null,
  );
  assert.equal(
    build({ incomes: [salary({ endsAt: '2026-12-10' })] }).payday,
    null,
  );
});

test('an income whose day passed without confirmation is uncertain', () => {
  assert.equal(build({ incomes: [oneOff({ date: '2026-12-10' })] }).inflow, 0);
  assert.equal(build({ incomes: [oneOff({ date: TODAY })] }).inflow, 0);
  assert.equal(build({ incomes: [oneOff()] }).inflow, 850);
  // A salary put on hold after its day is just as uncertain.
  const held = salary({ salaryHolds: [{ month: '2026-12' }] });
  assert.equal(build({ incomes: [held] }).inflow, 0);
  assert.equal(build({ incomes: [held] }).payday, '2027-01-05');
});

test('late invoices of this and older months weigh today, once each', () => {
  const runway = build({
    expenses: [
      invoice(),
      invoice({
        id: 'inv-dec',
        amount: 50.1,
        registeredAt: '2026-12-08',
        billingPeriodEnd: '2026-12-08',
      }),
      invoice({
        id: 'inv-paid',
        payments: [
          { month: '2026-11', amount: 80, paidAt: '2026-12-02T15:00:00.000Z' },
        ],
      }),
    ],
  });
  assert.equal(runway.outflow, 262.4);
  assert.equal(runway.points[0]?.balance, 737.6);
  assert.equal(runway.lowest.day, TODAY);
  assert.deepEqual(
    runway.bills.map((bill) => bill.id),
    ['invoice:inv', 'invoice:inv-dec'],
  );
});

test('cents add up exactly, even with a noisy balance', () => {
  const runway = build(
    {
      expenses: Array.from({ length: 10 }, (_, index) =>
        expense({ id: `e${index}`, amount: 0.1 }),
      ),
    },
    0.1 + 0.2,
  );
  assert.equal(runway.outflow, 1);
  assert.equal(runway.final, -0.7);
});

test('an empty account has a flat path', () => {
  const runway = build({}, 0);
  assert.equal(runway.points.length, 18);
  assert.ok(runway.points.every((point) => point.balance === 0));
  assert.deepEqual(runway.lowest, { day: TODAY, balance: 0 });
});

const clean = (text: string) => text.replace(/\s/g, ' ');

test('the sentence says what is left, what is missing and what still moves', () => {
  const say = (...args: Parameters<typeof build>) => {
    const { main, rest } = runwaySentence(build(...args), args[2] ?? TODAY);
    return clean(`${main} ${rest}`);
  };
  const incomes = [salary()];
  assert.equal(
    say({ incomes: [...incomes, oneOff()], expenses: [expense({})] }),
    'Até o salário do dia 5, sobram R$ 1.750,00. Ainda saem R$ 100,00 e entram R$ 850,00.',
  );
  assert.equal(
    say({ incomes, expenses: [expense({})] }, 40),
    'Até o salário do dia 5, faltam R$ 60,00. Ainda saem R$ 100,00.',
  );
  assert.equal(
    say({ incomes }),
    'Até o salário do dia 5, sobram R$ 1.000,00. Nada mais sai nem entra até lá.',
  );
  assert.equal(
    say({ incomes: [oneOff()] }),
    'Até o fim do mês, sobram R$ 1.850,00. Ainda entram R$ 850,00.',
  );
  assert.equal(
    say({}, 1000, '2026-12-31'),
    'Até o fim do mês que vem, sobram R$ 1.000,00. Nada mais sai nem entra até lá.',
  );
});

test('ending in the green does not hide a day in the red', () => {
  const runway = build(
    {
      incomes: [salary(), oneOff()],
      expenses: [expense({ dueDay: 18, startsAt: '2026-01-18' })],
    },
    40,
  );
  assert.equal(
    clean(runwaySentence(runway, TODAY).main),
    'Até o salário do dia 5, sobram R$ 790,00, mas no dia 18 faltam R$ 60,00.',
  );
  const late = build({ incomes: [oneOff()], expenses: [invoice()] }, 200);
  assert.equal(
    clean(runwaySentence(late, TODAY).main),
    'Até o fim do mês, sobram R$ 837,70, mas hoje faltam R$ 12,30.',
  );
});

test('a day number alone never points to the wrong month', () => {
  assert.equal(dayLabel('2027-01-05', TODAY), 'dia 5');
  assert.equal(dayLabel('2027-01-14', TODAY), 'dia 14 de janeiro');
  assert.equal(billDayLabel(TODAY, TODAY), 'hoje');
  assert.equal(billDayLabel('2026-12-15', TODAY), 'amanhã');
  assert.equal(billDayLabel('2026-12-17', TODAY), 'quinta');
  assert.equal(billDayLabel('2026-12-20', TODAY), 'domingo');
  assert.equal(billDayLabel('2027-01-07', TODAY), 'quinta, 7 de janeiro');
});
