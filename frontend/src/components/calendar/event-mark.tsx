import type { CalendarEvent } from '@/lib/calendar-events';
import { cn } from '@/lib/utils';

type EventMarkProps = {
  event: Pick<CalendarEvent, 'direction' | 'status' | 'cash'>;
  className?: string;
};

/**
 * Filled = already in the balance, outlined = still ahead. Green comes in,
 * amber goes out and gray waits for the card invoice.
 */
export function EventMark({ event, className }: EventMarkProps) {
  const done = event.status === 'done';
  const onInvoice = event.direction === 'out' && event.cash <= 0;
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2.5 shrink-0 rounded-full border-2 transition-colors duration-300 motion-reduce:transition-none',
        onInvoice
          ? 'border-muted-foreground'
          : event.direction === 'in'
            ? 'border-neon-green'
            : 'border-neon-amber',
        done &&
          (onInvoice
            ? 'bg-muted-foreground'
            : event.direction === 'in'
              ? 'bg-neon-green'
              : 'bg-neon-amber'),
        className,
      )}
    />
  );
}

const LEGEND = [
  { label: 'Entra', direction: 'in', cash: 1, status: 'done' },
  { label: 'Sai', direction: 'out', cash: 1, status: 'done' },
  { label: 'Vai na fatura', direction: 'out', cash: 0, status: 'done' },
] as const;

export function EventLegend({ past }: { past: boolean }) {
  return (
    <ul className='flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground'>
      {LEGEND.map((item) => (
        <li key={item.label} className='flex items-center gap-1.5'>
          <EventMark event={item} />
          {item.label}
        </li>
      ))}
      <li className='flex items-center gap-1.5'>
        <EventMark event={{ direction: 'out', cash: 1, status: 'pending' }} />
        {past ? 'Vazado: sem registro' : 'Vazado: ainda não aconteceu'}
      </li>
    </ul>
  );
}
