import { Badge } from '@/components/ui/badge';
import { incomeTypeLabel, tagBadgeStyle } from '@/data/labels';
import { cn } from '@/lib/utils';
import type { Income } from '@/types/finance';

import { typeColors } from './type-colors';

export function IncomeTypeBadge({
  income,
  className,
}: {
  income: Income;
  className?: string;
}) {
  if (income.customTag) {
    return (
      <Badge
        variant='outline'
        title={income.customTag.name}
        className={cn('max-w-full min-w-0 shrink', className)}
        style={tagBadgeStyle(income.customTag.color)}
      >
        <span className='truncate'>{income.customTag.name}</span>
      </Badge>
    );
  }
  return (
    <Badge variant='outline' className={typeColors[income.type]}>
      {incomeTypeLabel(income)}
    </Badge>
  );
}
