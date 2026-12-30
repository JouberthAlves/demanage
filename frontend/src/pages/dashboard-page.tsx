import { useMemo, useRef } from 'react';

import { BalanceHero } from '@/components/dashboard/balance-hero';
import { CardCommitmentChart } from '@/components/dashboard/card-commitment-chart';
import { DashboardNotice } from '@/components/dashboard/dashboard-notice';
import { DashboardPanel } from '@/components/dashboard/dashboard-panel';
import { DashboardStart } from '@/components/dashboard/dashboard-start';
import { IncomeExpenseAreaChart } from '@/components/dashboard/income-expense-area-chart';
import { MonthCompareBarChart } from '@/components/dashboard/month-compare-bar-chart';
import { MonthFigures } from '@/components/dashboard/month-figures';
import { RunwayChart } from '@/components/dashboard/runway-chart';
import { runwayGoal } from '@/components/dashboard/runway-text';
import { SpendingPanel } from '@/components/dashboard/spending-panel';
import { UpcomingBills } from '@/components/dashboard/upcoming-bills';
import { ExpensePayDialog } from '@/components/expenses/expense-confirm-dialogs';
import { useExpenseActions } from '@/components/expenses/use-expense-actions';
import { InstallmentsPanel } from '@/components/installments/installments-panel';
import { useCards } from '@/hooks/use-cards';
import { useFinancialNow } from '@/hooks/use-financial-now';
import {
  useAssetCashTransactions,
  useFinanceSummary,
} from '@/hooks/use-monthly-history';
import { usePiggyCashMovements, usePiggyTotal } from '@/hooks/use-piggy-banks';
import { todayKey } from '@/lib/dates';
import { getFirstName } from '@/lib/format';
import { buildRunway } from '@/lib/runway';
import { useAuthStore } from '@/stores/auth-store';

export function DashboardPage() {
  const userName = useAuthStore((state) => state.user?.name ?? '');
  return (
    <div>
      <title>Dashboard | deManage</title>
      <h1 className='mb-5 text-sm font-medium [overflow-wrap:anywhere] lg:mb-6'>
        Olá, {getFirstName(userName)}
      </h1>
      <DashboardContent />
    </div>
  );
}

function DashboardContent() {
  const now = useFinancialNow();
  const today = todayKey(now);
  const { history, income, expenses, balance, averageExpense, historyQuery } =
    useFinanceSummary();
  const piggyTotalQuery = usePiggyTotal();
  const piggyCashQuery = usePiggyCashMovements();
  const assetCashQuery = useAssetCashTransactions();
  const cardsQuery = useCards();
  const actions = useExpenseActions(now);
  const billsTitle = useRef<HTMLHeadingElement>(null);
  const paid = useRef(false);

  const { transactions } = assetCashQuery;
  const records = historyQuery.data;
  const cards = cardsQuery.isError ? undefined : cardsQuery.data;
  const piggyBanks = piggyTotalQuery.data;
  const piggyMovements = piggyCashQuery.data;
  const runway = useMemo(
    () =>
      records && cards && piggyBanks && piggyMovements
        ? buildRunway({
            balance,
            source: {
              expenses: records.expenses,
              incomes: records.incomes,
              cards,
              piggyBanks,
              piggyMovements,
              assetTransactions: transactions,
            },
            today,
          })
        : null,
    [balance, records, cards, piggyBanks, piggyMovements, transactions, today],
  );

  // Ordinary income/expense endpoints omit internal piggy and asset flows.
  // Never display a partial cash balance while either source is unavailable.
  if (
    piggyCashQuery.isError ||
    piggyTotalQuery.isError ||
    assetCashQuery.isError ||
    historyQuery.isError
  ) {
    return (
      <DashboardNotice
        retrying={[historyQuery, piggyTotalQuery, piggyCashQuery].some(
          (query) => query.isError && query.isFetching,
        )}
        onRetry={() => {
          for (const query of [
            historyQuery,
            piggyTotalQuery,
            piggyCashQuery,
            assetCashQuery,
            cardsQuery,
          ]) {
            if (query.isError) void query.refetch();
          }
        }}
      >
        Saldo indisponível: não foi possível consultar todas as movimentações
        financeiras.
      </DashboardNotice>
    );
  }
  if (!records || !piggyBanks || !piggyMovements || assetCashQuery.isPending) {
    return (
      <DashboardNotice>
        Atualizando o saldo com as movimentações financeiras…
      </DashboardNotice>
    );
  }

  const isNew =
    records.expenses.length === 0 &&
    records.incomes.length === 0 &&
    piggyMovements.length === 0 &&
    transactions.length === 0;
  if (isNew) {
    return (
      <div className='space-y-6'>
        <BalanceHero balance={balance} runway={null} today={today} />
        <DashboardStart />
      </div>
    );
  }

  return (
    <div className='space-y-5'>
      <BalanceHero balance={balance} runway={runway} today={today} />

      {runway && cards ? (
        <div className='grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-5 lg:pt-1'>
          <DashboardPanel
            title={`O caminho até o ${runwayGoal(runway)}`}
            className='flex flex-col max-lg:bg-transparent max-lg:p-0 sm:max-lg:p-0'
          >
            <div className='lg:my-auto'>
              <RunwayChart runway={runway} today={today} />
            </div>
          </DashboardPanel>
          <UpcomingBills
            titleRef={billsTitle}
            runway={runway}
            cards={cards}
            today={today}
            now={now}
            pending={actions.pending}
            onAction={(action) => {
              if (action.kind === 'pay') actions.askPay(action.expense);
            }}
          />
        </div>
      ) : cardsQuery.isError ? (
        <DashboardNotice
          retrying={cardsQuery.isFetching}
          onRetry={() => void cardsQuery.refetch()}
        >
          Não foi possível carregar os cartões, e sem eles não dá para prever as
          próximas contas.
        </DashboardNotice>
      ) : (
        <DashboardNotice>Buscando as próximas contas…</DashboardNotice>
      )}

      {/* Without installments the spending panel takes the whole row. */}
      <div className='grid gap-4 lg:grid-cols-2 lg:gap-5'>
        <SpendingPanel className='lg:only:col-span-2' />
        <InstallmentsPanel expenses={records.expenses} now={now} />
      </div>

      <div className='py-2'>
        <MonthFigures
          income={income}
          expenses={expenses}
          piggyTotal={piggyTotalQuery.total ?? 0}
          averageExpense={averageExpense}
        />
      </div>

      <div className='grid gap-4 lg:grid-cols-2 lg:gap-5 xl:grid-cols-3 [&_h2]:mb-3'>
        <DashboardPanel
          title='Entrada vs saída'
          className='lg:max-xl:col-span-2'
        >
          <IncomeExpenseAreaChart
            history={history}
            currentIncome={income}
            currentExpense={expenses}
          />
        </DashboardPanel>
        <DashboardPanel title='Este mês vs mês passado'>
          <MonthCompareBarChart
            history={history}
            currentIncome={income}
            currentExpense={expenses}
          />
        </DashboardPanel>
        {cardsQuery.isError ? null : (
          <DashboardPanel title='Comprometimento do cartão'>
            {cards ? (
              <CardCommitmentChart />
            ) : (
              <p role='status' className='text-sm'>
                Buscando os cartões…
              </p>
            )}
          </DashboardPanel>
        )}
      </div>

      <ExpensePayDialog
        expense={actions.confirmPay}
        now={now}
        pending={actions.pending}
        onCancel={() => {
          paid.current = false;
          actions.askPay(null);
        }}
        onConfirm={() => {
          paid.current = true;
          return actions.runPay();
        }}
        onCloseAutoFocus={(event) => {
          // The paid bill leaves the list, and its button goes with it.
          if (!paid.current) return;
          paid.current = false;
          event.preventDefault();
          billsTitle.current?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}
