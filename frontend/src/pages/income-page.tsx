import { useMemo, useState } from 'react';
import { Plus, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';

import { IncomeConfirmReceiptDialog } from '@/components/income/income-confirm-receipt-dialog';
import { IncomeDeleteDialog } from '@/components/income/income-delete-dialog';
import { IncomeFiltersBar } from '@/components/income/income-filters-bar';
import { IncomeFormDialog } from '@/components/income/income-form-dialog';
import { IncomeListCard } from '@/components/income/income-list-card';
import { IncomeSummaryHero } from '@/components/income/income-summary-hero';
import { IncomeTable } from '@/components/income/income-table';
import { useIncomeActions } from '@/components/income/use-income-actions';
import { PageHeader } from '@/components/layout/page-header';
import { SectionPanel } from '@/components/layout/section-panel';
import {
  ListEmpty,
  ListError,
  ListFooter,
  ListLoading,
  ListNotice,
} from '@/components/shared/schedule-form/list-parts';
import { Button } from '@/components/ui/button';
import { INCOME_TYPE_LABELS } from '@/data/labels';
import { useCustomTags } from '@/hooks/use-custom-tags';
import { useEntries } from '@/hooks/use-entries';
import { useFinancialNow } from '@/hooks/use-financial-now';
import {
  useAssetCashTransactions,
  useFinancialHistory,
  useMonthlyIncome,
} from '@/hooks/use-monthly-history';
import { usePiggyCashMovements } from '@/hooks/use-piggy-banks';
import { useUrlFilters } from '@/hooks/use-url-filters';
import { incomeContributionThisMonth } from '@/lib/income-schedule';
import { matchesListFilter, resolveFilterValue } from '@/lib/list-filter';
import type { Income } from '@/types/finance';

const FILTER_KEYS = ['busca', 'tipo'] as const;
const NO_INCOMES: Income[] = [];

export function IncomePage() {
  const entries = useEntries();
  const incomes = entries.data ?? NO_INCOMES;
  const monthlyTotal = useMonthlyIncome();
  const history = useFinancialHistory();
  const piggyCash = usePiggyCashMovements();
  const assetCash = useAssetCashTransactions();
  const now = useFinancialNow();
  const actions = useIncomeActions(now);

  const customTags = useCustomTags('income');
  const [filters, setFilters] = useUrlFilters(FILTER_KEYS);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Income | null>(null);

  const search = filters.busca;
  const type = resolveFilterValue(
    filters.tipo,
    [
      ...Object.keys(INCOME_TYPE_LABELS),
      ...(customTags.data ?? []).map((tag) => `tag:${tag.id}`),
    ],
    'all',
    !filters.tipo.startsWith('tag:') || customTags.isSuccess,
  );
  const filtering = search.trim() !== '' || type !== 'all';

  const filtered = useMemo(
    () =>
      incomes.filter((income) =>
        matchesListFilter(income, income.type, search, type),
      ),
    [incomes, search, type],
  );

  const filteredTotal = useMemo(
    () =>
      filtered.reduce(
        (sum, income) => sum + incomeContributionThisMonth(income, now),
        0,
      ),
    [filtered, now],
  );

  // A partial sum would look like a real total: wait for every source of it.
  const totalFailed = history.isError || piggyCash.isError || assetCash.isError;
  const total =
    history.data && piggyCash.data && !assetCash.isPending && !totalFailed
      ? monthlyTotal
      : null;

  // One button per screen: it brings back everything that failed.
  const retry = {
    retrying:
      entries.isFetching ||
      (totalFailed && (history.isFetching || piggyCash.isFetching)),
    onRetry: () => {
      if (entries.isError) void entries.refetch();
      if (history.isError) void history.refetch();
      if (piggyCash.isError) void piggyCash.refetch();
      if (assetCash.isError) void assetCash.refetch();
    },
  };
  const listFailed = entries.isError && !entries.data;
  const notice = listFailed
    ? null
    : entries.isError
      ? 'Não foi possível atualizar. A lista pode estar desatualizada.'
      : totalFailed
        ? 'Não foi possível somar este mês.'
        : null;

  function openForm(income: Income | null) {
    if (income?.type === 'salario') {
      toast.error('O salário é gerenciado na aba Perfil');
      return;
    }
    setEditing(income);
    setDialogOpen(true);
  }

  return (
    <div className='space-y-6'>
      <title>Entradas | deManage</title>
      <PageHeader
        title='Entradas'
        description='Salário, freelances e outras fontes de renda.'
        actions={
          <Button
            onClick={() => openForm(null)}
            className='rounded-lg max-md:h-11'
          >
            <Plus className='size-4' />
            Nova entrada
          </Button>
        }
      />

      <SectionPanel>
        <IncomeFiltersBar
          search={search}
          onSearchChange={(busca) => setFilters({ busca })}
          type={type}
          onTypeChange={(value) =>
            setFilters({ tipo: value === 'all' ? '' : value })
          }
          customTags={customTags.data ?? []}
        />

        {notice ? <ListNotice message={notice} {...retry} /> : null}
        {totalFailed ? null : (
          <IncomeSummaryHero
            total={total}
            filteredTotal={filtering && entries.data ? filteredTotal : null}
          />
        )}

        {listFailed ? (
          <ListError
            message='Não foi possível carregar as entradas.'
            {...retry}
          />
        ) : !entries.data ? (
          <ListLoading />
        ) : filtered.length === 0 ? (
          <ListEmpty
            icon={TrendingUp}
            iconClassName='text-neon-green'
            iconBoxClassName='bg-neon-green/10'
            title='Nenhuma entrada encontrada'
            description='Ajuste o filtro ou cadastre uma nova fonte de renda.'
          />
        ) : (
          <>
            <div className='space-y-3 lg:hidden'>
              {filtered.map((income) => (
                <IncomeListCard
                  key={income.id}
                  income={income}
                  now={now}
                  receiptPending={actions.receiptPending}
                  deletePending={actions.deletePending}
                  onReceipt={actions.setReceipt}
                  onEdit={() => openForm(income)}
                  onDelete={() => actions.askDelete(income)}
                />
              ))}
            </div>
            <IncomeTable
              incomes={filtered}
              now={now}
              receiptPending={actions.receiptPending}
              deletePending={actions.deletePending}
              onReceipt={actions.setReceipt}
              onEdit={openForm}
              onDelete={actions.askDelete}
            />
            <ListFooter count={filtered.length} noun='entrada' />
          </>
        )}
      </SectionPanel>

      <IncomeFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        income={editing}
      />
      <IncomeDeleteDialog
        income={actions.confirmDelete}
        onCancel={() => actions.askDelete(null)}
        onConfirm={() => void actions.runDelete()}
      />
      <IncomeConfirmReceiptDialog
        income={actions.receiptToConfirm}
        now={now}
        pending={actions.receiptPending}
        onCancel={actions.dismissReceiptConfirmation}
        onConfirm={actions.runConfirmReceipt}
      />
    </div>
  );
}
