import assert from 'node:assert/strict';
import test from 'node:test';

import { installmentProgress } from '@/lib/installments';
import type { RecurringExpense } from '@/types/finance';

const now = new Date('2026-12-14T15:00:00.000Z');

function installment(patch: Partial<RecurringExpense> = {}): RecurringExpense {
  return {
    id: 'i1',
    name: 'Notebook',
    amount: 300,
    category: 'parcela',
    frequency: 'mensal',
    dueDay: 10,
    startsAt: '2026-10-10',
    endsAt: '2027-09-10',
    ...patch,
  };
}

test('counts paid installments, what is left and when the money is free', () => {
  assert.deepEqual(installmentProgress(installment(), now), {
    paid: 3,
    total: 12,
    remaining: 2700,
    lastMonth: '2027-09',
    freeFrom: '2027-10',
  });
});

test('the due day decides whether this month already counts', () => {
  const later = installment({
    dueDay: 20,
    startsAt: '2026-10-20',
    endsAt: '2027-09-20',
  });
  assert.equal(installmentProgress(later, now)?.paid, 2);
  assert.equal(
    installmentProgress(
      {
        ...later,
        payments: [
          { month: '2026-12', amount: 300, paidAt: '2026-12-02T15:00:00.000Z' },
        ],
      },
      now,
    )?.paid,
    3,
  );
});

test('an end date before the due day drops the last month', () => {
  const progress = installmentProgress(
    installment({ endsAt: '2027-09-05' }),
    now,
  );
  assert.equal(progress?.total, 11);
  assert.equal(progress?.lastMonth, '2027-08');
});

test('day 31 is clamped in short months', () => {
  const progress = installmentProgress(
    installment({ dueDay: 31, startsAt: '2026-12-31', endsAt: '2027-02-28' }),
    now,
  );
  assert.equal(progress?.total, 3);
  assert.equal(progress?.paid, 0);
});

test('finished, future and non-installment expenses', () => {
  const finished = installmentProgress(
    installment({ startsAt: '2026-01-10', endsAt: '2026-06-10' }),
    now,
  );
  assert.deepEqual(
    [finished?.paid, finished?.total, finished?.remaining],
    [6, 6, 0],
  );
  const future = installmentProgress(
    installment({ startsAt: '2027-02-10', endsAt: '2027-04-10' }),
    now,
  );
  assert.deepEqual([future?.paid, future?.total], [0, 3]);
  assert.equal(
    installmentProgress(installment({ endsAt: undefined }), now),
    null,
  );
  assert.equal(
    installmentProgress(installment({ category: 'assinatura' }), now),
    null,
  );
  assert.equal(
    installmentProgress(installment({ frequency: 'semanal' }), now),
    null,
  );
});

test('cents stay exact', () => {
  assert.equal(
    installmentProgress(installment({ amount: 189.9 }), now)?.remaining,
    1709.1,
  );
});
