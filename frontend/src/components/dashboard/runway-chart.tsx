import { type PointerEvent, useId, useState } from 'react';

import { formatLongDay } from '@/components/calendar/format-day';
import type { DayKey } from '@/lib/dates';
import { formatCurrency, formatCurrencyCompact } from '@/lib/format';
import type { Runway } from '@/lib/runway';
import { cn } from '@/lib/utils';

import { dayLabel, runwayGoal } from './runway-text';

type RunwayChartProps = {
  runway: Runway;
  today: DayKey;
};

/** Keeps the label inside the plot, whatever side the day is on. */
function labelShift(left: number) {
  if (left < 33) return '-translate-x-1.5';
  return left > 66 ? '-translate-x-full' : '-translate-x-1/2';
}

/**
 * The balance day by day as a stepped line. Each day is a band of the same
 * width, so the last step ends exactly on the salary day.
 */
export function RunwayChart({ runway, today }: RunwayChartProps) {
  const summaryId = useId();
  const [active, setActive] = useState<number | null>(null);
  const { points, lowest } = runway;

  const top = Math.max(0, ...points.map((point) => point.balance));
  const bottom = Math.min(0, lowest.balance);
  const y = (value: number) => ((top - value) / (top - bottom || 1)) * 100;
  const x = (index: number) => (index / points.length) * 100;

  const path = points
    .map((point, index) =>
      index === 0
        ? `M0 ${y(point.balance)}H1`
        : `V${y(point.balance)}H${index + 1}`,
    )
    .join('');

  const moves = runway.outflow > 0 || runway.inflow > 0;
  const lowestX = x(points.indexOf(lowest));
  const lowestY = y(lowest.balance);
  // The line never goes below its lowest day, so this side is always free.
  // Close to the zero line the label drops under it instead of crossing it.
  const labelY = y(0) - lowestY < 30 ? 100 : lowestY;
  const lowestWhen =
    lowest.day === today ? 'hoje' : `no ${dayLabel(lowest.day, today)}`;

  // The points can shrink at midnight while a day is selected.
  const index = active === null ? null : Math.min(active, points.length - 1);
  const selected = index === null ? null : points[index]!;

  function pick(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    const last = points.length - 1;
    setActive(Math.min(Math.max(Math.floor(ratio * points.length), 0), last));
  }

  return (
    <div>
      <p id={summaryId} className='sr-only'>
        Saldo previsto de hoje até o {runwayGoal(runway)}: começa em{' '}
        {formatCurrency(points[0]!.balance)}, o menor valor é{' '}
        {formatCurrency(lowest.balance)} {lowestWhen} e termina em{' '}
        {formatCurrency(runway.final)}.
      </p>

      <p
        aria-hidden
        className='flex h-6 items-end gap-2 text-xs whitespace-nowrap sm:text-sm'
      >
        {selected ? (
          <>
            <span className='truncate text-muted-foreground'>
              {formatLongDay(selected.day)}
            </span>
            <span
              className={cn(
                'font-semibold tabular-nums',
                selected.balance < 0 && 'text-rose-400',
              )}
            >
              {formatCurrency(selected.balance)}
            </span>
          </>
        ) : null}
      </p>

      <div
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={(event) => {
          // The keyboard keeps its day when the mouse only passes by.
          const focused = event.currentTarget.contains(document.activeElement);
          if (event.pointerType === 'mouse' && !focused) setActive(null);
        }}
        className='touch-pan-y rounded-md px-1.5 pt-3 pb-8 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-foreground/60'
      >
        <div className='relative h-24 sm:h-36 lg:h-48'>
          <svg
            aria-hidden
            viewBox={`0 0 ${points.length} 100`}
            preserveAspectRatio='none'
            className='absolute inset-0 size-full overflow-visible'
          >
            <path
              d={`M0 ${y(0)}H${points.length}`}
              vectorEffect='non-scaling-stroke'
              className='stroke-white/15'
            />
            <path
              d={path}
              fill='none'
              strokeWidth={2.5}
              strokeLinejoin='round'
              vectorEffect='non-scaling-stroke'
              className='stroke-foreground'
            />
          </svg>

          {moves ? (
            <div aria-hidden>
              <span
                className='absolute size-2.5 -translate-1/2 rounded-full bg-rose-400'
                style={{ left: `${lowestX}%`, top: `${lowestY}%` }}
              />
              <span
                className={cn(
                  'absolute mt-2.5 text-xs whitespace-nowrap text-rose-400 tabular-nums',
                  labelShift(lowestX),
                )}
                style={{ left: `${lowestX}%`, top: `${labelY}%` }}
              >
                {formatCurrencyCompact(lowest.balance)} {lowestWhen}
              </span>
            </div>
          ) : null}

          {index !== null && selected ? (
            <div
              aria-hidden
              className='absolute inset-y-0 w-px bg-white/30'
              style={{ left: `${x(index + 0.5)}%` }}
            >
              <span
                className='absolute left-1/2 size-3 -translate-1/2 rounded-full border-2 border-card bg-foreground'
                style={{ top: `${y(selected.balance)}%` }}
              />
            </div>
          ) : null}

          {/* Keyboard and screen readers; the pointer uses the wide area. */}
          <input
            type='range'
            min={0}
            max={points.length - 1}
            value={index ?? 0}
            aria-label='Saldo previsto por dia'
            aria-describedby={summaryId}
            aria-valuetext={`${formatLongDay((selected ?? points[0]!).day)}, ${formatCurrency((selected ?? points[0]!).balance)}`}
            onChange={(event) => setActive(Number(event.target.value))}
            onFocus={() => setActive((current) => current ?? 0)}
            onBlur={() => setActive(null)}
            className='pointer-events-none absolute inset-0 size-full opacity-0'
          />
        </div>
      </div>

      <div
        aria-hidden
        className='flex justify-between px-1.5 pt-1 text-xs text-muted-foreground'
      >
        <span>hoje</span>
        <span>{runwayGoal(runway)}</span>
      </div>
    </div>
  );
}
