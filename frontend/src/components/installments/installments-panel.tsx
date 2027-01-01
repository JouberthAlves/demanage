import { useState } from 'react';

import { formatLongMonth } from '@/components/calendar/format-day';
import { DashboardPanel } from '@/components/dashboard/dashboard-panel';
import { Button } from '@/components/ui/button';
import type { MonthKey } from '@/lib/dates';
import { formatCurrency, formatCurrencyCompact } from '@/lib/format';
import { fromCents, toCents } from '@/lib/money';
import type { RecurringExpense } from '@/types/finance';

import { InstallmentBar } from './installment-bar';
import { openInstallments } from './open-installments';

const VISIBLE_INSTALLMENTS = 3;

function monthName(month: MonthKey) {
  return formatLongMonth(month).toLowerCase();
}

type InstallmentsPanelProps = {
  expenses: RecurringExpense[];
  now: Date;
  className?: string;
};

/** When each installment purchase ends and how much money comes back. */
export function InstallmentsPanel({
  expenses,
  now,
  className,
}: InstallmentsPanelProps) {
  const [showAll, setShowAll] = useState(false);
  const installments = openInstallments(expenses, now);
  const last = installments[installments.length - 1];
  if (!last) return null;

  const hidden = installments.length - VISIBLE_INSTALLMENTS;
  const visible = showAll
    ? installments
    : installments.slice(0, VISIBLE_INSTALLMENTS);
  const monthly = fromCents(
    installments.reduce((sum, item) => sum + toCents(item.expense.amount), 0),
  );

  return (
    <DashboardPanel title='Parcelas' className={className}>
      <ul className='divide-y divide-border'>
        {visible.map(({ expense, progress }) => (
          <li key={expense.id} className='py-3 text-sm'>
            <div className='flex items-start justify-between gap-3 font-medium'>
              <p className='line-clamp-2 min-w-0 [overflow-wrap:anywhere]'>
                {expense.name}
              </p>
              <p className='shrink-0 text-right tabular-nums'>
                {formatCurrency(expense.amount)}{' '}
                <span className='inline-block'>por mês</span>
              </p>
            </div>
            <InstallmentBar progress={progress} className='my-2' />
            <p className='text-xs text-muted-foreground sm:text-sm'>
              <span className='font-medium text-foreground'>
                {progress.paid} de {progress.total} pagas.
              </span>{' '}
              Faltam {formatCurrency(progress.remaining)}, termina em{' '}
              {monthName(progress.lastMonth)}.
            </p>
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <Button
          variant='ghost'
          size='sm'
          className='-ml-2 px-2 max-md:h-11'
          aria-expanded={showAll}
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? 'Mostrar menos' : `Ver mais ${hidden}`}
        </Button>
      ) : null}
      <p className='flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-border pt-3 text-sm'>
        <span className='text-2xl font-semibold tracking-tight text-neon-green tabular-nums'>
          +&nbsp;{formatCurrencyCompact(monthly)}
        </span>
        <span>
          por mês a partir de {monthName(last.progress.freeFrom)}
          {installments.length > 1 ? ', quando todas acabarem' : ''}
        </span>
      </p>
    </DashboardPanel>
  );
}
