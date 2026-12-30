import assert from 'node:assert/strict';
import test from 'node:test';

import {
  incomeContributionThisMonth,
  incomeForecastContributionThisMonth,
  isIncomeReceivedThisMonth,
} from '@/lib/income-schedule';
import { buildMonthlyHistory } from '@/lib/monthly-history';
import type { Income } from '@/types/finance';

const now = new Date('2026-10-20T12:00:00.000Z');

function oneOff(overrides: Partial<Income> = {}): Income {
  return {
    id: 'one-off',
    name: 'Freelance',
    amount: 900,
    type: 'freelance',
    frequency: 'unica',
    date: '2026-10-05',
    ...overrides,
  };
}

test('F09: planned one-off income is forecast but not realized cash without a receipt', () => {
  const pending = oneOff();
  assert.equal(incomeForecastContributionThisMonth(pending, now), 900);
  assert.equal(incomeContributionThisMonth(pending, now), 0);
  assert.equal(isIncomeReceivedThisMonth(pending, now), false);
  assert.equal(buildMonthlyHistory([], [pending], now, 1)[0]?.income, 0);
});

test('F09: receipt snapshots win over edited amounts and may occur outside planned month', () => {
  const received = oneOff({
    amount: 900,
    date: '2026-09-15',
    receipts: [
      { month: '2026-10', amount: 100, receivedAt: '2026-10-10T12:00:00.000Z' },
    ],
  });

  assert.equal(incomeForecastContributionThisMonth(received, now), 0);
  assert.equal(incomeContributionThisMonth(received, now), 100);
  assert.equal(isIncomeReceivedThisMonth(received, now), true);
  assert.equal(buildMonthlyHistory([], [received], now, 2).at(-1)?.income, 100);
});

test('F09: pending future receipts cannot affect current realized balance', () => {
  const future = oneOff({
    date: '2026-10-25',
    receipts: [
      { month: '2026-10', amount: 100, receivedAt: '2026-10-25T12:00:00.000Z' },
    ],
  });
  assert.equal(incomeContributionThisMonth(future, now), 0);
  assert.equal(incomeForecastContributionThisMonth(future, now), 900);
});

test('F09: a receipt near UTC midnight uses the São Paulo financial month', () => {
  const endOfSeptember = new Date('2026-10-01T02:45:00.000Z');
  const received = oneOff({
    date: '2026-10-01',
    receipts: [
      { month: '2026-09', amount: 125, receivedAt: '2026-10-01T02:30:00.000Z' },
    ],
  });

  assert.equal(incomeContributionThisMonth(received, endOfSeptember), 125);
  assert.equal(
    incomeForecastContributionThisMonth(received, endOfSeptember),
    0,
  );
  assert.equal(
    buildMonthlyHistory([], [received], endOfSeptember, 1)[0]?.income,
    125,
  );
});

test('F09: monthly recurring income keeps calendar-based behavior', () => {
  const salary: Income = {
    id: 'salary',
    name: 'Salário',
    amount: 3000,
    type: 'salario',
    frequency: 'mensal',
    receiveDay: 5,
    startsAt: '2026-01-05',
  };
  assert.equal(incomeContributionThisMonth(salary, now), 3000);
  assert.equal(
    incomeForecastContributionThisMonth({ ...salary, receiveDay: 25 }, now),
    3000,
  );
  assert.equal(
    incomeContributionThisMonth(
      {
        ...salary,
        receiptHoldForMonth: '2026-10',
      },
      now,
    ),
    0,
  );
});

test('confirmed salary uses receipt snapshot after salary amount changes or is zeroed', () => {
  const salary: Income = {
    id: 'salary-confirmed',
    name: 'Salário',
    amount: 4000,
    type: 'salario',
    frequency: 'mensal',
    receiveDay: 5,
    startsAt: '2026-01-05',
    receivedForMonth: '2026-10',
    receipts: [
      { month: '2026-10', amount: 3000, receivedAt: '2026-10-06T12:00:00.000Z' },
    ],
  };
  assert.equal(incomeContributionThisMonth(salary, now), 3000);
  assert.equal(incomeForecastContributionThisMonth(salary, now), 4000);
  assert.equal(
    incomeContributionThisMonth({ ...salary, amount: 0, endsAt: '2026-09-30' }, now),
    3000,
  );
});

test('salary receipt uses cash date and adds late prior-cycle receipt to current auto salary', () => {
  const salary: Income = {
    id: 'salary-late',
    name: 'Salário',
    amount: 4000,
    type: 'salario',
    frequency: 'mensal',
    receiveDay: 5,
    startsAt: '2026-01-05',
    receivedForMonth: '2026-09',
    receipts: [
      { month: '2026-09', amount: 3000, receivedAt: '2026-10-06T12:00:00.000Z' },
    ],
  };
  assert.equal(incomeContributionThisMonth(salary, now), 7000);
  const prepaid: Income = {
    ...salary,
    receivedForMonth: '2026-10',
    receipts: [
      { month: '2026-10', amount: 3000, receivedAt: '2026-09-25T12:00:00.000Z' },
    ],
  };
  assert.equal(incomeContributionThisMonth(prepaid, now), 0);
});

test('salary versions freeze previous forecasts and holds keep separate delayed cycles', () => {
  const salary: Income = {
    id: 'versioned-salary',
    name: 'Salário',
    type: 'salario',
    frequency: 'mensal',
    amount: 0,
    receiveDay: 5,
    startsAt: '2026-08-01',
    salaryVersions: [
      { month: '2026-08', amount: 3000, receiveDay: 5 },
      { month: '2026-10', amount: 4500, receiveDay: 8 },
      { month: '2026-11', amount: 0, receiveDay: 8 },
    ],
    salaryHolds: [{ month: '2026-09' }, { month: '2026-10' }],
  };
  const september = new Date('2026-09-20T12:00:00Z');
  const october = new Date('2026-10-20T12:00:00Z');
  const november = new Date('2026-11-20T12:00:00Z');
  assert.equal(incomeForecastContributionThisMonth(salary, september), 3000);
  assert.equal(incomeForecastContributionThisMonth(salary, october), 4500);
  assert.equal(incomeForecastContributionThisMonth(salary, november), 0);
  assert.equal(incomeContributionThisMonth(salary, september), 0);
  assert.equal(incomeContributionThisMonth(salary, october), 0);
  assert.equal(incomeContributionThisMonth(salary, november), 0);
  assert.equal(incomeContributionThisMonth({ ...salary, salaryHolds: [{ month: '2026-09' }] }, october), 4500);
});

test('weekly incomes follow their real dates and forecast the whole month', () => {
  const weekly: Income = {
    id: 'weekly',
    name: 'Aulas',
    amount: 200,
    type: 'freelance',
    frequency: 'semanal',
    receiveDay: 3,
    startsAt: '2026-12-03',
  };
  const now = new Date('2026-12-14T15:00:00.000Z');
  assert.equal(incomeContributionThisMonth(weekly, now), 400);
  assert.equal(incomeForecastContributionThisMonth(weekly, now), 1000);
});
