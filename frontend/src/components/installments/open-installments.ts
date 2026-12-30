import {
  type InstallmentProgress,
  installmentProgress,
} from '@/lib/installments';
import type { RecurringExpense } from '@/types/finance';

export type OpenInstallment = {
  expense: RecurringExpense;
  progress: InstallmentProgress;
};

/** Purchases with installments still ahead, the first to end first. */
export function openInstallments(
  expenses: RecurringExpense[],
  now: Date,
): OpenInstallment[] {
  return expenses
    .flatMap((expense) => {
      const progress = expense.archivedAt
        ? null
        : installmentProgress(expense, now);
      return progress && progress.paid < progress.total
        ? [{ expense, progress }]
        : [];
    })
    .sort((a, b) => a.progress.lastMonth.localeCompare(b.progress.lastMonth));
}
