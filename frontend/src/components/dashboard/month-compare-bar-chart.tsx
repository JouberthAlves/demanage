import { CalendarClock } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { formatCurrencyCompact } from '@/lib/format';
import type { MonthlySnapshot } from '@/types/finance';

/** Colour says what it is; filled or outlined says when. */
const INCOME_COLOR = '#34D399';
const EXPENSE_COLOR = '#FFB800';

export function MonthCompareBarChart({
  history,
  currentIncome,
  currentExpense,
}: {
  history: MonthlySnapshot[];
  /** Same figures as the month KPIs, so both parts of the page agree. */
  currentIncome: number;
  currentExpense: number;
}) {
  const previous = history[history.length - 2];

  if (!previous?.hasActivity) {
    return (
      <div className='flex min-h-44 flex-col items-center justify-center gap-3 px-6 text-center'>
        <div className='flex size-12 items-center justify-center rounded-2xl bg-neon-green/10'>
          <CalendarClock className='size-6 text-neon-green' />
        </div>
        <div className='space-y-1'>
          <p className='font-medium'>
            Ainda não há pagamentos ou recebimentos anteriores
          </p>
          <p className='text-sm text-muted-foreground'>
            A comparação aparece quando houver movimentações registradas em um
            mês anterior. Este mês: {formatCurrencyCompact(currentIncome)}{' '}
            recebidos · {formatCurrencyCompact(currentExpense)} pagos.
          </p>
        </div>
      </div>
    );
  }

  const data = [
    {
      name: 'Entradas',
      color: INCOME_COLOR,
      atual: currentIncome,
      anterior: previous.income,
    },
    {
      name: 'Saídas',
      color: EXPENSE_COLOR,
      atual: currentExpense,
      anterior: previous.expense,
    },
  ];

  return (
    <div className='flex h-44 w-full flex-col gap-3 lg:h-64'>
      <ResponsiveContainer width='100%' height='100%'>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke='rgba(255,255,255,0.06)' vertical={false} />
          <XAxis
            dataKey='name'
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#a3a3a3', fontSize: 12 }}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#a3a3a3', fontSize: 12 }}
            tickFormatter={(value) =>
              new Intl.NumberFormat('pt-BR', {
                notation: 'compact',
                compactDisplay: 'short',
              }).format(Number(value))
            }
          />
          <Tooltip
            cursor={false}
            contentStyle={{
              background: '#111',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 12,
            }}
            formatter={(value) => formatCurrencyCompact(Number(value))}
          />
          <Bar dataKey='anterior' name='Mês passado' radius={[6, 6, 0, 0]}>
            {data.map((item) => (
              <Cell
                key={item.name}
                fill={item.color}
                fillOpacity={0.12}
                stroke={item.color}
                strokeWidth={1.5}
              />
            ))}
          </Bar>
          <Bar dataKey='atual' name='Este mês' radius={[6, 6, 0, 0]}>
            {data.map((item) => (
              <Cell key={item.name} fill={item.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <ul className='flex justify-center gap-5 text-xs text-muted-foreground'>
        <li className='flex items-center gap-1.5'>
          <span className='size-2.5 rounded-sm border border-foreground' />
          Mês passado
        </li>
        <li className='flex items-center gap-1.5'>
          <span className='size-2.5 rounded-sm bg-foreground' />
          Este mês
        </li>
      </ul>
    </div>
  );
}
