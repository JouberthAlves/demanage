import { useRef, useState } from 'react';
import { Plus } from 'lucide-react';

import { DayPanel } from '@/components/calendar/day-panel';
import { EventLegend } from '@/components/calendar/event-mark';
import { MonthGrid } from '@/components/calendar/month-grid';
import { MonthToolbar } from '@/components/calendar/month-toolbar';
import { OverdueInvoices } from '@/components/calendar/overdue-invoices';
import { useCalendarMonth } from '@/components/calendar/use-calendar-month';
import { ExpensePayDialog } from '@/components/expenses/expense-confirm-dialogs';
import { ExpenseFormDialog } from '@/components/expenses/expense-form-dialog';
import { useExpenseActions } from '@/components/expenses/use-expense-actions';
import { IncomeConfirmReceiptDialog } from '@/components/income/income-confirm-receipt-dialog';
import { useIncomeActions } from '@/components/income/use-income-actions';
import { PageHeader } from '@/components/layout/page-header';
import { ListLoading } from '@/components/shared/schedule-form/list-parts';
import { Button } from '@/components/ui/button';
import { useFinancialNow } from '@/hooks/use-financial-now';
import type { CalendarEventAction } from '@/lib/calendar-events';
import { addMonths, type DayKey, todayKey } from '@/lib/dates';

export function CalendarPage() {
  const now = useFinancialNow();
  const today = todayKey(now);
  const currentMonth = today.slice(0, 7);

  // null follows "today", so an open page rolls over at midnight.
  const [picked, setPicked] = useState<DayKey | null>(null);
  const [slide, setSlide] = useState<'next' | 'previous' | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const dayHeader = useRef<HTMLDivElement>(null);
  const selected = picked ?? today;
  const month = selected.slice(0, 7);

  const calendar = useCalendarMonth(month, today);
  const expenseActions = useExpenseActions(now);
  const incomeActions = useIncomeActions(now);
  const pending = expenseActions.pending || incomeActions.receiptPending;

  function select(day: DayKey) {
    const target = day.slice(0, 7);
    if (target !== month) setSlide(target > month ? 'next' : 'previous');
    setPicked(day === today ? null : day);
  }

  // Below xl the day's list sits under the grid, often past the fold.
  function selectFromGrid(day: DayKey, byKeyboard = false) {
    select(day);
    if (!byKeyboard) dayHeader.current?.scrollIntoView({ block: 'nearest' });
  }

  function goToMonth(delta: number) {
    const target = addMonths(month, delta);
    select(target === currentMonth ? today : `${target}-01`);
  }

  function runAction(action: CalendarEventAction) {
    if (action.kind === 'pay') expenseActions.askPay(action.expense);
    else incomeActions.setReceipt(action.income, 'received');
  }

  const { data } = calendar;

  return (
    <div className='space-y-6'>
      <title>Calendário | deManage</title>
      <PageHeader
        title='Calendário'
        description='O dia em que o dinheiro entra e o dia em que ele sai.'
        actions={
          <Button
            onClick={() => setFormOpen(true)}
            className='rounded-lg max-md:h-11'
          >
            <Plus className='size-4' />
            Nova despesa
          </Button>
        }
      />

      {data && !calendar.isError ? (
        <OverdueInvoices
          events={data.overdue}
          pending={pending}
          onAction={runAction}
        />
      ) : null}

      <section aria-label='Mês'>
        <MonthToolbar
          month={month}
          currentMonth={currentMonth}
          summary={calendar.isError ? null : (data?.summary ?? null)}
          onPrevious={() => goToMonth(-1)}
          onNext={() => goToMonth(1)}
          onToday={() => select(today)}
        />

        {calendar.isError ? (
          <div
            role='alert'
            className='flex flex-wrap items-center gap-3 rounded-lg border border-border p-4 text-sm'
          >
            <span>Não foi possível carregar o calendário.</span>
            <Button
              size='sm'
              variant='outline'
              disabled={calendar.isFetching}
              onClick={() => void calendar.refetch()}
            >
              Tentar novamente
            </Button>
          </div>
        ) : !data || calendar.isPending ? (
          <ListLoading />
        ) : (
          <div className='grid gap-x-4 gap-y-3 xl:grid-cols-[minmax(0,1fr)_300px]'>
            <MonthGrid
              month={month}
              today={today}
              selected={selected}
              eventsByDay={data.eventsByDay}
              slide={slide}
              onSelect={selectFromGrid}
            />
            <DayPanel
              headerRef={dayHeader}
              day={selected}
              today={today}
              events={data.eventsByDay.get(selected) ?? []}
              emptyMonth={data.eventsByDay.size === 0}
              now={now}
              pending={pending}
              onAction={runAction}
            />
            <EventLegend past={month < currentMonth} />
          </div>
        )}
      </section>

      <ExpenseFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        expense={null}
      />
      <ExpensePayDialog
        expense={expenseActions.confirmPay}
        now={now}
        pending={expenseActions.pending}
        onCancel={() => expenseActions.askPay(null)}
        onConfirm={expenseActions.runPay}
      />
      <IncomeConfirmReceiptDialog
        income={incomeActions.receiptToConfirm}
        now={now}
        pending={incomeActions.receiptPending}
        onCancel={incomeActions.dismissReceiptConfirmation}
        onConfirm={incomeActions.runConfirmReceipt}
      />
    </div>
  );
}
