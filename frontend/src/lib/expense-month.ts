import {
  buildCalendarEvents,
  type CalendarEventStatus,
  type CalendarSource,
  invoiceDays,
  invoiceEvents,
} from '@/lib/calendar-events';
import {
  addMonths,
  type DayKey,
  dayKeyOf,
  instantForDayKey,
  localDateFromDayKey,
  type MonthKey,
  monthKeyOf,
  parseMonthKey,
} from '@/lib/dates';
import { expenseStatusNote, type StatusNote } from '@/lib/expense-pay-state';
import {
  canConfirmExpensePayment,
  expenseContributionThisMonth,
} from '@/lib/expense-schedule';
import { expenseCashAmount } from '@/lib/expense-splits';
import { fromCents, toCents } from '@/lib/money';
import { occurrencesInMonth } from '@/lib/schedule';
import { formatDayKeyBr } from '@/lib/schedule-labels';
import type { Card, RecurringExpense } from '@/types/finance';

/** Month filter value that lists every expense. */
export const ALL_MONTHS = 'todos';

/** A month (YYYY-MM) or ALL_MONTHS. */
export type MonthFilter = MonthKey | typeof ALL_MONTHS;

/**
 * - attention: due and still waiting for the owner (this month only)
 * - unrecorded: another month's schedule without any payment record
 * - upcoming: still ahead
 * - settled: already in the balance
 * - invoiced: already charged on a card, which leaves through the invoice
 * - ended: recurring expense that no longer happens (all months only)
 */
export type ExpenseMonthGroup =
  'attention' | 'unrecorded' | 'upcoming' | 'settled' | 'invoiced' | 'ended';

export type ExpenseMonthRow = {
  expense: RecurringExpense;
  group: ExpenseMonthGroup;
  status: CalendarEventStatus;
  /** Day that orders the row inside its group. */
  day: DayKey | null;
  /** Value of one occurrence, as saved at payment when there is one. */
  amount: number;
  /** Part that leaves the cash balance; 0 when it is all on a card. */
  cash: number;
  /** "dia 20, no Nubank" */
  support: string;
  note: StatusNote | null;
  /** The row belongs to the current month. */
  current: boolean;
  /** Takes a payment now: this month's expenses and any invoice still due. */
  payable: boolean;
};

const NO_SOURCE: CalendarSource = {
  expenses: [],
  incomes: [],
  cards: [],
  piggyBanks: [],
  piggyMovements: [],
  assetTransactions: [],
};

const WEEKDAYS = [
  'domingos',
  'segundas',
  'terças',
  'quartas',
  'quintas',
  'sextas',
  'sábados',
];

function invoiceClosing(expense: RecurringExpense) {
  return expense.billingPeriodEnd?.slice(0, 10) ?? expense.registeredAt;
}

/** Real days of a recurring expense inside `month`. */
export function expenseOccurrences(expense: RecurringExpense, month: MonthKey) {
  return occurrencesInMonth({ ...expense, dayOfMonth: expense.dueDay }, month);
}

function belongsToMonth(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
) {
  const payments = expense.payments ?? [];
  // Archived expenses only keep what was already paid, as in the calendar.
  if (expense.archivedAt && payments.length === 0) return false;
  if (expense.isInvoice) {
    const { closedOn, dueOn } = invoiceDays(expense, cards);
    if (payments.length > 0) {
      return (
        closedOn?.slice(0, 7) === month ||
        payments.some((item) => monthKeyOf(item.paidAt) === month)
      );
    }
    // Same month as in the calendar: where it is due, or closed without a due
    // day. Once late it stays in the current month until someone pays it.
    const due = (dueOn ?? closedOn)?.slice(0, 7);
    if (!due) return false;
    return due === month || (month === today.slice(0, 7) && due < month);
  }
  if (expense.frequency === 'unica') {
    return expense.registeredAt?.slice(0, 7) === month;
  }
  return (
    payments.some((item) => item.month === month) ||
    (!expense.archivedAt && expenseOccurrences(expense, month).length > 0)
  );
}

export function expensesInMonth(
  expenses: RecurringExpense[],
  month: MonthKey,
  today: DayKey,
  cards: Card[],
) {
  return expenses.filter((expense) =>
    belongsToMonth(expense, month, today, cards),
  );
}

function firstMonth(expense: RecurringExpense): MonthKey | null {
  const start = expense.isInvoice
    ? invoiceClosing(expense)
    : expense.frequency === 'unica'
      ? expense.registeredAt
      : (expense.startsAt ??
        (expense.createdAt ? dayKeyOf(expense.createdAt) : null));
  const months = (expense.payments ?? []).map((item) => item.month);
  if (start) months.push(start.slice(0, 7));
  return months.sort()[0] ?? null;
}

/** Anything older is a typo in the year ("0202"), not a month to offer. */
const OLDEST_MONTH = '1970-01';

/** From next month back to the oldest month with an expense. */
export function expenseMonthOptions(
  expenses: RecurringExpense[],
  today: DayKey,
): MonthKey[] {
  const current = today.slice(0, 7);
  const oldest = expenses.reduce((min, expense) => {
    const month = firstMonth(expense);
    if (!month || !parseMonthKey(month) || month < OLDEST_MONTH) return min;
    return month < min ? month : min;
  }, current);
  const months: MonthKey[] = [];
  for (
    let month = addMonths(current, 1);
    month >= oldest;
    month = addMonths(month, -1)
  ) {
    months.push(month);
  }
  return months;
}

function eventsOf(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
) {
  // Straight from the invoice: the whole source would also forecast the cards.
  if (expense.isInvoice) return invoiceEvents(expense, month, today, cards);
  return buildCalendarEvents(
    { ...NO_SOURCE, expenses: [expense] },
    month,
    today,
  );
}

/**
 * What the expense takes from the cash balance in the filtered month: what
 * already left (current and past months) or what is planned (next month).
 */
export function expenseCashInMonth(
  expense: RecurringExpense,
  filter: MonthFilter,
  today: DayKey,
  cards: Card[],
) {
  const current = today.slice(0, 7);
  if (filter === ALL_MONTHS || filter === current) {
    return expenseContributionThisMonth(expense, instantForDayKey(today));
  }
  const cents = eventsOf(expense, filter, today, cards)
    .filter((event) => filter > current || event.status === 'done')
    .reduce((sum, event) => sum + toCents(event.cash), 0);
  return fromCents(cents);
}

/** "28/11", with the year only when it is not the current one. */
function shortDay(day: DayKey, today: DayKey) {
  const label = formatDayKeyBr(day) ?? '';
  return day.slice(0, 4) === today.slice(0, 4) ? label.slice(0, 5) : label;
}

/** "no Nubank", "PIX e Nubank" or null when it is all cash. */
function methodText(expense: RecurringExpense, cards: Card[]) {
  const cardName = (id?: string | null) =>
    cards.find((card) => card.id === id)?.name ?? 'Cartão';
  const splits = expense.splits ?? [];
  if (splits.length > 1) {
    return splits
      .map((split) =>
        split.kind === 'pix'
          ? 'PIX'
          : (split.cardName ?? cardName(split.cardId)),
      )
      .join(' e ');
  }
  const [only] = splits;
  if (only?.kind === 'pix') return null;
  if (only) return `no ${only.cardName ?? cardName(only.cardId)}`;
  return expense.cardId ? `no ${cardName(expense.cardId)}` : null;
}

/** "quintas" for a weekly expense that happens on `day`. */
export function weekdayPlural(day: DayKey) {
  return WEEKDAYS[localDateFromDayKey(day)?.getDay() ?? 0] ?? '';
}

function invoiceSupport(
  closedOn: DayKey | undefined,
  dueOn: DayKey | null,
  today: DayKey,
) {
  if (dueOn === today) return 'vence hoje';
  if (dueOn) {
    return `${dueOn < today ? 'venceu' : 'vence'} em ${shortDay(dueOn, today)}`;
  }
  return closedOn ? `fechou em ${shortDay(closedOn, today)}` : 'fatura';
}

function invoiceRow(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
): ExpenseMonthRow {
  const { closedOn, dueOn } = invoiceDays(expense, cards);
  const day = dueOn ?? closedOn ?? null;
  const payments = expense.payments ?? [];
  const paidOn = dayKeyOf(payments[payments.length - 1]?.paidAt ?? '');
  const current = month === today.slice(0, 7);
  if (payments.length > 0) {
    const cents = payments.reduce((sum, item) => sum + toCents(item.amount), 0);
    const amount = fromCents(cents);
    return {
      expense,
      group: 'settled',
      status: 'done',
      day: paidOn,
      amount,
      cash: amount,
      support: paidOn ? `paga em ${shortDay(paidOn, today)}` : 'paga',
      note: paidNote(paidOn),
      current,
      payable: false,
    };
  }
  // Closed already, but due only next month: it can be paid right away.
  const ahead = day !== null && day.slice(0, 7) > today.slice(0, 7);
  return {
    expense,
    group: ahead ? 'upcoming' : current ? 'attention' : 'unrecorded',
    status: 'pending',
    day,
    amount: expense.amount,
    cash: expense.amount,
    support: invoiceSupport(closedOn, dueOn, today),
    note: { tone: 'warn', text: 'Falta pagar' },
    current,
    payable: current || ahead,
  };
}

function paidNote(paidOn: DayKey | null): StatusNote {
  return {
    tone: 'good',
    text: paidOn ? `Pago em ${formatDayKeyBr(paidOn)}` : 'Pago',
  };
}

function groupFor(
  status: CalendarEventStatus,
  cash: number,
): ExpenseMonthGroup {
  if (status === 'pending') return 'upcoming';
  if (status === 'unrecorded') return 'unrecorded';
  return cash > 0 ? 'settled' : 'invoiced';
}

/** Note for months other than the current one. */
function otherMonthNote(
  group: ExpenseMonthGroup,
  day: DayKey | null,
): StatusNote {
  if (group === 'settled') return paidNote(day);
  if (group === 'invoiced') {
    return { tone: 'muted', text: 'Entrou na fatura do cartão' };
  }
  if (group === 'unrecorded') {
    return { tone: 'warn', text: 'Sem registro de pagamento' };
  }
  return {
    tone: 'muted',
    text: day ? `Previsto para ${formatDayKeyBr(day)}` : 'Previsto',
  };
}

function scheduledRow(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
  dayText: (day: DayKey) => string,
): ExpenseMonthRow {
  const now = instantForDayKey(today);
  const current = month === today.slice(0, 7);
  const events = eventsOf(expense, month, today, cards);
  const weekly = expense.frequency === 'semanal';
  const next = events.find((event) => event.status === 'pending');
  const event = next ?? events[events.length - 1];
  // A one-off of an old month may only prove its registration, not a payment.
  const day = event?.day ?? expense.registeredAt ?? null;
  const status = event?.status ?? 'unrecorded';
  const cash = event?.cash ?? expenseCashAmount(expense);
  const payable = current && canConfirmExpensePayment(expense, now);
  const due = payable && day !== null && day <= today;
  const group = due ? 'attention' : groupFor(status, cash);

  const payment =
    expense.frequency === 'mensal'
      ? expense.payments?.find((item) => item.month === month)
      : undefined;
  const paidOn = payment ? dayKeyOf(payment.paidAt) : null;

  let when = day ? dayText(day) : '';
  if (weekly && day) {
    when =
      next && current
        ? `${weekdayPlural(day)}, próxima ${dayText(day)}`
        : `${weekdayPlural(day)}, ${events.length} ${events.length === 1 ? 'vez' : 'vezes'} no mês`;
  } else if (due) {
    when = day === today ? 'vence hoje' : `venceu ${dayText(day)}`;
  } else if (paidOn) {
    when = `paga em ${shortDay(paidOn, today)}`;
  }

  return {
    expense,
    group,
    status,
    day: paidOn ?? day,
    amount: event?.amount ?? expense.amount,
    cash,
    support: [when, methodText(expense, cards)].filter(Boolean).join(', '),
    note: current
      ? expenseStatusNote(expense, now)
      : otherMonthNote(group, paidOn ?? day),
    current,
    payable,
  };
}

/** First day of a recurring expense after the current month, if any. */
function nextOccurrence(expense: RecurringExpense, today: DayKey) {
  const next = addMonths(today.slice(0, 7), 1);
  const start = expense.startsAt?.slice(0, 7) ?? next;
  const from = start > next ? start : next;
  // The first month may start after its due day: then it is the following one.
  return [from, addMonths(from, 1)].flatMap((month) =>
    expenseOccurrences(expense, month),
  )[0];
}

/** Recurring expense that does not happen in the current month. */
function idleRow(
  expense: RecurringExpense,
  today: DayKey,
  cards: Card[],
): ExpenseMonthRow {
  const next = nextOccurrence(expense, today);
  const ended = next === undefined;
  const day = next ?? expense.endsAt?.slice(0, 10) ?? null;
  const verb = !ended ? 'começa' : day && day >= today ? 'termina' : 'terminou';
  return {
    expense,
    group: ended ? 'ended' : 'upcoming',
    status: ended ? 'done' : 'pending',
    day,
    amount: expense.amount,
    cash: expenseCashAmount(expense),
    support: [
      day ? `${verb} em ${shortDay(day, today)}` : '',
      methodText(expense, cards),
    ]
      .filter(Boolean)
      .join(', '),
    note: day
      ? {
          tone: 'muted',
          text: `${verb[0]?.toUpperCase()}${verb.slice(1)} em ${formatDayKeyBr(day)}`,
        }
      : null,
    current: false,
    payable: false,
  };
}

function expenseRow(
  expense: RecurringExpense,
  filter: MonthFilter,
  today: DayKey,
  cards: Card[],
): ExpenseMonthRow {
  const currentMonth = today.slice(0, 7);
  const all = filter === ALL_MONTHS;
  const inCurrent = belongsToMonth(expense, currentMonth, today, cards);

  let month = all ? currentMonth : filter;
  if (all && !inCurrent) {
    if (!expense.isInvoice && expense.frequency !== 'unica') {
      return idleRow(expense, today, cards);
    }
    month = expense.registeredAt?.slice(0, 7) ?? currentMonth;
  }
  if (expense.isInvoice) return invoiceRow(expense, month, today, cards);
  return scheduledRow(expense, month, today, cards, (day) =>
    day.slice(0, 7) === (all ? currentMonth : filter)
      ? `dia ${Number(day.slice(8))}`
      : shortDay(day, today),
  );
}

/** One row per expense of the filtered month, in the order received. */
export function expenseMonthRows(
  expenses: RecurringExpense[],
  filter: MonthFilter,
  today: DayKey,
  cards: Card[],
): ExpenseMonthRow[] {
  const listed =
    filter === ALL_MONTHS
      ? expenses
      : expensesInMonth(expenses, filter, today, cards);
  return listed.map((expense) => expenseRow(expense, filter, today, cards));
}

const GROUP_ORDER: ExpenseMonthGroup[] = [
  'attention',
  'unrecorded',
  'upcoming',
  'settled',
  'invoiced',
  'ended',
];

/** Non-empty groups; what already happened goes from newest to oldest. */
export function groupExpenseRows(rows: ExpenseMonthRow[]) {
  return GROUP_ORDER.map((group) => {
    const newestFirst =
      group === 'settled' || group === 'invoiced' || group === 'ended';
    return {
      group,
      rows: rows
        .filter((row) => row.group === group)
        .sort(
          (a, b) =>
            (a.day ?? '').localeCompare(b.day ?? '') * (newestFirst ? -1 : 1) ||
            a.expense.name.localeCompare(b.expense.name, 'pt-BR'),
        ),
    };
  }).filter((entry) => entry.rows.length > 0);
}
