import { Badge } from '@/components/ui/badge';
import { expenseTypeLabel, tagBadgeStyle } from '@/data/labels';
import { cn } from '@/lib/utils';
import type { RecurringExpense } from '@/types/finance';

import { categoryColors } from './category-colors';

export function ExpenseCategoryBadge({
  expense,
  className,
}: {
  expense: RecurringExpense;
  className?: string;
}) {
  if (expense.customTag) {
    return (
      <Badge
        variant='outline'
        title={expense.customTag.name}
        className={cn('max-w-full min-w-0 shrink', className)}
        style={tagBadgeStyle(expense.customTag.color)}
      >
        <span className='truncate'>{expense.customTag.name}</span>
      </Badge>
    );
  }
  return (
    <Badge variant='outline' className={categoryColors[expense.category]}>
      {expenseTypeLabel(expense)}
    </Badge>
  );
}
