import type { Ref } from 'react';

import {
  type CalendarEvent,
  type CalendarEventAction,
  relativeDayLabel,
} from '@/lib/calendar-events';
import type { DayKey } from '@/lib/dates';

import { EventRow } from './event-row';
import { formatLongDay } from './format-day';

type DayPanelProps = {
  headerRef?: Ref<HTMLDivElement>;
  day: DayKey;
  today: DayKey;
  events: CalendarEvent[];
  /** Nothing at all in the month: explain how the calendar fills up. */
  emptyMonth: boolean;
  now: Date;
  pending: boolean;
  onAction: (action: CalendarEventAction) => void;
};

/** Everything that enters or leaves on the selected day. */
export function DayPanel({
  headerRef,
  day,
  today,
  events,
  emptyMonth,
  now,
  pending,
  onAction,
}: DayPanelProps) {
  return (
    <section
      aria-labelledby='calendar-day-title'
      className='border-t border-border pt-4 md:rounded-xl md:border md:bg-card/40 md:p-4'
    >
      <div
        ref={headerRef}
        aria-live='polite'
        className='scroll-mb-60 md:scroll-mb-40'
      >
        <h2 id='calendar-day-title' className='text-base font-semibold'>
          {formatLongDay(day)}
        </h2>
        <p className='text-xs text-muted-foreground'>
          {relativeDayLabel(day, today)}
        </p>
      </div>
      <div
        key={day}
        className='mt-3 border-t border-border duration-200 animate-in fade-in slide-in-from-bottom-1 motion-reduce:animate-none'
      >
        {events.length > 0 ? (
          <ul className='divide-y divide-border'>
            {events.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                now={now}
                pending={pending}
                onAction={onAction}
              />
            ))}
          </ul>
        ) : (
          <p className='py-3 text-sm text-muted-foreground'>
            {emptyMonth
              ? 'Nada neste mês ainda. As despesas, entradas e cartões que você cadastrar aparecem aqui no dia certo.'
              : 'Nada entra nem sai neste dia.'}
          </p>
        )}
      </div>
    </section>
  );
}
