import { type ReactNode, useState } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';

import { formatLongMonth } from '@/components/calendar/format-day';
import { InstallmentBar } from '@/components/installments/installment-bar';
import { StatusNote } from '@/components/shared/schedule-form/status-note';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';
import { invoiceDays } from '@/lib/calendar-events';
import { type ExpenseMonthRow, weekdayPlural } from '@/lib/expense-month';
import { payLabel } from '@/lib/expense-pay-state';
import { formatExpensePaymentLabel } from '@/lib/expense-splits';
import { formatCurrency } from '@/lib/format';
import { installmentProgress } from '@/lib/installments';
import { formatDayKeyBr } from '@/lib/schedule-labels';
import type { Card, RecurringExpense } from '@/types/finance';

import { ExpenseCategoryBadge } from './expense-category-badge';

type ExpenseDetailSheetProps = {
  /** null closes the sheet. */
  row: ExpenseMonthRow | null;
  cards: Card[];
  now: Date;
  pending: boolean;
  onClose: () => void;
  onPay: (expense: RecurringExpense) => void;
  onEdit: (expense: RecurringExpense) => void;
  onDelete: (expense: RecurringExpense) => void;
  onCloseAutoFocus: (event: Event) => void;
};

function repetitionLabel({ expense, day }: ExpenseMonthRow) {
  if (expense.frequency === 'unica') {
    return `Uma vez, em ${formatDayKeyBr(expense.registeredAt) ?? 'hoje'}`;
  }
  if (expense.frequency === 'semanal') {
    const reference = expense.startsAt ?? day;
    return reference
      ? `Toda semana, ${weekdayPlural(reference)}`
      : 'Toda semana';
  }
  return expense.dueDay ? `Todo mês, dia ${expense.dueDay}` : 'Todo mês';
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='flex items-baseline justify-between gap-6 py-2.5'>
      <dt className='shrink-0 text-muted-foreground'>{label}</dt>
      <dd className='min-w-0 text-right [overflow-wrap:anywhere]'>
        {children}
      </dd>
    </div>
  );
}

function Installments({
  expense,
  now,
}: {
  expense: RecurringExpense;
  now: Date;
}) {
  const progress = installmentProgress(expense, now);
  if (!progress) return null;
  const { paid, total, remaining, lastMonth } = progress;
  const end = formatLongMonth(lastMonth).toLowerCase();
  return (
    <div className='py-3'>
      <InstallmentBar progress={progress} />
      <p className='mt-2 text-muted-foreground'>
        <span className='font-medium text-foreground'>
          {paid} de {total} pagas.
        </span>{' '}
        {remaining > 0
          ? `Faltam ${formatCurrency(remaining)}, termina em ${end}.`
          : `Terminou em ${end}.`}
      </p>
    </div>
  );
}

function ExpenseDetails({
  row,
  cards,
  now,
}: {
  row: ExpenseMonthRow;
  cards: Card[];
  now: Date;
}) {
  const { expense } = row;
  const recurring = !expense.isInvoice && expense.frequency !== 'unica';
  const { dueOn } = invoiceDays(expense, cards);
  return (
    <>
      <Installments expense={expense} now={now} />
      <dl className='divide-y divide-border'>
        {row.amount !== expense.amount ? (
          <Item label='Valor atual'>{formatCurrency(expense.amount)}</Item>
        ) : null}
        <Item label='Categoria'>
          <ExpenseCategoryBadge
            expense={expense}
            className='h-auto [overflow-wrap:anywhere] whitespace-normal *:whitespace-normal'
          />
        </Item>
        {expense.isInvoice ? (
          <>
            <Item label='Fechamento'>
              {formatDayKeyBr(expense.billingPeriodEnd ?? expense.registeredAt)}
            </Item>
            {dueOn ? (
              <Item label='Vencimento'>{formatDayKeyBr(dueOn)}</Item>
            ) : null}
          </>
        ) : (
          <Item label='Repetição'>{repetitionLabel(row)}</Item>
        )}
        <Item label={expense.isInvoice ? 'Cartão' : 'Pagamento'}>
          {formatExpensePaymentLabel(expense, cards) ?? 'PIX / dinheiro'}
        </Item>
        {recurring && expense.endsAt ? (
          <Item label='Término'>{formatDayKeyBr(expense.endsAt)}</Item>
        ) : null}
      </dl>
      {expense.notes ? (
        <div className='border-t border-border py-2.5'>
          <p className='text-muted-foreground'>Observação</p>
          <p className='mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]'>
            {expense.notes}
          </p>
        </div>
      ) : null}
    </>
  );
}

/** The support line already says the rest ("dia 22", "paga em 07/11"). */
function extraNote({ expense, note, current }: ExpenseMonthRow) {
  const weeklyCount = expense.frequency === 'semanal' && current;
  return note?.tone === 'warn' || weeklyCount ? note : null;
}

/** Everything about one expense, with the actions the phone list leaves out. */
export function ExpenseDetailSheet({
  row,
  cards,
  now,
  pending,
  onClose,
  onPay,
  onEdit,
  onDelete,
  onCloseAutoFocus,
}: ExpenseDetailSheetProps) {
  // Keeps the content on screen while the sheet slides out.
  const [shown, setShown] = useState(row);
  if (row && row !== shown) setShown(row);
  const expense = shown?.expense;

  return (
    <Sheet
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side='bottom'
        showCloseButton={false}
        onCloseAutoFocus={onCloseAutoFocus}
        className='max-h-[85dvh] rounded-t-2xl outline-none motion-reduce:animate-none!'
      >
        {shown && expense ? (
          <>
            <div className='flex items-start gap-3 px-5 pt-4'>
              <div className='min-w-0 flex-1 pt-1.5'>
                <SheetTitle className='line-clamp-3 [overflow-wrap:anywhere]'>
                  {expense.name}
                </SheetTitle>
                <p className='mt-1 text-2xl font-semibold tabular-nums'>
                  {formatCurrency(shown.amount)}
                </p>
                <SheetDescription className='mt-1 text-xs first-letter:uppercase'>
                  {shown.support}
                </SheetDescription>
                <StatusNote note={extraNote(shown)} className='mt-0.5' />
              </div>
              <SheetClose asChild>
                <Button
                  variant='ghost'
                  aria-label='Fechar'
                  className='-mr-2 size-11'
                >
                  <X className='size-5' />
                </Button>
              </SheetClose>
            </div>

            <div className='mt-2 min-h-0 flex-1 overflow-y-auto px-5'>
              <ExpenseDetails row={shown} cards={cards} now={now} />
            </div>

            <div className='flex gap-2 border-t border-border px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]'>
              {shown.payable ? (
                <Button
                  className='h-11 min-w-0 flex-1'
                  disabled={pending}
                  onClick={() => onPay(expense)}
                >
                  {payLabel(expense, now)}
                </Button>
              ) : null}
              {expense.isInvoice ? null : (
                <Button
                  variant='secondary'
                  className='h-11 min-w-0 flex-1'
                  onClick={() => onEdit(expense)}
                >
                  <Pencil aria-hidden />
                  Editar
                </Button>
              )}
              <Button
                variant='secondary'
                className='h-11 min-w-0 flex-1 text-rose-400'
                disabled={pending}
                onClick={() => onDelete(expense)}
              >
                <Trash2 aria-hidden />
                Excluir
              </Button>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
