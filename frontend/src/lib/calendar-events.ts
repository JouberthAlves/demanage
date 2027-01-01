import {
  EXPENSE_FREQUENCY_LABELS,
  INCOME_FREQUENCY_LABELS,
} from '@/data/labels';
import {
  addDays,
  addMonths,
  type DayKey,
  dayKeyOf,
  daysInMonth,
  instantForDayKey,
  type MonthKey,
  parseDayKey,
  parseMonthKey,
} from '@/lib/dates';
import type { StatusNote } from '@/lib/expense-pay-state';
import { canConfirmExpensePayment } from '@/lib/expense-schedule';
import {
  expenseCashAmount,
  formatExpensePaymentLabel,
} from '@/lib/expense-splits';
import {
  isSalaryWaitingForConfirmation,
  salaryRateInMonth,
} from '@/lib/income-schedule';
import { fromCents, toCents } from '@/lib/money';
import type { PiggyCashMovement } from '@/lib/piggy-api';
import {
  dayInMonth,
  daysBetween,
  lastDayOfMonth,
  occurrencesInMonth,
  type RecurringSchedule,
} from '@/lib/schedule';
import { formatDayKeyBr } from '@/lib/schedule-labels';
import type {
  Card,
  Income,
  PiggyBank,
  RecurringExpense,
} from '@/types/finance';
import type { AssetTransaction } from '@/types/patrimony';

/**
 * - done: already in the balance (confirmed, or debited by the schedule rules)
 * - pending: still ahead, or waiting for the owner to confirm it
 * - unrecorded: a past month's schedule without any payment/receipt record
 */
export type CalendarEventStatus = 'done' | 'pending' | 'unrecorded';

export type CalendarEventAction =
  | { kind: 'pay'; expense: RecurringExpense }
  | { kind: 'receive'; income: Income };

export type CalendarEvent = {
  id: string;
  day: DayKey;
  name: string;
  direction: 'in' | 'out';
  /** Full value of this occurrence, as shown to the user. */
  amount: number;
  /**
   * Part that moves the cash balance by itself. A card share is 0 here: it
   * leaves the balance through the card's invoice, which is its own event.
   */
  cash: number;
  status: CalendarEventStatus;
  detail: string;
  note: StatusNote | null;
  action: CalendarEventAction | null;
};

export type CalendarSource = {
  expenses: RecurringExpense[];
  incomes: Income[];
  cards: Card[];
  piggyBanks: PiggyBank[];
  piggyMovements: PiggyCashMovement[];
  assetTransactions: AssetTransaction[];
};

export type CalendarSummary = {
  income: number;
  expense: number;
  /** Outflow still to be paid (or, in past months, without a record). */
  open: number;
};

const NO_PAYMENT_RECORD: StatusNote = {
  tone: 'warn',
  text: 'Sem registro de pagamento',
};
const NO_RECEIPT_RECORD: StatusNote = {
  tone: 'warn',
  text: 'Sem registro de recebimento',
};
const ON_INVOICE: StatusNote = {
  tone: 'muted',
  text: 'Entra na fatura do cartão',
};

function positive(value: number | string) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

/** API dates come as civil YYYY-MM-DD keys or as full ISO timestamps. */
function civilDay(value: string | null | undefined): DayKey | null {
  if (!value) return null;
  return value.length === 10 ? value : dayKeyOf(value);
}

function expenseSchedule(expense: RecurringExpense): RecurringSchedule {
  return { ...expense, dayOfMonth: expense.dueDay };
}

/** Status of a scheduled day that has no payment / receipt record. */
function scheduleStatus(day: DayKey, today: DayKey): CalendarEventStatus {
  if (day > today) return 'pending';
  return day.slice(0, 7) === today.slice(0, 7) ? 'done' : 'unrecorded';
}

/** "2026-12-05" -> "05/12" */
function shortDay(day: DayKey) {
  return `${day.slice(8)}/${day.slice(5, 7)}`;
}

/** Day a card invoice is paid: the first `dueDay` after it closes. */
export function invoiceDueOn(closedOn: DayKey, dueDay: number): DayKey {
  const month = closedOn.slice(0, 7);
  const sameMonth = dayInMonth(month, dueDay);
  return sameMonth > closedOn
    ? sameMonth
    : dayInMonth(addMonths(month, 1), dueDay);
}

/**
 * When a closed invoice closed and is due. `dueOn` is null when the card has
 * no due day or is gone (archived): only the closing day is known then.
 */
export function invoiceDays(expense: RecurringExpense, cards: Card[]) {
  const closedOn =
    expense.billingPeriodEnd?.slice(0, 10) ?? expense.registeredAt;
  const dueDay = cards.find((card) => card.id === expense.cardId)?.dueDay;
  return {
    closedOn,
    dueOn: closedOn && dueDay ? invoiceDueOn(closedOn, dueDay) : null,
  };
}

export function invoiceEvents(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
): CalendarEvent[] {
  const { closedOn, dueOn } = invoiceDays(expense, cards);
  const base = {
    name: expense.name,
    direction: 'out' as const,
    detail: closedOn ? `Fechou em ${formatDayKeyBr(closedOn)}` : 'Fatura',
  };

  const payments = expense.payments ?? [];
  if (payments.length > 0) {
    return payments.flatMap((payment) => {
      const day = dayKeyOf(payment.paidAt);
      const amount = positive(payment.amount);
      if (!day || day.slice(0, 7) !== month || amount === 0) return [];
      return [
        {
          ...base,
          id: `invoice:${expense.id}:${payment.month}`,
          day,
          amount,
          cash: amount,
          status: 'done' as const,
          note: { tone: 'good' as const, text: 'Paga neste dia' },
          action: null,
        },
      ];
    });
  }

  const day = dueOn ?? closedOn;
  if (expense.archivedAt || day?.slice(0, 7) !== month) return [];
  return [
    {
      ...base,
      id: `invoice:${expense.id}`,
      day,
      amount: expense.amount,
      cash: expense.amount,
      status: 'pending',
      note: {
        tone: 'warn',
        text:
          dueOn && dueOn < today
            ? `Venceu em ${shortDay(dueOn)}; falta pagar`
            : 'Falta pagar',
      },
      action: { kind: 'pay', expense },
    },
  ];
}

function oneOffExpenseEvents(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
): CalendarEvent[] {
  const day = expense.registeredAt?.slice(0, 10);
  if (!day || day.slice(0, 7) !== month) return [];
  const payments = expense.payments ?? [];
  // Rows without occurredAt only prove a registration, not a past payment.
  if (
    !expense.occurredAt &&
    payments.length === 0 &&
    month !== today.slice(0, 7)
  ) {
    return [];
  }
  const recorded = payments.reduce(
    (sum, item) => sum + positive(item.amount),
    0,
  );
  const cash = recorded || expenseCashAmount(expense);
  return [
    {
      id: `expense:${expense.id}`,
      day,
      name: expense.name,
      direction: 'out',
      amount: expense.amount,
      cash,
      status: day > today ? 'pending' : 'done',
      detail: paymentDetail(expense, cards),
      note: cash > 0 ? null : ON_INVOICE,
      action: null,
    },
  ];
}

/** "Mensal", "Semanal · Nubank" or "Única · PIX 50% · Nubank 50%". */
function paymentDetail(expense: RecurringExpense, cards: Card[]) {
  const method = formatExpensePaymentLabel(expense, cards);
  const frequency = EXPENSE_FREQUENCY_LABELS[expense.frequency];
  return method ? `${frequency} · ${method}` : frequency;
}

function recurringExpenseEvents(
  expense: RecurringExpense,
  month: MonthKey,
  today: DayKey,
  cards: Card[],
): CalendarEvent[] {
  const monthly = expense.frequency === 'mensal';
  const payment = monthly
    ? expense.payments?.find((item) => item.month === month)
    : undefined;
  const base = {
    name: expense.name,
    direction: 'out' as const,
    detail: paymentDetail(expense, cards),
  };

  const scheduledCash = expenseCashAmount(expense);

  // A settled cycle stays on its due day, with the amount saved at payment.
  if (payment) {
    const paidOn = dayKeyOf(payment.paidAt);
    const paid = positive(payment.amount);
    // PIX + card: only the PIX part was settled here, the rest is on the invoice.
    const cardPart = scheduledCash > 0 ? expense.amount - scheduledCash : 0;
    const day = expense.dueDay
      ? dayInMonth(month, expense.dueDay)
      : (paidOn ?? `${month}-01`);
    return [
      {
        ...base,
        id: `expense:${expense.id}:${day}`,
        day,
        amount: fromCents(toCents(paid) + toCents(cardPart)),
        cash: paid,
        status: 'done',
        note: {
          tone: 'good',
          text: paidOn
            ? `Pagamento confirmado em ${formatDayKeyBr(paidOn)}`
            : 'Pagamento confirmado',
        },
        action: null,
      },
    ];
  }
  if (expense.archivedAt) return [];

  const now = instantForDayKey(today);
  return occurrencesInMonth(expenseSchedule(expense), month).map((day) => {
    const event = {
      ...base,
      id: `expense:${expense.id}:${day}`,
      day,
      amount: expense.amount,
      cash: scheduledCash,
      action: null,
    };
    // Charged on the card: the invoice is what asks for a payment.
    if (scheduledCash <= 0) {
      return {
        ...event,
        cash: 0,
        status: day > today ? ('pending' as const) : ('done' as const),
        note: ON_INVOICE,
      };
    }
    if (monthly && expense.paidForMonth === month) {
      return {
        ...event,
        status: 'done' as const,
        note: { tone: 'good' as const, text: 'Pagamento confirmado' },
      };
    }
    const status = scheduleStatus(day, today);
    const payable =
      month === today.slice(0, 7) && canConfirmExpensePayment(expense, now);
    return {
      ...event,
      status,
      note: expenseScheduleNote(status, payable),
      action: payable ? { kind: 'pay' as const, expense } : null,
    };
  });
}

function expenseScheduleNote(
  status: CalendarEventStatus,
  payable: boolean,
): StatusNote | null {
  if (status === 'unrecorded') return NO_PAYMENT_RECORD;
  if (status === 'pending') return null;
  return payable
    ? { tone: 'warn', text: 'Já no saldo; confirme quando pagar' }
    : { tone: 'muted', text: 'Já no saldo' };
}

function oneOffIncomeEvents(
  income: Income,
  month: MonthKey,
  today: DayKey,
): CalendarEvent[] {
  const base = {
    name: income.name,
    direction: 'in' as const,
    detail: INCOME_FREQUENCY_LABELS.unica,
  };
  const receipts = income.receipts ?? [];
  if (receipts.length > 0) {
    return receipts.flatMap((receipt) => {
      const day = dayKeyOf(receipt.receivedAt);
      const amount = positive(receipt.amount);
      if (!day || day.slice(0, 7) !== month || amount === 0) return [];
      return [
        {
          ...base,
          id: `income:${income.id}:${receipt.month}`,
          day,
          amount,
          cash: amount,
          status: 'done' as const,
          note: { tone: 'good' as const, text: 'Recebimento confirmado' },
          action: null,
        },
      ];
    });
  }
  const day = income.date?.slice(0, 10);
  if (income.archivedAt || day?.slice(0, 7) !== month) return [];
  return [
    {
      ...base,
      id: `income:${income.id}`,
      day,
      amount: income.amount,
      cash: income.amount,
      status: 'pending',
      note:
        day <= today ? { tone: 'warn', text: 'Aguardando confirmação' } : null,
      action: { kind: 'receive', income },
    },
  ];
}

function recurringIncomeEvents(
  income: Income,
  month: MonthKey,
  today: DayKey,
): CalendarEvent[] {
  const salary = income.type === 'salario' && income.frequency === 'mensal';
  const monthInstant = instantForDayKey(lastDayOfMonth(month));
  const rate = salary
    ? salaryRateInMonth(income, monthInstant)
    : { amount: income.amount, receiveDay: income.receiveDay };
  const base = {
    name: income.name,
    direction: 'in' as const,
    detail: INCOME_FREQUENCY_LABELS[income.frequency],
  };

  const receipt =
    income.frequency === 'mensal'
      ? income.receipts?.find((item) => item.month === month)
      : undefined;
  if (receipt) {
    const receivedOn = dayKeyOf(receipt.receivedAt);
    const amount = positive(receipt.amount);
    const day = rate.receiveDay
      ? dayInMonth(month, rate.receiveDay)
      : (receivedOn ?? `${month}-01`);
    return [
      {
        ...base,
        id: `income:${income.id}:${day}`,
        day,
        amount,
        cash: amount,
        status: 'done',
        note: {
          tone: 'good',
          text: receivedOn
            ? `Recebimento confirmado em ${formatDayKeyBr(receivedOn)}`
            : 'Recebimento confirmado',
        },
        action: null,
      },
    ];
  }
  if (income.archivedAt || positive(rate.amount) === 0) return [];

  const currentMonth = month === today.slice(0, 7);
  const confirmed =
    salary && !income.receipts && income.receivedForMonth === month;
  const waiting =
    salary && isSalaryWaitingForConfirmation(income, monthInstant);

  // Same rule as the balance: the salary counts from its first month on, even
  // when the profile was filled in after the payday.
  const firstRate = salary
    ? income.salaryVersions?.map((version) => version.month).sort()[0]
    : undefined;
  return occurrencesInMonth(
    {
      ...income,
      startsAt: income.startsAt ?? (firstRate && `${firstRate}-01`),
      dayOfMonth: rate.receiveDay,
    },
    month,
  ).map((day) => {
    const status = confirmed
      ? 'done'
      : waiting
        ? 'pending'
        : scheduleStatus(day, today);
    return {
      ...base,
      id: `income:${income.id}:${day}`,
      day,
      amount: rate.amount,
      cash: rate.amount,
      status,
      note: incomeScheduleNote(status, { confirmed, waiting, salary }),
      action:
        salary && currentMonth && !confirmed
          ? { kind: 'receive' as const, income }
          : null,
    };
  });
}

function incomeScheduleNote(
  status: CalendarEventStatus,
  flags: { confirmed: boolean; waiting: boolean; salary: boolean },
): StatusNote | null {
  if (flags.confirmed) return { tone: 'good', text: 'Recebimento confirmado' };
  if (flags.waiting) {
    return { tone: 'warn', text: 'Aguardando confirmação manual' };
  }
  if (status === 'unrecorded') return NO_RECEIPT_RECORD;
  if (status === 'pending') return null;
  return flags.salary
    ? { tone: 'good', text: 'Recebido automaticamente' }
    : { tone: 'muted', text: 'Já no saldo' };
}

function cardShare(expense: RecurringExpense, cardId: string) {
  const shares = (expense.splits ?? []).filter(
    (split) => split.kind === 'card' && split.cardId === cardId,
  );
  if (shares.length > 0) {
    return shares.reduce((sum, split) => sum + split.amount, 0);
  }
  return expense.cardId === cardId ? expense.amount : 0;
}

/** Recurring charges of one card dated in (after, through]. */
function cardChargesBetween(
  expenses: RecurringExpense[],
  cardId: string,
  after: DayKey,
  through: DayKey,
) {
  let cents = 0;
  for (const expense of expenses) {
    if (expense.isInvoice || expense.archivedAt) continue;
    const share = toCents(cardShare(expense, cardId));
    if (share <= 0) continue;
    for (
      let month = after.slice(0, 7);
      month <= through.slice(0, 7);
      month = addMonths(month, 1)
    ) {
      cents +=
        share *
        occurrencesInMonth(expenseSchedule(expense), month).filter(
          (day) => day > after && day <= through,
        ).length;
    }
  }
  return fromCents(cents);
}

/**
 * No billing cycle is shorter than this: February sets it for a fixed closing
 * day and the backend enforces it after a closing-day change.
 */
const MIN_CYCLE_DAYS = 28;

/**
 * Invoices that have not closed yet, on the day they are paid (the closing day
 * when the card has no due day). The open cycle uses the amount computed by the
 * backend; later cycles add up the recurring charges already on file.
 */
function upcomingInvoiceEvents(
  card: Card,
  expenses: RecurringExpense[],
  month: MonthKey,
  today: DayKey,
): CalendarEvent[] {
  if (!card.closingDay || month < today.slice(0, 7)) return [];
  const last = lastDayOfMonth(month);
  const lastInvoiced = card.lastInvoicedOn?.slice(0, 10);
  // Without the minimum, a card whose closing day just changed would forecast
  // a cycle that never closes.
  // A card registered on its own closing day closes for the first time a month
  // later.
  const registeredOn = card.createdAt ? dayKeyOf(card.createdAt) : null;
  const earliestOpen = lastInvoiced
    ? addDays(lastInvoiced, MIN_CYCLE_DAYS)
    : registeredOn
      ? addDays(registeredOn, 1)
      : today;

  let cursor = today.slice(0, 7);
  let closing = dayInMonth(cursor, card.closingDay);
  while (closing < today || closing < earliestOpen) {
    cursor = addMonths(cursor, 1);
    closing = dayInMonth(cursor, card.closingDay);
  }

  const events: CalendarEvent[] = [];
  let previous: DayKey | null = null;
  while (closing <= last) {
    const day = card.dueDay ? invoiceDueOn(closing, card.dueDay) : closing;
    if (day.slice(0, 7) === month) {
      const amount =
        previous === null
          ? card.committed
          : cardChargesBetween(expenses, card.id, previous, closing);
      if (amount > 0) {
        events.push({
          id: `closing:${card.id}:${closing}`,
          day,
          name: `Fatura do cartão ${card.name}`,
          direction: 'out',
          amount,
          cash: amount,
          status: 'pending',
          detail: card.dueDay
            ? `Vence neste dia · fecha em ${shortDay(closing)}`
            : 'Fecha neste dia',
          note: { tone: 'muted', text: 'Valor previsto até o fechamento' },
          action: null,
        });
      }
    }
    // A requested closing-day change takes effect after the open cycle.
    const closingDay = card.pendingClosingDay ?? card.closingDay;
    const earliest = addDays(closing, MIN_CYCLE_DAYS);
    previous = closing;
    closing = dayInMonth(cursor, closingDay);
    while (closing < earliest) {
      cursor = addMonths(cursor, 1);
      closing = dayInMonth(cursor, closingDay);
    }
  }
  return events;
}

function monthsBetween(from: MonthKey, to: MonthKey) {
  const a = parseMonthKey(from)!;
  const b = parseMonthKey(to)!;
  return (b.year - a.year) * 12 + (b.month - a.month);
}

/** Next automatic deposits of a piggy bank, until its goal. */
function autoDebitEvents(
  bank: PiggyBank,
  month: MonthKey,
  today: DayKey,
): CalendarEvent[] {
  // The backend keeps debiting after the target date, until the goal is met.
  if (!bank.autoDebit || bank.archivedAt || bank.completedAt) return [];
  const currentMonth = today.slice(0, 7);
  const dueThisMonth =
    !bank.autoDebitPaidThisMonth &&
    dayInMonth(currentMonth, bank.autoDebitDay) >= today;
  const position = monthsBetween(currentMonth, month) - (dueThisMonth ? 0 : 1);
  if (position < 0) return [];

  const day = dayInMonth(month, bank.autoDebitDay);
  const monthly = toCents(bank.monthlyGoal);
  const cents = Math.min(monthly, toCents(bank.remaining) - monthly * position);
  if (monthly <= 0 || cents <= 0) return [];
  const amount = fromCents(cents);
  return [
    {
      id: `auto-debit:${bank.id}:${month}`,
      day,
      name: `Cofrinho ${bank.name}`,
      direction: 'out',
      amount,
      cash: amount,
      status: 'pending',
      detail: 'Débito automático',
      note: null,
      action: null,
    },
  ];
}

function piggyMovementEvents(
  movements: PiggyCashMovement[],
  month: MonthKey,
): CalendarEvent[] {
  return movements.flatMap((movement, index) => {
    const day = civilDay(movement.date);
    const amount = positive(movement.amount);
    if (!day || day.slice(0, 7) !== month || amount === 0) return [];
    const withdraw = movement.type === 'withdraw';
    return [
      {
        id: `piggy:${index}:${day}`,
        day,
        name: withdraw ? 'Resgate do cofrinho' : 'Depósito no cofrinho',
        direction: withdraw ? ('in' as const) : ('out' as const),
        amount,
        cash: amount,
        status: 'done' as const,
        detail: 'Cofrinho',
        note: null,
        action: null,
      },
    ];
  });
}

const ASSET_NAMES = { BTC: 'Bitcoin', USD: 'dólar' } as const;

/** Only trades with a cash ledger row moved the balance (see monthly-history). */
function assetEvents(
  transactions: AssetTransaction[],
  month: MonthKey,
): CalendarEvent[] {
  return transactions.flatMap((transaction) => {
    const buy = transaction.type === 'BUY' && Boolean(transaction.expenseId);
    const sell = transaction.type === 'SELL' && Boolean(transaction.entryId);
    const day = civilDay(transaction.date);
    const amount = positive(transaction.cashAmountBrl);
    if ((!buy && !sell) || !day || day.slice(0, 7) !== month || !amount) {
      return [];
    }
    return [
      {
        id: `asset:${transaction.id}`,
        day,
        name: `${buy ? 'Compra' : 'Venda'} de ${ASSET_NAMES[transaction.asset]}`,
        direction: buy ? ('out' as const) : ('in' as const),
        amount,
        cash: amount,
        status: 'done' as const,
        detail: 'Moedas',
        note: null,
        action: null,
      },
    ];
  });
}

/** Everything that enters or leaves in `month`, ordered by day. */
export function buildCalendarEvents(
  source: CalendarSource,
  month: MonthKey,
  today: DayKey,
): CalendarEvent[] {
  const { cards } = source;
  const events = [
    ...source.incomes.flatMap((income) =>
      income.frequency === 'unica'
        ? oneOffIncomeEvents(income, month, today)
        : recurringIncomeEvents(income, month, today),
    ),
    ...source.expenses.flatMap((expense) => {
      if (expense.isInvoice) return invoiceEvents(expense, month, today, cards);
      return expense.frequency === 'unica'
        ? oneOffExpenseEvents(expense, month, today, cards)
        : recurringExpenseEvents(expense, month, today, cards);
    }),
    ...cards.flatMap((card) =>
      upcomingInvoiceEvents(card, source.expenses, month, today),
    ),
    ...source.piggyBanks.flatMap((bank) => autoDebitEvents(bank, month, today)),
    ...piggyMovementEvents(source.piggyMovements, month),
    ...assetEvents(source.assetTransactions, month),
  ];

  return events.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      a.direction.localeCompare(b.direction) ||
      b.amount - a.amount ||
      a.name.localeCompare(b.name, 'pt-BR'),
  );
}

/**
 * Unpaid invoices whose day (due day, or closing day without one) is in an
 * earlier month. The others already have a day in the grid from now on.
 */
export function overdueInvoices(
  expenses: RecurringExpense[],
  today: DayKey,
  cards: Card[],
): CalendarEvent[] {
  const currentMonth = today.slice(0, 7);
  return expenses
    .filter((expense) => expense.isInvoice && !expense.payments?.length)
    .flatMap((expense) => {
      const { closedOn, dueOn } = invoiceDays(expense, cards);
      const month = (dueOn ?? closedOn)?.slice(0, 7);
      if (!month || month >= currentMonth) return [];
      return invoiceEvents(expense, month, today, cards).map((event) =>
        dueOn
          ? {
              ...event,
              detail: `${event.detail}, venceu em ${formatDayKeyBr(dueOn)}`,
            }
          : event,
      );
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

export function groupEventsByDay(events: CalendarEvent[]) {
  const byDay = new Map<DayKey, CalendarEvent[]>();
  for (const event of events) {
    const list = byDay.get(event.day);
    if (list) list.push(event);
    else byDay.set(event.day, [event]);
  }
  return byDay;
}

/**
 * Month totals. Past months (`recordedOnly`) add up only what really moved,
 * like the dashboard history; the rest of the outflow goes to `open`.
 */
export function summarizeEvents(
  events: CalendarEvent[],
  recordedOnly = false,
): CalendarSummary {
  let income = 0;
  let expense = 0;
  let open = 0;
  for (const event of events) {
    const cents = toCents(event.cash);
    if (event.direction === 'out' && event.status !== 'done') open += cents;
    if (recordedOnly && event.status !== 'done') continue;
    if (event.direction === 'in') income += cents;
    else expense += cents;
  }
  return {
    income: fromCents(income),
    expense: fromCents(expense),
    open: fromCents(open),
  };
}

/** "Hoje", "Amanhã", "Faltam 6 dias", "Ontem" or "Há 3 dias". */
export function relativeDayLabel(day: DayKey, today: DayKey) {
  const distance = daysBetween(today, day);
  if (distance === 0) return 'Hoje';
  if (distance === 1) return 'Amanhã';
  if (distance === -1) return 'Ontem';
  return distance > 0 ? `Faltam ${distance} dias` : `Há ${-distance} dias`;
}

/** Weeks (Sunday first) covering `month`; null outside the month. */
export function monthGrid(month: MonthKey): Array<DayKey | null> {
  const first = parseDayKey(`${month}-01`);
  if (!first) return [];
  const leading = new Date(
    Date.UTC(first.year, first.month - 1, 1),
  ).getUTCDay();
  const total = daysInMonth(first.year, first.month);
  const cells: Array<DayKey | null> = Array.from(
    { length: Math.ceil((leading + total) / 7) * 7 },
    (_, index) => {
      const day = index - leading + 1;
      return day >= 1 && day <= total ? dayInMonth(month, day) : null;
    },
  );
  return cells;
}
