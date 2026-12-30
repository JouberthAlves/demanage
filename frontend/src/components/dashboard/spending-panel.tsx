import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useFinancialNow } from '@/hooks/use-financial-now';
import {
  useAssetCashTransactions,
  useFinancialHistory,
} from '@/hooks/use-monthly-history';
import { usePiggyCashMovements } from '@/hooks/use-piggy-banks';
import { formatCurrency } from '@/lib/format';
import { toCents } from '@/lib/money';
import type { PiggyCashMovement } from '@/lib/piggy-api';
import { cn } from '@/lib/utils';
import type { RecurringExpense } from '@/types/finance';

import { DashboardPanel } from './dashboard-panel';
import { spendingByCategory } from './spending-by-category';

const VISIBLE_CATEGORIES = 5;
const NO_EXPENSES: RecurringExpense[] = [];
const NO_MOVEMENTS: PiggyCashMovement[] = [];

/** One bar for the whole month; each category opens its own items. */
export function SpendingPanel({ className }: { className?: string }) {
  const expenses = useFinancialHistory().data?.expenses ?? NO_EXPENSES;
  const piggyMovements = usePiggyCashMovements().data ?? NO_MOVEMENTS;
  const { transactions } = useAssetCashTransactions();
  const now = useFinancialNow();
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const { categories, total } = useMemo(
    () =>
      spendingByCategory({
        expenses,
        piggyMovements,
        assetTransactions: transactions,
        now,
      }),
    [expenses, piggyMovements, transactions, now],
  );
  const hidden = categories.length - VISIBLE_CATEGORIES;
  const visible = showAll
    ? categories
    : categories.slice(0, VISIBLE_CATEGORIES);

  return (
    <DashboardPanel
      title={`Para onde foi: ${formatCurrency(total)}`}
      className={className}
    >
      {categories.length === 0 ? (
        <p className='pt-3 text-sm'>Nada saiu do saldo neste mês ainda.</p>
      ) : (
        <>
          <div
            aria-hidden
            className='mt-3 mb-1.5 flex h-3 gap-0.5 overflow-hidden rounded-md'
          >
            {categories.map((category) => (
              <span
                key={category.key}
                className='min-w-0.5'
                style={{
                  // In cents: grow factors that add up to less than 1 (a total
                  // below R$ 1,00) would leave part of the bar empty.
                  flex: `${toCents(category.value)} 1 0`,
                  backgroundColor: category.color,
                }}
              />
            ))}
          </div>
          <ul>
            {visible.map((category) => {
              const expanded = open === category.key;
              const itemsId = `spending-${category.key}`;
              return (
                <li key={category.key}>
                  <button
                    type='button'
                    aria-expanded={expanded}
                    aria-controls={expanded ? itemsId : undefined}
                    onClick={() => setOpen(expanded ? null : category.key)}
                    className='-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-colors duration-150 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-foreground/60 active:bg-white/10 max-md:min-h-11 motion-reduce:transition-none'
                  >
                    <span
                      aria-hidden
                      className='size-2.5 shrink-0 rounded-[3px]'
                      style={{ backgroundColor: category.color }}
                    />
                    <span className='min-w-0 flex-1 truncate'>
                      {category.name}
                    </span>
                    <span className='font-medium tabular-nums'>
                      {formatCurrency(category.value)}
                    </span>
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        'size-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none',
                        expanded && 'rotate-180',
                      )}
                    />
                  </button>
                  {expanded ? (
                    <ul
                      id={itemsId}
                      className='space-y-1.5 pt-1 pr-6 pb-3 pl-[1.125rem] text-sm text-muted-foreground duration-200 animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none'
                    >
                      {category.items.map((item) => (
                        <li
                          key={item.id}
                          className='flex justify-between gap-3'
                        >
                          <span className='line-clamp-2 min-w-0 [overflow-wrap:anywhere]'>
                            {item.name}
                          </span>
                          <span className='shrink-0 tabular-nums'>
                            {formatCurrency(item.value)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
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
        </>
      )}
    </DashboardPanel>
  );
}
