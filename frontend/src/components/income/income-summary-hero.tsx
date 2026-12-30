import { SummaryFigures } from '@/components/shared/schedule-form/list-parts';

export function IncomeSummaryHero({
  total,
  filteredTotal,
}: {
  /** null while it is loading. */
  total: number | null;
  /** null when no search or type is active. */
  filteredTotal: number | null;
}) {
  return (
    <SummaryFigures
      figures={[
        {
          label: 'Já no saldo neste mês',
          value: total,
          className: 'text-neon-green',
        },
        ...(filteredTotal === null
          ? []
          : [
              {
                label: 'Resultado do filtro',
                hint: 'já no saldo',
                value: filteredTotal,
              },
            ]),
      ]}
    />
  );
}
