import { addMonths, type MonthKey, parseMonthKey, todayKey } from '@/lib/dates';
import { fromCents, toCents } from '@/lib/money';
import { dayInMonth } from '@/lib/schedule';
import type { RecurringExpense } from '@/types/finance';

export type InstallmentProgress = {
  paid: number;
  total: number;
  /** Value of the installments still ahead. */
  remaining: number;
  /** Month of the last installment. */
  lastMonth: MonthKey;
  /** First month without this installment. */
  freeFrom: MonthKey;
};

function monthIndex(month: MonthKey) {
  const parsed = parseMonthKey(month)!;
  return parsed.year * 12 + parsed.month;
}

/** Installments due from `first` through `day`, one per month. */
function countThrough(first: MonthKey, dueDay: number, day: string) {
  const month = day.slice(0, 7);
  const months = monthIndex(month) - monthIndex(first) + 1;
  return Math.max(0, dayInMonth(month, dueDay) <= day ? months : months - 1);
}

/**
 * "3 of 12" for an installment purchase, or null when the expense is not one
 * or has no end date to count towards.
 */
export function installmentProgress(
  expense: RecurringExpense,
  now: Date = new Date(),
): InstallmentProgress | null {
  if (
    expense.category !== 'parcela' ||
    expense.frequency !== 'mensal' ||
    expense.isInvoice ||
    !expense.dueDay ||
    !expense.startsAt ||
    !expense.endsAt
  ) {
    return null;
  }

  const first = expense.startsAt.slice(0, 7);
  const total = countThrough(
    first,
    expense.dueDay,
    expense.endsAt.slice(0, 10),
  );
  if (total < 1) return null;

  const today = todayKey(now);
  const month = today.slice(0, 7);
  const due = countThrough(first, expense.dueDay, today);
  // Paying this month's installment before its day already counts.
  const paidEarly =
    dayInMonth(month, expense.dueDay) > today &&
    month >= first &&
    (expense.payments ?? []).some((payment) => payment.month === month);
  const paid = Math.min(total, due + (paidEarly ? 1 : 0));
  const lastMonth = addMonths(first, total - 1);

  return {
    paid,
    total,
    remaining: fromCents(toCents(expense.amount) * (total - paid)),
    lastMonth,
    freeFrom: addMonths(lastMonth, 1),
  };
}
