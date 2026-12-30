import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCalendarEvents,
  type CalendarSource,
  invoiceDueOn,
  monthGrid,
  overdueInvoices,
  relativeDayLabel,
  summarizeEvents,
} from '@/lib/calendar-events';
import { addMonths } from '@/lib/dates';
import { dayInMonth, occurrencesInMonth } from '@/lib/schedule';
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
  assert.deepEqual(overdueInvoices([invoice], TODAY, []), []);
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
    [card({})],
  );
  assert.deepEqual(
    events.map((event) => event.id),
    ['invoice:oct', 'invoice:nov'],
  );
});

test('an invoice is due on the first due day after it closes', () => {
  assert.equal(invoiceDueOn('2026-12-18', 25), '2026-12-25');
  assert.equal(invoiceDueOn('2026-12-28', 5), '2027-01-05');
  // Same day is not "after": it only gets paid in the next month.
  assert.equal(invoiceDueOn('2026-12-10', 10), '2027-01-10');
  // Short months clamp both the closing and the due day.
  assert.equal(invoiceDueOn('2027-01-31', 31), '2027-02-28');
  assert.equal(invoiceDueOn('2027-02-28', 31), '2027-03-31');
  assert.equal(invoiceDueOn('2028-02-20', 30), '2028-02-29');
});

function closedInvoice(id: string, end: string, patch = {}) {
  return expense({
    id,
    name: 'Fatura do cartão Nubank',
    amount: 300,
    frequency: 'unica',
    cardId: 'c1',
    isInvoice: true,
    billingPeriodEnd: end,
    dueDay: undefined,
    startsAt: undefined,
    ...patch,
  });
}

test('with a due day the forecast sits on the day the invoice is paid', () => {
  const cards = [
    card({ committed: 638.4, dueDay: 25, lastInvoicedOn: '2026-11-18' }),
  ];
  const [event, ...rest] = build({ cards });
  assert.equal(rest.length, 0);
  assert.equal(event?.day, '2026-12-25');
  assert.equal(event?.amount, 638.4);
  assert.equal(event?.status, 'pending');
  assert.equal(event?.detail, 'Vence neste dia · fecha em 18/12');
  assert.equal(event?.action, null);
});

test('a forecast that closes this month and is due in the next moves there', () => {
  const source = {
    // Charged on day 10: one per cycle after the open one.
    expenses: [
      expense({ cardId: 'c1', dueDay: 10, startsAt: '2026-01-10', amount: 70 }),
    ],
    cards: [card({ closingDay: 28, dueDay: 5, committed: 40 })],
  };
  const invoices = (month: string) =>
    build(source, month)
      .filter((event) => event.id.startsWith('closing:'))
      .map((event) => [event.day, event.amount, event.detail]);
  assert.deepEqual(invoices('2026-12'), []);
  assert.deepEqual(invoices('2027-01'), [
    ['2027-01-05', 40, 'Vence neste dia · fecha em 28/12'],
  ]);
  assert.deepEqual(invoices('2027-02'), [
    ['2027-02-05', 70, 'Vence neste dia · fecha em 28/01'],
  ]);
});

test('a scheduled closing change never puts two invoices on one due day', () => {
  const source = {
    expenses: [
      expense({ cardId: 'c1', dueDay: 2, startsAt: '2026-01-02', amount: 70 }),
    ],
    cards: [
      card({ closingDay: 28, pendingClosingDay: 5, dueDay: 10, committed: 40 }),
    ],
  };
  const invoices = (month: string) =>
    build(source, month)
      .filter((event) => event.id.startsWith('closing:'))
      .map((event) => [event.day, event.amount]);
  assert.deepEqual(invoices('2027-01'), [['2027-01-10', 40]]);
  // The backend keeps the first adjusted cycle at 28 days or more.
  assert.deepEqual(invoices('2027-02'), [['2027-02-10', 140]]);
  assert.deepEqual(invoices('2027-03'), [['2027-03-10', 70]]);
});

test('a longer first cycle after a closing change keeps the month-end invoice', () => {
  const source = {
    expenses: [
      expense({ cardId: 'c1', dueDay: 15, startsAt: '2026-01-15', amount: 70 }),
    ],
    cards: [
      card({ closingDay: 1, pendingClosingDay: 30, dueDay: 8, committed: 40 }),
    ],
  };
  // Closes on 01/01 and, 29 days later, on 30/01.
  assert.deepEqual(
    ['2027-01', '2027-02', '2027-03'].map((month) =>
      build(source, month)
        .filter((event) => event.id.startsWith('closing:'))
        .map((event) => [event.id, event.day, event.amount]),
    ),
    [
      [['closing:c1:2027-01-01', '2027-01-08', 40]],
      [['closing:c1:2027-01-30', '2027-02-08', 70]],
      [['closing:c1:2027-02-28', '2027-03-08', 70]],
    ],
  );
});

test('a closing day that just changed forecasts no cycle under 28 days', () => {
  // Closed on 10/12 with the old day; the new day 17 only counts from 07/01.
  const source = {
    expenses: [closedInvoice('inv', '2026-12-10')],
    cards: [
      card({
        closingDay: 17,
        dueDay: 28,
        committed: 40,
        lastInvoicedOn: '2026-12-10',
      }),
    ],
  };
  assert.deepEqual(
    build(source).map((event) => [event.id, event.day]),
    [['invoice:inv', '2026-12-28']],
  );
  assert.deepEqual(
    build(source, '2027-01').map((event) => [event.id, event.day]),
    [['closing:c1:2027-01-17', '2027-01-28']],
  );
});

test('without a due day a new closing day forecasts no short cycle either', () => {
  const source = {
    expenses: [closedInvoice('inv', '2026-12-10')],
    cards: [
      card({ closingDay: 17, committed: 40, lastInvoicedOn: '2026-12-10' }),
    ],
  };
  const days = (month: string) =>
    build(source, month).map((event) => [event.id, event.day]);
  assert.deepEqual(days('2026-12'), [['invoice:inv', '2026-12-10']]);
  assert.deepEqual(days('2027-01'), [['closing:c1:2027-01-17', '2027-01-17']]);
});

test('a card registered on its closing day closes only a month later', () => {
  const source = {
    cards: [
      card({
        closingDay: 14,
        committed: 500,
        createdAt: '2026-12-14T15:00:00.000Z',
      }),
    ],
  };
  assert.deepEqual(build(source), []);
  assert.deepEqual(
    build(source, '2027-01').map((event) => [event.day, event.amount]),
    [['2027-01-14', 500]],
  );
});

test('a salary filled in after the payday still counts in its first month', () => {
  const salary = income({
    type: 'salario',
    amount: 4200,
    receiveDay: 5,
    createdAt: '2026-12-10T15:00:00.000Z',
    salaryVersions: [{ month: '2026-12', amount: 4200, receiveDay: 5 }],
  });
  const days = (month: string) =>
    build({ incomes: [salary] }, month).map((event) => [
      event.day,
      event.amount,
      event.status,
    ]);
  assert.deepEqual(days('2026-12'), [['2026-12-05', 4200, 'done']]);
  assert.deepEqual(days('2026-11'), []);
  assert.deepEqual(days('2027-01'), [['2027-01-05', 4200, 'pending']]);
});

test('over 14 months every closing shows up exactly once', () => {
  const months = Array.from({ length: 14 }, (_, index) =>
    addMonths('2026-06', index),
  );
  const charges = [2, 9, 16, 23].map((dueDay) =>
    expense({ id: `e${dueDay}`, cardId: 'c1', dueDay, startsAt: '2026-01-02' }),
  );
  for (const closingDay of [1, 5, 14, 15, 28, 29, 30, 31]) {
    for (const dueDay of [undefined, 1, 5, 13, 14, 15, 28, 29, 30, 31]) {
      const closings = months.map((month) => dayInMonth(month, closingDay));
      const closed = closings.filter((day) => day < TODAY);
      const source = {
        expenses: [...charges, ...closed.map((day) => closedInvoice(day, day))],
        cards: [
          card({
            closingDay,
            dueDay,
            committed: 40,
            lastInvoicedOn: closed.at(-1),
          }),
        ],
      };
      const shown = [
        ...overdueInvoices(source.expenses, TODAY, source.cards),
        // Two extra months: the last closings are due later.
        ...Array.from({ length: 10 }, (_, index) => addMonths(MONTH, index))
          .flatMap((month) => build(source, month))
          .filter((event) => /^(invoice|closing):/.test(event.id)),
      ].map((event) => ({ closing: event.id.slice(-10), day: event.day }));

      const label = `closing ${closingDay}, due ${dueDay}`;
      assert.deepEqual(
        shown
          .map((event) => event.closing)
          .filter((closing) => closing <= closings.at(-1)!)
          .sort(),
        closings,
        label,
      );
      for (const { closing, day } of shown) {
        if (dueDay === undefined) assert.equal(day, closing, label);
        else {
          assert.ok(day > closing, label);
          assert.equal(day, dayInMonth(day.slice(0, 7), dueDay), label);
        }
      }
    }
  }
});

test('an unpaid invoice waits on its due day and says when it was missed', () => {
  const cards = [card({ closingDay: 28, dueDay: 20 })];
  const expenses = [closedInvoice('inv', '2026-11-28')];
  assert.deepEqual(build({ expenses, cards }, '2026-11'), []);

  const [ahead, ...rest] = build({ expenses, cards });
  assert.equal(rest.length, 0);
  assert.equal(ahead?.day, '2026-12-20');
  assert.equal(ahead?.detail, 'Fechou em 28/11/2026');
  assert.equal(ahead?.note?.text, 'Falta pagar');
  assert.equal(ahead?.action?.kind, 'pay');
  assert.deepEqual(overdueInvoices(expenses, TODAY, cards), []);

  const onDueDay = build({ expenses, cards }, MONTH, '2026-12-20');
  assert.equal(onDueDay[0]?.note?.text, 'Falta pagar');

  const late = build({ expenses, cards }, MONTH, '2026-12-21');
  assert.equal(late[0]?.day, '2026-12-20');
  assert.equal(late[0]?.note?.text, 'Venceu em 20/12; falta pagar');
  assert.equal(late[0]?.status, 'pending');
});

test('each unpaid invoice is either in the grid or in the overdue list', () => {
  const cards = [card({ closingDay: 28, dueDay: 5 })];
  const expenses = [
    closedInvoice('sep', '2026-09-28'),
    closedInvoice('oct', '2026-10-28'),
    closedInvoice('nov', '2026-11-28'),
  ];
  const overdue = overdueInvoices(expenses, TODAY, cards);
  assert.deepEqual(
    overdue.map((event) => [event.id, event.day, event.detail]),
    [
      [
        'invoice:sep',
        '2026-10-05',
        'Fechou em 28/09/2026, venceu em 05/10/2026',
      ],
      [
        'invoice:oct',
        '2026-11-05',
        'Fechou em 28/10/2026, venceu em 05/11/2026',
      ],
    ],
  );
  assert.deepEqual(
    build({ expenses, cards }).map((event) => [event.id, event.day]),
    [['invoice:nov', '2026-12-05']],
  );

  // Without the card (archived), the closing day is all there is to go by.
  const noCard = overdueInvoices(expenses, TODAY, []);
  assert.deepEqual(
    noCard.map((event) => event.id),
    ['invoice:sep', 'invoice:oct', 'invoice:nov'],
  );
  assert.equal(noCard[2]?.detail, 'Fechou em 28/11/2026');
  assert.deepEqual(build({ expenses }), []);
});

test('a paid invoice stays on the day it was paid, whatever the due day', () => {
  const cards = [card({ closingDay: 28, dueDay: 5 })];
  const paid = closedInvoice('inv', '2026-11-28', {
    payments: [
      { month: '2026-11', amount: 300, paidAt: '2026-12-02T15:00:00.000Z' },
    ],
  });
  const events = build({ expenses: [paid], cards });
  assert.deepEqual(
    events.map((event) => [event.day, event.status, event.note?.text]),
    [['2026-12-02', 'done', 'Paga neste dia']],
  );
  assert.deepEqual(overdueInvoices([paid], TODAY, cards), []);
});

test('a closed cycle and the open one are due once each', () => {
  const events = build({
    expenses: [closedInvoice('inv', '2026-12-10')],
    cards: [
      card({
        closingDay: 10,
        dueDay: 17,
        committed: 40,
        lastInvoicedOn: '2026-12-10',
      }),
    ],
  });
  assert.deepEqual(
    events.map((event) => [event.id, event.day]),
    [['invoice:inv', '2026-12-17']],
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

test('auto-debit forecasts stop at the goal and when paid', () => {
  const amounts = (target: PiggyBank) =>
    ['2026-12', '2027-01', '2027-02', '2027-03'].map(
      (month) => build({ piggyBanks: [target] }, month)[0]?.amount ?? 0,
    );
  assert.deepEqual(amounts(bank({})), [200, 200, 100, 0]);
  assert.deepEqual(
    amounts(bank({ autoDebitPaidThisMonth: true, remaining: 300 })),
    [0, 200, 100, 0],
  );
  // The backend does not stop at the target date: only the goal ends it.
  assert.deepEqual(
    amounts(bank({ targetDate: '2027-01-15' })),
    [200, 200, 100, 0],
  );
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
