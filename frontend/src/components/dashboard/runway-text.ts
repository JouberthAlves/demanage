import { MONTH_LABELS } from '@/data/labels';
import { type DayKey, localDateFromDayKey, parseDayKey } from '@/lib/dates';
import { formatCurrency } from '@/lib/format';
import type { Runway } from '@/lib/runway';
import { daysBetween } from '@/lib/schedule';

const weekdayFormatter = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });

/** "dia 18", or "dia 18 de janeiro" once the number alone could mislead. */
export function dayLabel(day: DayKey, today: DayKey) {
  const parsed = parseDayKey(day);
  if (!parsed) return day;
  const label = `dia ${parsed.day}`;
  return daysBetween(today, day) < 28
    ? label
    : `${label} de ${MONTH_LABELS[parsed.month]!.toLowerCase()}`;
}

/** "hoje", "amanhã", "quinta" or, in another month, "quinta, 7 de janeiro". */
export function billDayLabel(day: DayKey, today: DayKey) {
  const distance = daysBetween(today, day);
  if (distance === 0) return 'hoje';
  if (distance === 1) return 'amanhã';
  const parsed = parseDayKey(day);
  const date = localDateFromDayKey(day);
  if (!parsed || !date) return day;
  const weekday = weekdayFormatter.format(date).replace('-feira', '');
  return day.slice(0, 7) === today.slice(0, 7)
    ? weekday
    : `${weekday}, ${parsed.day} de ${MONTH_LABELS[parsed.month]!.toLowerCase()}`;
}

/** Where the path ends, as used in titles and on the axis. */
export function runwayGoal(runway: Pick<Runway, 'payday'>) {
  return runway.payday ? 'salário' : 'fim do mês';
}

function until(runway: Runway, today: DayKey) {
  if (runway.payday) {
    return `Até o salário do ${dayLabel(runway.payday, today)}`;
  }
  return runway.endsOn.slice(0, 7) === today.slice(0, 7)
    ? 'Até o fim do mês'
    : 'Até o fim do mês que vem';
}

function result(runway: Runway, today: DayKey) {
  const { final, lowest } = runway;
  const amount = formatCurrency(Math.abs(final));
  if (final < 0) return `faltam ${amount}.`;
  if (lowest.balance >= 0) return `sobram ${amount}.`;
  // Ending above zero does not help if the money runs out on the way.
  const when =
    lowest.day === today ? 'hoje' : `no ${dayLabel(lowest.day, today)}`;
  return `sobram ${amount}, mas ${when} faltam ${formatCurrency(-lowest.balance)}.`;
}

function movements({ outflow, inflow }: Runway) {
  if (outflow > 0 && inflow > 0) {
    return `Ainda saem ${formatCurrency(outflow)} e entram ${formatCurrency(inflow)}.`;
  }
  if (outflow > 0) return `Ainda saem ${formatCurrency(outflow)}.`;
  if (inflow > 0) return `Ainda entram ${formatCurrency(inflow)}.`;
  return 'Nada mais sai nem entra até lá.';
}

/** The answer (`main`) and how it was reached (`rest`). */
export function runwaySentence(runway: Runway, today: DayKey) {
  return {
    main: `${until(runway, today)}, ${result(runway, today)}`,
    rest: movements(runway),
  };
}
