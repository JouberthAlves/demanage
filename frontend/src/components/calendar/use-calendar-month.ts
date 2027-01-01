import { useMemo } from 'react';

import { useCards } from '@/hooks/use-cards';
import {
  useAssetCashTransactions,
  useFinancialHistory,
} from '@/hooks/use-monthly-history';
import { usePiggyBanks, usePiggyCashMovements } from '@/hooks/use-piggy-banks';
import {
  buildCalendarEvents,
  type CalendarEvent,
  groupEventsByDay,
  overdueInvoices,
  summarizeEvents,
} from '@/lib/calendar-events';
import type { DayKey, MonthKey } from '@/lib/dates';
import { fromCents, toCents } from '@/lib/money';

const NO_EVENTS: CalendarEvent[] = [];

/** Events and totals of one month, from the same sources as the dashboard. */
export function useCalendarMonth(month: MonthKey, today: DayKey) {
  const history = useFinancialHistory();
  const cards = useCards();
  const piggyBanks = usePiggyBanks();
  const piggyMovements = usePiggyCashMovements();
  const assets = useAssetCashTransactions();
  const { transactions } = assets;

  const queries = [history, cards, piggyBanks, piggyMovements];
  // A partial month would show wrong totals: wait for every source.
  const isError = assets.isError || queries.some((query) => query.isError);
  const isPending =
    assets.isPending || queries.some((query) => query.isPending);
  // What already left or entered the balance does not depend on the cards.
  const cashReady =
    history.isSuccess &&
    piggyMovements.isSuccess &&
    !assets.isPending &&
    !assets.isError;
  const isFetching = queries.some((query) => query.isFetching);

  const data = useMemo(() => {
    if (
      !history.data ||
      !cards.data ||
      !piggyBanks.data ||
      !piggyMovements.data
    ) {
      return null;
    }
    const events = buildCalendarEvents(
      {
        expenses: history.data.expenses,
        incomes: history.data.incomes,
        cards: cards.data,
        piggyBanks: piggyBanks.data,
        piggyMovements: piggyMovements.data,
        assetTransactions: transactions,
      },
      month,
      today,
    );
    const overdue =
      month === today.slice(0, 7)
        ? overdueInvoices(history.data.expenses, today, cards.data)
        : NO_EVENTS;
    const summary = summarizeEvents(events, month < today.slice(0, 7));
    const overdueCents = overdue.reduce(
      (sum, event) => sum + toCents(event.cash),
      0,
    );
    return {
      eventsByDay: groupEventsByDay(events),
      overdue,
      summary: {
        ...summary,
        open: fromCents(toCents(summary.open) + overdueCents),
      },
    };
  }, [
    history.data,
    cards.data,
    piggyBanks.data,
    piggyMovements.data,
    transactions,
    month,
    today,
  ]);

  return {
    data,
    isError,
    isPending,
    cashReady,
    isFetching,
    refetch: () =>
      Promise.all([
        ...queries.map((query) => query.refetch()),
        assets.refetch(),
      ]),
  };
}
