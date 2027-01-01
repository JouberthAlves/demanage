import {
  canConfirmExpensePayment,
  canPayExpenseEarly,
  isExpenseAutoDebitedThisMonth,
  isExpenseInvoicePaidThisMonth,
  isExpensePaidThisMonth,
  weeklyExpenseProgress,
} from '@/lib/expense-schedule';
import { expenseCashAmount } from '@/lib/expense-splits';
import type { RecurringExpense } from '@/types/finance';

export type ExpensePayState = { label: string; disabled: boolean };

export type StatusTone = 'good' | 'warn' | 'muted';
export type StatusNote = { tone: StatusTone; text: string };

/**
 * The app has two names for the payment button: "Já paguei" once the bill is
 * due, closed (invoice) or already in the balance, "Pagar agora" before that.
 */
export function payLabel(expense: RecurringExpense, now: Date) {
  return expense.isInvoice || isExpenseAutoDebitedThisMonth(expense, now)
    ? 'Já paguei'
    : 'Pagar agora';
}

/** Label and enabled state of the row's payment button. */
export function expensePayState(
  expense: RecurringExpense,
  now: Date,
  pending: boolean,
): ExpensePayState {
  if (expense.isInvoice) {
    return isExpenseInvoicePaidThisMonth(expense, now)
      ? { label: 'Pago', disabled: true }
      : { label: payLabel(expense, now), disabled: pending };
  }
  if (expense.frequency === 'unica') return { label: 'Pago', disabled: true };

  if (expenseCashAmount(expense) <= 0) {
    return { label: 'Via fatura', disabled: true };
  }
  // Weekly debits have no confirmation of their own: they enter by date.
  if (expense.frequency === 'semanal') {
    return { label: 'Automática', disabled: true };
  }
  if (isExpensePaidThisMonth(expense, now)) {
    return { label: 'Pago', disabled: true };
  }
  if (isExpenseAutoDebitedThisMonth(expense, now)) {
    return {
      label: payLabel(expense, now),
      disabled: pending || !canConfirmExpensePayment(expense, now),
    };
  }
  if (canPayExpenseEarly(expense, now)) {
    return { label: payLabel(expense, now), disabled: pending };
  }
  return { label: 'Aguardando', disabled: true };
}

/** Sub-line under the expense name; null for items without a cash payment. */
export function expenseStatusNote(
  expense: RecurringExpense,
  now: Date,
): StatusNote | null {
  const recurring = expense.frequency !== 'unica' && !expense.isInvoice;
  if (!recurring || expenseCashAmount(expense) <= 0) return null;

  if (expense.frequency === 'semanal') {
    const { reached, total } = weeklyExpenseProgress(expense, now);
    return {
      tone: 'muted',
      text:
        total === 0
          ? 'Nenhuma neste mês'
          : `${reached} de ${total} já no saldo neste mês`,
    };
  }
  if (isExpensePaidThisMonth(expense, now)) {
    return { tone: 'good', text: 'Pagamento confirmado' };
  }
  if (isExpenseAutoDebitedThisMonth(expense, now)) {
    return { tone: 'warn', text: 'Já no saldo; confirme quando pagar' };
  }
  return { tone: 'muted', text: `Aguardando dia ${expense.dueDay ?? '—'}` };
}
