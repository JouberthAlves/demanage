import type { DayKey } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { fromCents, toCents } from '@/lib/money';
import type { Runway } from '@/lib/runway';
import { cn } from '@/lib/utils';

import { runwaySentence } from './runway-text';

type BalanceHeroProps = {
  balance: number;
  /** Null while the sources of the path are not all available. */
  runway: Runway | null;
  today: DayKey;
};

/** The full amount always fits: long values step down in size. */
function balanceSize(length: number) {
  if (length <= 12) return 'text-[2.625rem] lg:text-7xl';
  if (length <= 15) return 'text-[2.125rem] sm:text-5xl lg:text-6xl';
  return 'text-2xl sm:text-4xl lg:text-5xl';
}

/** How much there is today and whether it lasts until the salary. */
export function BalanceHero({ balance, runway, today }: BalanceHeroProps) {
  // Float noise below one cent must not show up as "-R$ 0,00" in red.
  const amount = fromCents(toCents(balance)) || 0;
  const label = formatCurrency(amount);
  const sentence = runway ? runwaySentence(runway, today) : null;
  return (
    <section
      aria-labelledby='balance-title'
      className='grid gap-x-11 gap-y-3 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-end'
    >
      <div className='min-w-0'>
        <h2 id='balance-title' className='text-sm text-muted-foreground'>
          Você tem hoje
        </h2>
        <p
          className={cn(
            'mt-2 leading-none font-semibold tracking-[-0.035em] tabular-nums [overflow-wrap:anywhere]',
            balanceSize(label.length),
            amount < 0 && 'text-rose-400',
          )}
        >
          {label}
        </p>
      </div>
      {sentence ? (
        <p className='max-w-[60ch] text-[0.9375rem] leading-normal text-pretty text-muted-foreground lg:text-lg'>
          <strong className='font-semibold text-foreground'>
            {sentence.main}
          </strong>{' '}
          {sentence.rest}
        </p>
      ) : null}
    </section>
  );
}
