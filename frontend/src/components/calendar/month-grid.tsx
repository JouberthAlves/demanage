import { type KeyboardEvent, useEffect, useRef } from 'react';

import { type CalendarEvent, monthGrid } from '@/lib/calendar-events';
import { addDays, type DayKey, type MonthKey } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/utils';

import { EventMark } from './event-mark';
import { formatLongDay } from './format-day';

const WEEKDAYS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
];

/** How far each arrow key moves the selected day. */
const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/** Names that fit in a desktop cell before collapsing into "+N itens". */
const VISIBLE_EVENTS = 2;
const VISIBLE_MARKS = 4;

type MonthGridProps = {
  month: MonthKey;
  today: DayKey;
  selected: DayKey;
  eventsByDay: Map<DayKey, CalendarEvent[]>;
  /** Side the new month comes from; null when the month did not change. */
  slide: 'next' | 'previous' | null;
  /** `byKeyboard` keeps the page still while arrow keys walk the grid. */
  onSelect: (day: DayKey, byKeyboard?: boolean) => void;
};

export function MonthGrid({
  month,
  today,
  selected,
  eventsByDay,
  slide,
  onSelect,
}: MonthGridProps) {
  const selectedRef = useRef<HTMLButtonElement>(null);
  const focusSelected = useRef(false);

  // Arrow keys may cross into another month, so focus follows the new day.
  useEffect(() => {
    if (!focusSelected.current) return;
    focusSelected.current = false;
    selectedRef.current?.focus();
  }, [selected]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    focusSelected.current = true;
    onSelect(addDays(selected, step), true);
  }

  return (
    <div className='overflow-hidden md:rounded-xl md:border md:border-border md:bg-card/40'>
      <div className='grid grid-cols-7' aria-hidden>
        {WEEKDAYS.map((name) => (
          <span
            key={name}
            className='py-2 text-center text-xs text-muted-foreground md:border-b md:border-border md:px-2.5 md:text-left'
          >
            {name.slice(0, 3)}
          </span>
        ))}
      </div>
      <div
        key={month}
        className={cn(
          'grid grid-cols-7 duration-200 motion-reduce:animate-none',
          slide && 'animate-in fade-in',
          slide === 'next' && 'slide-in-from-right-4',
          slide === 'previous' && 'slide-in-from-left-4',
        )}
        role='group'
        aria-label='Dias do mês'
        onKeyDown={handleKeyDown}
      >
        {monthGrid(month).map((day, index) => {
          // Hairlines between cells only; the outer border closes the grid.
          const cell = cn(
            'md:border-border md:not-nth-[7n]:border-r',
            index >= 7 && 'md:border-t',
          );
          if (!day) return <span key={`blank-${index}`} className={cell} />;
          const events = eventsByDay.get(day) ?? [];
          return (
            <DayCell
              key={day}
              ref={day === selected ? selectedRef : undefined}
              day={day}
              events={events}
              isToday={day === today}
              isSelected={day === selected}
              className={cell}
              onSelect={onSelect}
            />
          );
        })}
      </div>
    </div>
  );
}

/** The card name is what tells invoices apart in a narrow cell. */
function shortName(name: string) {
  return name.replace(/^Fatura do cartão /, 'Fatura ');
}

function dayLabel(day: DayKey, events: CalendarEvent[]) {
  if (events.length === 0) return `${formatLongDay(day)}, nada neste dia`;
  const items = events.map((event) => {
    const verb = event.direction === 'in' ? 'entra' : 'sai';
    return `${event.name}, ${verb} ${formatCurrency(event.amount)}`;
  });
  return `${formatLongDay(day)}: ${items.join('; ')}`;
}

type DayCellProps = {
  ref?: React.Ref<HTMLButtonElement>;
  day: DayKey;
  events: CalendarEvent[];
  isToday: boolean;
  isSelected: boolean;
  className?: string;
  onSelect: (day: DayKey) => void;
};

function DayCell({
  ref,
  day,
  events,
  isToday,
  isSelected,
  className,
  onSelect,
}: DayCellProps) {
  const visible = events.length > VISIBLE_EVENTS ? events.slice(0, 1) : events;
  const hidden = events.length - visible.length;

  return (
    <button
      ref={ref}
      type='button'
      tabIndex={isSelected ? 0 : -1}
      aria-pressed={isSelected}
      aria-current={isToday ? 'date' : undefined}
      onClick={() => onSelect(day)}
      className={cn(
        'flex min-h-12 min-w-0 flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 text-left transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-inset motion-reduce:transition-none md:min-h-24 md:items-stretch md:rounded-none md:p-2',
        isSelected && 'bg-accent hover:bg-accent',
        className,
      )}
    >
      <span className='sr-only'>{dayLabel(day, events)}</span>
      <span
        aria-hidden
        className={cn(
          'flex size-6 items-center justify-center rounded-full text-[13px] md:-ml-0.5',
          isToday
            ? 'bg-primary font-semibold text-primary-foreground'
            : 'text-foreground md:text-muted-foreground',
        )}
      >
        {Number(day.slice(8))}
      </span>

      <span className='flex h-2 gap-0.5 md:hidden'>
        {events.slice(0, VISIBLE_MARKS).map((event) => (
          <EventMark key={event.id} event={event} className='size-2' />
        ))}
      </span>

      <span aria-hidden className='hidden min-w-0 flex-col gap-1.5 md:flex'>
        {visible.map((event) => (
          <span key={event.id} className='min-w-0 text-xs leading-4'>
            <span className='flex min-w-0 items-center gap-1.5'>
              <EventMark event={event} />
              <span className='truncate'>{shortName(event.name)}</span>
            </span>
            <span className='block truncate text-[11px] text-muted-foreground tabular-nums lg:pl-4'>
              {formatCurrency(event.amount)}
            </span>
          </span>
        ))}
        {hidden > 0 ? (
          <span className='text-[11px] text-muted-foreground lg:pl-4'>
            +{hidden} itens
          </span>
        ) : null}
      </span>
    </button>
  );
}
