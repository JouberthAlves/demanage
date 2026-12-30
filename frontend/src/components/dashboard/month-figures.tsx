import { formatCurrencyCompact } from '@/lib/format';
import { cn } from '@/lib/utils';

type MonthFiguresProps = {
  income: number;
  expenses: number;
  piggyTotal: number;
  averageExpense: number;
};

/** The numbers of the month in one line, without boxes. */
export function MonthFigures({
  income,
  expenses,
  piggyTotal,
  averageExpense,
}: MonthFiguresProps) {
  const figures = [
    { label: 'Entradas deste mês', value: income, mark: 'bg-neon-green' },
    { label: 'Saídas deste mês', value: expenses, mark: 'bg-neon-amber' },
    { label: 'Total no cofre', value: piggyTotal, mark: null },
    { label: 'Gasto médio mensal', value: averageExpense, mark: null },
  ];
  return (
    <dl className='grid grid-cols-2 gap-x-4 gap-y-4 px-1 sm:grid-cols-4'>
      {figures.map((figure) => (
        <div key={figure.label} className='min-w-0'>
          <dt className='flex items-center gap-1.5 text-xs text-muted-foreground'>
            {figure.mark ? (
              <span
                aria-hidden
                className={cn('size-2 shrink-0 rounded-full', figure.mark)}
              />
            ) : null}
            {figure.label}
          </dt>
          <dd className='mt-1 truncate font-semibold tabular-nums sm:text-xl'>
            {formatCurrencyCompact(figure.value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
