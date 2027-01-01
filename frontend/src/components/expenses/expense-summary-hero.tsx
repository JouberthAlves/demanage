import {
  type SummaryFigure,
  SummaryFigures,
} from '@/components/shared/schedule-form/list-parts';
import { MONTH_LABELS } from '@/data/labels';
import type { MonthKey } from '@/lib/dates';
import { ALL_MONTHS, type MonthFilter } from '@/lib/expense-month';

type ExpenseSummaryHeroProps = {
  month: MonthFilter;
  currentMonth: MonthKey;
  total: number | null;
  /** Same figure as the calendar's "Falta pagar". */
  open: number | null;
  /** null when no search or category is active. */
  filteredTotal: number | null;
};

export function ExpenseSummaryHero({
  month,
  currentMonth,
  total,
  open,
  filteredTotal,
}: ExpenseSummaryHeroProps) {
  const past = month < currentMonth;
  const future = month !== ALL_MONTHS && month > currentMonth;
  // The totals always belong to one month; say which when listing them all.
  const suffix =
    month === ALL_MONTHS
      ? ` em ${MONTH_LABELS[Number(currentMonth.slice(5))]?.toLowerCase()}`
      : '';

  const figures: SummaryFigure[] = [
    {
      label: past
        ? 'Saiu no mês'
        : future
          ? 'Sai no mês'
          : `Já no saldo${suffix || ' neste mês'}`,
      value: total,
      desktopOnly: true,
      className: 'text-neon-amber',
    },
    { label: past ? 'Sem registro' : `Falta pagar${suffix}`, value: open },
  ];
  if (filteredTotal !== null) {
    figures.push({
      label: 'Resultado do filtro',
      hint: future ? 'previsto' : past ? 'já pago' : `já no saldo${suffix}`,
      value: filteredTotal,
    });
  }

  return <SummaryFigures figures={figures} />;
}
