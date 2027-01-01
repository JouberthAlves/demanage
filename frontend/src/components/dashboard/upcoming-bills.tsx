import type { Ref } from 'react';
import { Link } from 'react-router';

import { Button } from '@/components/ui/button';
import type { CalendarEvent, CalendarEventAction } from '@/lib/calendar-events';
import { type DayKey, parseDayKey } from '@/lib/dates';
import { payLabel } from '@/lib/expense-pay-state';
import { formatCurrency } from '@/lib/format';
import type { Runway } from '@/lib/runway';
import type { Card } from '@/types/finance';

import { DashboardPanel } from './dashboard-panel';
import { billDayLabel, runwayGoal } from './runway-text';

const VISIBLE_BILLS = 4;

const LINK_CLASS =
  'inline-flex items-center text-sm font-medium underline-offset-4 transition-colors duration-150 hover:underline focus-visible:underline max-md:min-h-11 motion-reduce:transition-none';

type UpcomingBillsProps = {
  /** Takes the focus when the bill that had it leaves the list. */
  titleRef?: Ref<HTMLHeadingElement>;
  runway: Runway;
  cards: Card[];
  today: DayKey;
  now: Date;
  pending: boolean;
  onAction: (action: CalendarEventAction) => void;
};

function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function billDetail(event: CalendarEvent, today: DayKey) {
  // Late in this month: the note has the due day, the detail only the closing.
  if (event.day < today && event.note?.text.startsWith('Venceu em')) {
    return `${event.note.text.split(';')[0]}, sem pagamento`;
  }
  if (event.day < today) {
    const detail = event.detail.split(`/${today.slice(0, 4)}`).join('');
    return `${detail}, sem pagamento`;
  }
  const when = billDayLabel(event.day, today);
  // Frequency and payment method say nothing new here; "Fecha neste dia" does.
  return event.id.startsWith('expense:')
    ? when
    : `${when}, ${lowerFirst(event.detail)}`;
}

function BillRow({
  event,
  today,
  now,
  pending,
  onAction,
}: {
  event: CalendarEvent;
} & Pick<UpcomingBillsProps, 'today' | 'now' | 'pending' | 'onAction'>) {
  const { action } = event;
  const late = event.day < today;
  const label = action?.kind === 'pay' ? payLabel(action.expense, now) : null;
  return (
    <li className='grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 py-2.5 sm:grid-cols-[2.25rem_minmax(0,1fr)_auto] sm:gap-x-3'>
      <span className='text-lg font-semibold tabular-nums'>
        {late ? (
          <span className='text-rose-400'>
            <span aria-hidden>!</span>
            <span className='sr-only'>Atrasada</span>
          </span>
        ) : (
          parseDayKey(event.day)?.day
        )}
      </span>
      <div className='min-w-0 text-sm'>
        <p className='line-clamp-2 [overflow-wrap:anywhere]'>{event.name}</p>
        <p className='text-xs text-muted-foreground'>
          {billDetail(event, today)}
        </p>
      </div>
      <div className='flex flex-col items-end gap-1 text-sm'>
        <p className='font-semibold tabular-nums'>
          {formatCurrency(event.cash)}
        </p>
        {action && label ? (
          <Button
            variant='secondary'
            size='sm'
            className='bg-white/10 px-2.5 text-xs duration-150 hover:bg-white/15 max-md:h-11 max-md:px-3.5 md:h-7 motion-reduce:transition-none'
            disabled={pending}
            aria-label={`${label}: ${event.name}`}
            onClick={() => onAction(action)}
          >
            {label}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** The next things to pay until the salary, late ones first. */
export function UpcomingBills({
  titleRef,
  runway,
  cards,
  today,
  now,
  pending,
  onAction,
}: UpcomingBillsProps) {
  const { bills } = runway;
  const hidden = bills.length - VISIBLE_BILLS;
  const withoutDueDay = cards.filter(
    (card) => card.closingDay && !card.dueDay && !card.expired,
  ).length;

  return (
    <DashboardPanel
      title='Próximas contas'
      titleRef={titleRef}
      className='flex flex-col'
    >
      {bills.length > 0 ? (
        <ul className='mt-1 divide-y divide-border'>
          {bills.slice(0, VISIBLE_BILLS).map((event) => (
            <BillRow
              key={event.id}
              event={event}
              today={today}
              now={now}
              pending={pending}
              onAction={onAction}
            />
          ))}
        </ul>
      ) : (
        <p className='py-4 text-sm'>
          Nenhuma conta para pagar até o {runwayGoal(runway)}.
        </p>
      )}
      <div className='mt-auto border-t border-border pt-1.5 md:pt-3'>
        <Link to='/calendario' className={LINK_CLASS}>
          {hidden > 0
            ? `Ver mais ${hidden} no calendário`
            : 'Ver no calendário'}
        </Link>
        {withoutDueDay > 0 ? (
          <p className='text-xs text-muted-foreground md:mt-1.5'>
            {withoutDueDay === 1
              ? 'Um cartão está sem vencimento, então a fatura entra no dia em que fecha. '
              : `${withoutDueDay} cartões estão sem vencimento, então as faturas entram no dia em que fecham. `}
            <Link
              to='/perfil'
              className='text-foreground underline underline-offset-4 transition-colors duration-150 hover:text-muted-foreground max-md:flex max-md:min-h-11 max-md:w-fit max-md:items-center motion-reduce:transition-none'
            >
              Informar no Perfil
            </Link>
          </p>
        ) : null}
      </div>
    </DashboardPanel>
  );
}
