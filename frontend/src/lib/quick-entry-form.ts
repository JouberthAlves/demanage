import {
  emptyExpenseForm,
  type ExpenseFormState,
  NO_CARD,
} from '@/lib/expense-form';
import { formatBrlInputValue } from '@/lib/format';
import { emptyIncomeForm, type IncomeFormState } from '@/lib/income-form';
import { fromCents } from '@/lib/money';
import type { QuickEntry } from '@/lib/quick-entry';
import { lastDayOfMonth } from '@/lib/schedule';

/** Schedule inputs of the full forms; blank where the sentence has no answer. */
function scheduleInputs(entry: QuickEntry) {
  const recurring = entry.frequency !== 'unica';
  return {
    day:
      recurring && entry.dayOfMonth
        ? String(entry.dayOfMonth).padStart(2, '0')
        : '',
    month:
      recurring && entry.date ? String(Number(entry.date.slice(5, 7))) : null,
    endsAt: entry.endsOn ?? '',
  };
}

function amountInput(entry: QuickEntry) {
  return entry.amountCents == null
    ? ''
    : formatBrlInputValue(fromCents(entry.amountCents));
}

/** State of the full expense form, so both validate and save the same way. */
export function expenseFormFromQuickEntry(
  entry: QuickEntry,
  now: Date,
): ExpenseFormState {
  const base = emptyExpenseForm(now);
  const { day, month, endsAt } = scheduleInputs(entry);
  return {
    ...base,
    name: entry.name,
    amount: amountInput(entry),
    categoryKey: entry.typeKey,
    frequency: entry.frequency,
    // A card still to be chosen stays a card: the form asks which one.
    payMode: entry.payment === 'card' ? 'one_card' : 'none',
    cardId: entry.card?.id ?? NO_CARD,
    dueDay: day,
    dueMonth: month ?? base.dueMonth,
    endsAt,
    ...(entry.installments && endsAt
      ? { installments: entry.installments }
      : {}),
    occurredAt:
      entry.frequency === 'unica' ? (entry.date ?? '') : base.occurredAt,
  };
}

/** State of the full income form, so both validate and save the same way. */
export function incomeFormFromQuickEntry(
  entry: QuickEntry,
  now: Date,
): IncomeFormState {
  const base = emptyIncomeForm(now);
  const { day, month, endsAt } = scheduleInputs(entry);
  return {
    ...base,
    name: entry.name,
    amount: amountInput(entry),
    typeKey: entry.typeKey,
    frequency: entry.frequency,
    receiveDay: day,
    receiveMonth: month ?? base.receiveMonth,
    // Same last month, whatever day is picked in the form.
    endsAt: endsAt && lastDayOfMonth(endsAt.slice(0, 7)),
    ...(entry.installments && endsAt
      ? { installments: entry.installments }
      : {}),
    date: entry.frequency === 'unica' ? (entry.date ?? '') : base.date,
  };
}
