import {
  buildCalendarEvents,
  type CalendarEvent,
  type CalendarSource,
  overdueInvoices,
} from '@/lib/calendar-events';
import { addDays, addMonths, type DayKey } from '@/lib/dates';
import { fromCents, toCents } from '@/lib/money';
import { daysBetween, lastDayOfMonth } from '@/lib/schedule';

/** A salary further away than this does not help anyone plan the month. */
const SALARY_HORIZON_DAYS = 62;

export type RunwayPoint = {
  day: DayKey;
  /** Balance expected once everything of that day has moved. */
  balance: number;
};

export type Runway = {
  /** Next salary day, or null when the path goes to the end of the month. */
  payday: DayKey | null;
  /** Last day of the path: the eve of the salary, or the end of the month. */
  endsOn: DayKey;
  /** One point per day, from today to `endsOn`. */
  points: RunwayPoint[];
  /** First day with the smallest balance. */
  lowest: RunwayPoint;
  final: number;
  outflow: number;
  inflow: number;
  /** Everything still to be paid until `endsOn`, oldest first. */
  bills: CalendarEvent[];
};

/** Events of every month touched by [today, last]. */
function eventsThrough(source: CalendarSource, today: DayKey, last: DayKey) {
  const events: CalendarEvent[] = [];
  for (
    let month = today.slice(0, 7);
    month <= last.slice(0, 7);
    month = addMonths(month, 1)
  ) {
    events.push(...buildCalendarEvents(source, month, today));
  }
  return events;
}

/** First salary day after today that is not in the balance yet. */
export function nextPayday(
  incomes: CalendarSource['incomes'],
  today: DayKey,
): DayKey | null {
  const limit = addDays(today, SALARY_HORIZON_DAYS);
  const salaries: CalendarSource = {
    expenses: [],
    incomes: incomes.filter((income) => income.type === 'salario'),
    cards: [],
    piggyBanks: [],
    piggyMovements: [],
    assetTransactions: [],
  };
  const next = eventsThrough(salaries, today, limit).find(
    (event) => event.status === 'pending' && event.day > today,
  );
  return next && next.day <= limit ? next.day : null;
}

/** End of this month, or of the next one when this month ends today. */
function monthEnd(today: DayKey) {
  const month = today.slice(0, 7);
  const last = lastDayOfMonth(month);
  return last > today ? last : lastDayOfMonth(addMonths(month, 1));
}

/**
 * The balance from today to the eve of the next salary. Only pending events
 * count: anything done is already inside `balance`.
 *
 * What is late weighs on today. An income whose day has passed without a
 * confirmation is left out, because nobody knows if it will ever arrive.
 */
export function buildRunway({
  balance,
  source,
  today,
}: {
  balance: number;
  source: CalendarSource;
  today: DayKey;
}): Runway {
  const payday = nextPayday(source.incomes, today);
  const endsOn = payday ? addDays(payday, -1) : monthEnd(today);

  // The same unpaid invoice can never weigh twice, whatever list it is in.
  const bills = new Map<string, CalendarEvent>();
  const changes = new Map<DayKey, number>();
  let outflow = 0;
  let inflow = 0;

  const events = [
    ...overdueInvoices(source.expenses, today, source.cards),
    ...eventsThrough(source, today, endsOn),
  ];
  for (const event of events) {
    const cents = toCents(event.cash);
    if (event.status !== 'pending' || cents <= 0 || event.day > endsOn) {
      continue;
    }
    if (event.direction === 'out') {
      if (bills.has(event.id)) continue;
      bills.set(event.id, event);
      const day = event.day > today ? event.day : today;
      changes.set(day, (changes.get(day) ?? 0) - cents);
      outflow += cents;
    } else if (event.day > today) {
      changes.set(event.day, (changes.get(event.day) ?? 0) + cents);
      inflow += cents;
    }
  }

  let cents = toCents(balance);
  const points = Array.from(
    { length: daysBetween(today, endsOn) + 1 },
    (_, index): RunwayPoint => {
      const day = addDays(today, index);
      cents += changes.get(day) ?? 0;
      return { day, balance: fromCents(cents) };
    },
  );

  return {
    payday,
    endsOn,
    points,
    lowest: points.reduce((low, point) =>
      point.balance < low.balance ? point : low,
    ),
    final: fromCents(cents),
    outflow: fromCents(outflow),
    inflow: fromCents(inflow),
    bills: [...bills.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}
