import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { CalendarSummary } from '@/lib/calendar-events';
import type { MonthKey } from '@/lib/dates';
import { formatCurrencyCompact } from '@/lib/format';
import { cn } from '@/lib/utils';

import { formatLongMonth } from './format-day';

type MonthToolbarProps = {
  month: MonthKey;
  currentMonth: MonthKey;
  summary: CalendarSummary | null;
  onPrevious: () => void;
  onNext: () => void;
  onToday: () => void;
};

/** Month navigation and the three totals of the month. */
export function MonthToolbar({
  month,
  currentMonth,
  summary,
  onPrevious,
  onNext,
  onToday,
}: MonthToolbarProps) {
  const past = month < currentMonth;
  const totals = [
    {
      label: past ? 'Entrou' : 'Entra no mês',
      value: summary?.income,
      className: 'text-neon-green',
    },
    {
      label: past ? 'Saiu' : 'Sai no mês',
      value: summary?.expense,
      className: 'text-neon-amber',
    },
    { label: past ? 'Sem registro' : 'Falta pagar', value: summary?.open },
  ];

  return (
    <div className='mb-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between'>
      <div className='flex items-center gap-1'>
        <Button
          variant='ghost'
          size='icon'
          className='-ml-2 rounded-lg max-md:size-11'
          aria-label='Mês anterior'
          onClick={onPrevious}
        >
          <ChevronLeft />
        </Button>
        <p
          aria-live='polite'
          className='min-w-0 flex-1 text-center text-[15px] font-semibold sm:text-base md:min-w-44 md:flex-none'
        >
          {formatLongMonth(month)}
        </p>
        <Button
          variant='ghost'
          size='icon'
          className='rounded-lg max-md:size-11'
          aria-label='Próximo mês'
          onClick={onNext}
        >
          <ChevronRight />
        </Button>
        <Button
          variant='outline'
          size='sm'
          className='rounded-lg max-md:h-11 md:ml-2'
          onClick={onToday}
        >
          Hoje
        </Button>
      </div>
      <dl className='grid grid-cols-[repeat(auto-fit,minmax(5.25rem,1fr))] gap-3 lg:flex lg:gap-7'>
        {totals.map((total) => (
          <div key={total.label} className='min-w-0'>
            <dt className='text-xs text-muted-foreground'>{total.label}</dt>
            <dd
              className={cn(
                'truncate text-sm font-semibold tabular-nums sm:text-lg',
                total.className,
              )}
            >
              {total.value === undefined
                ? '—'
                : formatCurrencyCompact(total.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
