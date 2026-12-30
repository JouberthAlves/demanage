import { StatusNote } from '@/components/shared/schedule-form/status-note';
import { Button } from '@/components/ui/button';
import type { CalendarEvent, CalendarEventAction } from '@/lib/calendar-events';
import { expensePayState } from '@/lib/expense-pay-state';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';

import { EventMark } from './event-mark';

type EventRowProps = {
  event: CalendarEvent;
  now: Date;
  pending: boolean;
  onAction: (action: CalendarEventAction) => void;
};

function actionLabel(action: CalendarEventAction, now: Date) {
  return action.kind === 'receive'
    ? 'Já recebi'
    : expensePayState(action.expense, now, false).label;
}

/** One entry or payment, with the button that settles it when there is one. */
export function EventRow({ event, now, pending, onAction }: EventRowProps) {
  const { action } = event;
  const onInvoice = event.direction === 'out' && event.cash <= 0;
  return (
    <li className='flex gap-2.5 py-3'>
      <EventMark event={event} className='mt-[5px]' />
      <div className='min-w-0 flex-1 text-sm'>
        <div className='flex items-start justify-between gap-3'>
          <p className='min-w-0 font-medium [overflow-wrap:anywhere]'>
            {event.name}
          </p>
          <p
            className={cn(
              'shrink-0 font-semibold tabular-nums',
              onInvoice && 'font-normal text-muted-foreground',
            )}
          >
            {onInvoice ? '' : event.direction === 'in' ? '+\u00a0' : '−\u00a0'}
            {formatCurrency(event.amount)}
          </p>
        </div>
        <p className='text-xs text-muted-foreground [overflow-wrap:anywhere]'>
          {event.detail}
        </p>
        <StatusNote note={event.note} className='mt-0.5' />
        {action ? (
          <Button
            variant='outline'
            size='sm'
            className='mt-2.5 rounded-lg max-md:h-11 max-md:px-4'
            disabled={pending}
            aria-label={`${actionLabel(action, now)}: ${event.name}`}
            onClick={() => onAction(action)}
          >
            {actionLabel(action, now)}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
