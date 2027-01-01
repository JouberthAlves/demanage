import { useState } from 'react';
import { Plus, Receipt } from 'lucide-react';

import { formatLongMonth } from '@/components/calendar/format-day';
import { useCalendarMonth } from '@/components/calendar/use-calendar-month';
import {
  ExpenseDeleteDialog,
  ExpensePayDialog,
} from '@/components/expenses/expense-confirm-dialogs';
import { ExpenseDetailSheet } from '@/components/expenses/expense-detail-sheet';
import { ExpenseFiltersBar } from '@/components/expenses/expense-filters-bar';
import { ExpenseFormDialog } from '@/components/expenses/expense-form-dialog';
import { ExpenseMonthList } from '@/components/expenses/expense-month-list';
import { ExpenseSummaryHero } from '@/components/expenses/expense-summary-hero';
import { ExpenseTable } from '@/components/expenses/expense-table';
import { useExpenseActions } from '@/components/expenses/use-expense-actions';
import { useExpenseMonth } from '@/components/expenses/use-expense-month';
import { useReturnFocus } from '@/components/expenses/use-return-focus';
import { SectionPanel } from '@/components/layout/section-panel';
import {
  ListEmpty,
  ListError,
  ListFooter,
  ListLoading,
  ListNotice,
} from '@/components/shared/schedule-form/list-parts';
import { Button } from '@/components/ui/button';
import { useFinancialNow } from '@/hooks/use-financial-now';
import { useMonthlyExpenses } from '@/hooks/use-monthly-history';
import { todayKey } from '@/lib/dates';
import { ALL_MONTHS } from '@/lib/expense-month';
import type { RecurringExpense } from '@/types/finance';

export function ExpensesPage() {
  const now = useFinancialNow();
  const today = todayKey(now);
  const currentMonth = today.slice(0, 7);
  const list = useExpenseMonth(today);
  const { month, rows, filtered, filteredTotal } = list;
  const actions = useExpenseActions(now);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpense | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const focus = useReturnFocus(rows);

  const openRow = rows.find((row) => row.expense.id === openId) ?? null;
  // Deleted or moved to another month: forget it, or picking that month later
  // would open the sheet by itself.
  if (openId !== null && !openRow) setOpenId(null);

  // Same source as the calendar, so both pages show the same "Falta pagar".
  const summaryMonth = month === ALL_MONTHS ? currentMonth : month;
  const calendar = useCalendarMonth(summaryMonth, today);
  const summary =
    calendar.isError || calendar.isPending ? undefined : calendar.data?.summary;
  const monthlyTotal = useMonthlyExpenses();
  const total =
    summaryMonth !== currentMonth
      ? (summary?.expense ?? null)
      : calendar.cashReady
        ? monthlyTotal
        : null;

  // One button per screen: it brings back everything that failed.
  const retry = {
    retrying: list.isFetching || (calendar.isError && calendar.isFetching),
    onRetry: () => {
      if (list.isError) void list.refetch();
      if (calendar.isError) void calendar.refetch();
    },
  };
  const listFailed = list.isError && !list.loaded;
  const notice = listFailed
    ? null
    : list.isError
      ? 'Não foi possível atualizar. A lista pode estar desatualizada.'
      : !calendar.isError
        ? null
        : total === null
          ? 'Não foi possível somar este mês.'
          : 'Não foi possível calcular quanto falta pagar.';

  function openForm(expense: RecurringExpense | null) {
    if (expense) focus.remember(expense.id);
    setEditing(expense);
    setDialogOpen(true);
  }

  function askPay(expense: RecurringExpense) {
    focus.remember(expense.id, true);
    actions.askPay(expense);
  }

  function askDelete(expense: RecurringExpense) {
    focus.remember(expense.id);
    actions.askDelete(expense);
  }

  const empty = !list.hasExpenses
    ? {
        title: 'Nenhuma despesa ainda',
        description: 'As despesas que você cadastrar aparecem aqui.',
      }
    : list.filtering
      ? {
          title: 'Nenhuma despesa encontrada',
          description: 'Mude a busca, a categoria ou o mês.',
        }
      : {
          title: `Nada em ${formatLongMonth(summaryMonth).toLowerCase()}`,
          description: 'Escolha outro mês ou cadastre uma despesa.',
        };

  return (
    <div>
      <title>Despesas | deManage</title>
      <div className='mb-4 flex flex-wrap items-center justify-between gap-4 md:mb-6 md:items-start'>
        <div className='min-w-0 space-y-1'>
          <h1
            id={focus.titleId}
            tabIndex={-1}
            className='text-2xl font-semibold tracking-tight outline-none sm:text-3xl'
          >
            Despesas
          </h1>
          <p className='text-sm text-muted-foreground max-md:hidden'>
            Assinaturas, parcelas, dívidas e outros gastos, mês a mês.
          </p>
        </div>
        <Button
          onClick={() => openForm(null)}
          className='rounded-lg max-md:h-11'
        >
          <Plus className='size-4' />
          Nova despesa
        </Button>
      </div>

      <SectionPanel className='max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:shadow-none'>
        <ExpenseFiltersBar
          month={month}
          months={list.months}
          currentMonth={currentMonth}
          onMonthChange={list.setMonth}
          search={list.search}
          onSearchChange={list.setSearch}
          category={list.category}
          onCategoryChange={list.setCategory}
          customTags={list.customTags}
        />

        {notice ? <ListNotice message={notice} {...retry} /> : null}
        {calendar.isError && total === null ? null : (
          <ExpenseSummaryHero
            month={month}
            currentMonth={currentMonth}
            total={total}
            open={summary?.open ?? null}
            filteredTotal={filteredTotal}
          />
        )}

        {listFailed ? (
          <ListError
            message='Não foi possível carregar as despesas.'
            {...retry}
          />
        ) : !list.loaded ? (
          <ListLoading />
        ) : filtered.length === 0 ? (
          <ListEmpty
            icon={Receipt}
            iconClassName='text-neon-amber'
            iconBoxClassName='bg-neon-amber/10'
            title={empty.title}
            description={empty.description}
            action={
              list.filtering ? (
                <Button
                  variant='secondary'
                  className='mt-1 max-md:h-11'
                  onClick={list.clearFilters}
                >
                  Limpar filtros
                </Button>
              ) : null
            }
          />
        ) : (
          <>
            <ExpenseMonthList
              rows={filtered}
              month={month}
              currentMonth={currentMonth}
              now={now}
              pending={actions.pending}
              onPay={askPay}
              onOpen={(expense) => {
                focus.remember(expense.id);
                setOpenId(expense.id);
              }}
            />
            <ExpenseTable
              rows={filtered}
              cards={list.cards}
              now={now}
              pending={actions.pending}
              onPay={askPay}
              onEdit={openForm}
              onDelete={askDelete}
            />
            <ListFooter count={filtered.length} noun='despesa' />
          </>
        )}
      </SectionPanel>

      <ExpenseDetailSheet
        row={openRow}
        cards={list.cards}
        now={now}
        pending={actions.pending}
        onClose={() => setOpenId(null)}
        onPay={askPay}
        onEdit={openForm}
        onDelete={askDelete}
        onCloseAutoFocus={focus.restore}
      />
      <ExpenseFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        expense={editing}
        onCloseAutoFocus={editing ? focus.restore : undefined}
      />
      <ExpensePayDialog
        expense={actions.confirmPay}
        now={now}
        pending={actions.pending}
        onCancel={() => {
          focus.cancelPay();
          actions.askPay(null);
        }}
        onConfirm={actions.runPay}
        onCloseAutoFocus={focus.restore}
      />
      <ExpenseDeleteDialog
        expense={actions.confirmDelete}
        pending={actions.pending}
        onCancel={() => actions.askDelete(null)}
        onConfirm={actions.runDelete}
        onCloseAutoFocus={focus.restore}
      />
    </div>
  );
}
