import type { CalendarEventAction } from '@/lib/calendar-events';
import { payLabel } from '@/lib/expense-pay-state';

export function actionLabel(action: CalendarEventAction, now: Date) {
  return action.kind === 'receive'
    ? 'Já recebi'
    : payLabel(action.expense, now);
}
