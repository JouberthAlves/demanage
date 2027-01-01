import { useId } from 'react';

import { EventMark } from '@/components/calendar/event-mark';
import type { MonthKey } from '@/lib/dates';
import {
  type ExpenseMonthGroup,
  type ExpenseMonthRow,
  groupExpenseRows,
  type MonthFilter,
} from '@/lib/expense-month';
import { formatCurrency, formatCurrencyCompact } from '@/lib/format';
import type { RecurringExpense } from '@/types/finance';

import { ExpensePayButton } from './expense-pay-button';
import { expenseLineId } from './use-return-focus';

type ExpenseMonthListProps = {
  rows: ExpenseMonthRow[];
  month: MonthFilter;
  currentMonth: MonthKey;
  now: Date;
  pending: boolean;
  onPay: (expense: RecurringExpense) => void;
  onOpen: (expense: RecurringExpense) => void;
};

const GROUP_TITLES: Record<ExpenseMonthGroup, string> = {
  attention: 'Precisa de você',
  unrecorded: 'Sem registro de pagamento',
  upcoming: 'Próximas',
  settled: 'Já no saldo',
  invoiced: 'Já na fatura do cartão',
  ended: 'Encerradas',
};

function ExpenseLine({
  row,
  now,
  pending,
  onPay,
  onOpen,
}: {
  row: ExpenseMonthRow;
  now: Date;
  pending: boolean;
  onPay: () => void;
  onOpen: () => void;
}) {
  const { expense } = row;
  return (
    <li className='relative flex min-h-14 items-center gap-2.5'>
      {/* Stretched over the whole line; the pay button sits above it. */}
      <button
        type='button'
        id={expenseLineId(expense.id)}
        aria-haspopup='dialog'
        className='flex min-w-0 flex-1 items-center gap-3 self-stretch py-1.5 text-left outline-none after:absolute after:inset-y-0 after:-inset-x-2 after:rounded-lg after:transition-colors after:duration-100 focus-visible:after:ring-2 focus-visible:after:ring-foreground/60 active:after:bg-foreground/5 motion-reduce:after:transition-none'
        onClick={onOpen}
      >
        <EventMark event={{ ...row, direction: 'out' }} />
        <span className='min-w-0'>
          <span className='line-clamp-2 text-[15px] leading-5 [overflow-wrap:anywhere]'>
            {/* The row is narrow: "Fatura Inter" says the same. */}
            {expense.isInvoice
              ? expense.name.replace(/^Fatura do cartão /, 'Fatura ')
              : expense.name}
          </span>
          <span className='line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]'>
            {row.support}
          </span>
          <span className='sr-only'>, {formatCurrency(row.amount)}</span>
        </span>
      </button>
      <ExpensePayButton row={row} now={now} pending={pending} onPay={onPay} />
      <span
        aria-hidden
        className='shrink-0 text-right text-sm font-semibold tabular-nums'
      >
        {formatCurrencyCompact(row.amount)}
      </span>
    </li>
  );
}

/** List of the month on phones and tablets: what needs the owner first, one line each. */
export function ExpenseMonthList({
  rows,
  month,
  currentMonth,
  now,
  pending,
  onPay,
  onOpen,
}: ExpenseMonthListProps) {
  const id = useId();
  const nextMonth = /^\d/.test(month) && month > currentMonth;
  return (
    <div className='space-y-5 lg:hidden'>
      {groupExpenseRows(rows).map(({ group, rows: groupRows }) => (
        <section key={group} aria-labelledby={`${id}-${group}`}>
          <h2
            id={`${id}-${group}`}
            className='text-[13px] font-medium text-muted-foreground'
          >
            {nextMonth ? 'Previstas' : GROUP_TITLES[group]}
          </h2>
          <ul className='divide-y divide-border'>
            {groupRows.map((row) => (
              <ExpenseLine
                key={row.expense.id}
                row={row}
                now={now}
                pending={pending}
                onPay={() => onPay(row.expense)}
                onOpen={() => onOpen(row.expense)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
