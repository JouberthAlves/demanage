import { currentMonthKey, dayKeyOf, todayKey } from '@/lib/dates';
import { fromCents, toCents } from '@/lib/money';
import {
  isSameMonth,
  isWithinSchedule,
  occurrenceProgress,
  scheduledDayThisMonth,
} from '@/lib/schedule';
import type { Income } from '@/types/finance';

export { buildScheduleStartsAt } from '@/lib/schedule';

/** Month (São Paulo calendar) used for receivedForMonth / receiptHoldForMonth. */
export function incomeMonthKey(now: Date = new Date()) {
  return currentMonthKey(now);
}

/** Real weekly receipts of this month: how many already came, and the total. */
export function weeklyIncomeProgress(income: Income, now: Date = new Date()) {
  return occurrenceProgress({ ...income, dayOfMonth: income.receiveDay }, now);
}

function times(amount: number, count: number) {
  return fromCents(toCents(amount) * count);
}

/** The most recent salary rate at a particular civil month, not today's profile amount. */
export function salaryRateInMonth(income: Income, now: Date = new Date()) {
  const versions = income.salaryVersions;
  if (!versions?.length) {
    return { amount: income.amount, receiveDay: income.receiveDay ?? 1 };
  }
  const month = incomeMonthKey(now);
  const rate = [...versions]
    .filter((item) => item.month <= month)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
  return rate
    ? { amount: rate.amount, receiveDay: rate.receiveDay }
    : { amount: 0, receiveDay: income.receiveDay ?? 1 };
}

export function isSalaryWaitingForConfirmation(
  income: Income,
  now: Date = new Date(),
) {
  return (
    income.type === 'salario' &&
    income.frequency === 'mensal' &&
    (income.salaryHolds
      ? income.salaryHolds.some((hold) => hold.month === incomeMonthKey(now))
      : income.receiptHoldForMonth === incomeMonthKey(now))
  );
}

export function isSalaryManuallyReceived(
  income: Income,
  now: Date = new Date(),
) {
  return (
    income.type === 'salario' &&
    income.frequency === 'mensal' &&
    ((income.receipts?.some((receipt) => receipt.month === incomeMonthKey(now))) ??
      income.receivedForMonth === incomeMonthKey(now))
  );
}

/** Entrada entrou no saldo apenas pela agenda, sem override manual do salário. */
export function isIncomeAutoReceivedThisMonth(
  income: Income,
  now: Date = new Date(),
) {
  const today = todayKey(now);
  if (income.frequency === 'unica') {
    const date = income.date?.slice(0, 10);
    if (!date) return false;
    return isSameMonth(date, now) && today >= date;
  }
  if (income.frequency === 'semanal') {
    return weeklyIncomeProgress(income, now).reached > 0;
  }

  const rate = income.type === 'salario' && income.frequency === 'mensal'
    ? salaryRateInMonth(income, now)
    : { amount: income.amount, receiveDay: income.receiveDay ?? 1 };
  if (income.type === 'salario' && income.frequency === 'mensal' && rate.amount <= 0) return false;
  const receiveDay = scheduledDayThisMonth(rate.receiveDay, now);
  if (today < receiveDay) return false;
  return isWithinSchedule(receiveDay, income);
}

/** Entrada já entrou no saldo do mês corrente, incluindo confirmação manual do salário. */
export function isIncomeReceivedThisMonth(
  income: Income,
  now: Date = new Date(),
) {
  if (income.frequency === 'unica') {
    return incomeReceiptsInMonth(income, incomeMonthKey(now), now) > 0;
  }
  if (isSalaryManuallyReceived(income, now)) return true;
  if (isSalaryWaitingForConfirmation(income, now)) return false;
  return isIncomeAutoReceivedThisMonth(income, now);
}

/** Confirmed receipts use the real event date and the amount saved at confirmation. */
export function incomeReceiptsInMonth(
  income: Income,
  month: string,
  now: Date,
) {
  const today = todayKey(now);
  return (income.receipts ?? []).reduce((sum, receipt) => {
    const receivedDay = dayKeyOf(receipt.receivedAt);
    const amount = Number(receipt.amount);
    if (
      !receivedDay ||
      receivedDay > today ||
      receivedDay.slice(0, 7) !== month
    ) {
      return sum;
    }
    return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
  }, 0);
}

/** Forecast covers the full scheduled month, even before its day or receipt. */
export function incomeForecastContributionThisMonth(
  income: Income,
  now: Date = new Date(),
) {
  if (income.frequency === 'unica') {
    const date = income.date?.slice(0, 10);
    return date && isSameMonth(date, now) ? income.amount : 0;
  }
  if (income.frequency === 'semanal') {
    return times(income.amount, weeklyIncomeProgress(income, now).total);
  }
  const rate = income.type === 'salario' && income.frequency === 'mensal'
    ? salaryRateInMonth(income, now)
    : { amount: income.amount, receiveDay: income.receiveDay ?? 1 };
  const receiveDay = scheduledDayThisMonth(rate.receiveDay, now);
  if (!isWithinSchedule(receiveDay, income)) return 0;
  return rate.amount;
}

/** Current balance: one-off incomes require receipts; recurring incomes keep their schedule rules. */
export function incomeContributionThisMonth(
  income: Income,
  now: Date = new Date(),
) {
  if (income.frequency === 'unica') {
    return incomeReceiptsInMonth(income, incomeMonthKey(now), now);
  }
  if (income.type === 'salario' && income.frequency === 'mensal') {
    const month = incomeMonthKey(now);
    const receivedCash = incomeReceiptsInMonth(income, month, now);
    // A confirmed cycle has a frozen amount/date; later profile edits must
    // never replace it with the current salary or double-count the schedule.
    // Receipts of older cycles paid now remain additional cash this month.
    const currentCycleHasReceipt = (income.receipts ?? []).some(
      (receipt) => receipt.month === month,
    );
    const scheduledCash =
      !currentCycleHasReceipt && isIncomeReceivedThisMonth(income, now)
        ? salaryRateInMonth(income, now).amount
        : 0;
    return receivedCash + scheduledCash;
  }
  if (income.frequency === 'semanal') {
    return times(income.amount, weeklyIncomeProgress(income, now).reached);
  }
  if (!isIncomeReceivedThisMonth(income, now)) return 0;
  return income.amount;
}
