import assert from 'node:assert/strict';
import test from 'node:test';

import { openInstallments } from '@/components/installments/open-installments';
import type { RecurringExpense } from '@/types/finance';

const now = new Date('2026-12-14T15:00:00.000Z');

function installment(patch: Partial<RecurringExpense>): RecurringExpense {
  return {
    id: 'notebook',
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

test('only purchases with installments ahead, the first to end first', () => {
  const list = openInstallments(
    [
      installment({}),
      installment({ id: 'fridge', endsAt: '2027-02-10' }),
      installment({ id: 'finished', endsAt: '2026-12-10' }),
      installment({ id: 'archived', archivedAt: '2026-12-01T12:00:00.000Z' }),
      installment({ id: 'no-end', endsAt: undefined }),
      installment({ id: 'subscription', category: 'assinatura' }),
    ],
    now,
  );
  assert.deepEqual(
    list.map(({ expense, progress }) => [
      expense.id,
      progress.paid,
      progress.total,
      progress.freeFrom,
    ]),
    [
      ['fridge', 3, 5, '2027-03'],
      ['notebook', 3, 12, '2027-10'],
    ],
  );
});
