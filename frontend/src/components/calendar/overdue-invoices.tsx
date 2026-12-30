import { Button } from '@/components/ui/button';
import type { CalendarEvent, CalendarEventAction } from '@/lib/calendar-events';
import { formatCurrency } from '@/lib/format';

import { EventMark } from './event-mark';

type OverdueInvoicesProps = {
  events: CalendarEvent[];
  pending: boolean;
  onAction: (action: CalendarEventAction) => void;
};

/**
 * Invoices that were due (or closed, without a due day) in earlier months and
 * are still unpaid. They have no day in the current month's grid.
 */
export function OverdueInvoices({
  events,
  pending,
  onAction,
}: OverdueInvoicesProps) {
  if (events.length === 0) return null;
  return (
    <ul
      aria-label='Faturas de meses anteriores sem pagamento'
      className='divide-y divide-border rounded-2xl border border-border bg-card/30 px-4 sm:px-5'
    >
      {events.map((event) => {
        const { action } = event;
        return (
          <li
            key={event.id}
            className='flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm'
          >
            <div className='flex min-w-0 flex-1 basis-52 gap-2.5'>
              <EventMark event={event} className='mt-[5px]' />
              <div className='min-w-0'>
                <p className='font-medium [overflow-wrap:anywhere]'>
                  {event.name}
                </p>
                <p className='text-xs text-neon-amber'>
                  {event.detail}, sem pagamento
                </p>
              </div>
            </div>
            <p className='font-semibold tabular-nums max-sm:pl-5'>
              {formatCurrency(event.amount)}
            </p>
            {action ? (
              <Button
                variant='outline'
                size='sm'
                className='rounded-lg max-md:h-11 max-sm:ml-auto'
                disabled={pending}
                aria-label={`Confirmar pagamento: ${event.name}`}
                onClick={() => onAction(action)}
              >
                Confirmar pagamento
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
