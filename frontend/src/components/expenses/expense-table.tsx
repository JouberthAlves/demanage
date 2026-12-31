import { StatusNote } from '@/components/shared/schedule-form/status-note';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EXPENSE_FREQUENCY_LABELS, MONTH_LABELS } from '@/data/labels';
import { getCardTone } from '@/lib/card-tone';
import type { ExpenseMonthRow } from '@/lib/expense-month';
import { expensePayState } from '@/lib/expense-pay-state';
import { formatExpensePaymentLabel } from '@/lib/expense-splits';
import { formatCurrency } from '@/lib/format';
import { installmentProgress } from '@/lib/installments';
import { formatDayKeyBr } from '@/lib/schedule-labels';
import { cn } from '@/lib/utils';
import type { Card, RecurringExpense } from '@/types/finance';

import { ExpenseCategoryBadge } from './expense-category-badge';
import { expenseDiscountLabel } from './expense-labels';
import { ExpenseRowActions } from './expense-row-actions';

type ExpenseTableProps = {
  rows: ExpenseMonthRow[];
  cards: Card[];
  now: Date;
  pending: boolean;
  onPay: (expense: RecurringExpense) => void;
  onEdit: (expense: RecurringExpense) => void;
  onDelete: (expense: RecurringExpense) => void;
};

function PaymentCell({
  expense,
  cards,
}: {
  expense: RecurringExpense;
  cards: Card[];
}) {
  const label = formatExpensePaymentLabel(expense, cards);
  if (!label) return <span className='text-muted-foreground'>—</span>;

  const card = cards.find((item) => item.id === expense.cardId);
  const showDot = card && (expense.splits?.length ?? 0) <= 1;
  return (
    <span className='inline-flex max-w-52 items-center gap-2 text-muted-foreground'>
      {showDot ? (
        <span
          className='size-2.5 shrink-0 rounded-sm'
          style={{ backgroundColor: getCardTone(card).fill }}
        />
      ) : null}
      <span className='line-clamp-3 min-w-20 whitespace-normal [overflow-wrap:anywhere]'>
        {label}
      </span>
    </span>
  );
}

/** "3 de 12 · set/2027" for installments, the end date for the rest. */
function endLabel(expense: RecurringExpense, now: Date) {
  if (expense.frequency === 'unica' || expense.isInvoice) return '—';
  const progress = installmentProgress(expense, now);
  if (!progress) return formatDayKeyBr(expense.endsAt) ?? '—';
  const [year, month] = progress.lastMonth.split('-');
  const name = MONTH_LABELS[Number(month)]?.slice(0, 3).toLowerCase();
  return `${progress.paid} de ${progress.total} · ${name}/${year}`;
}

/**
 * Left out while they would push the value and the actions out of sight. In
 * rem (1400 px), so a bigger browser font also moves the limit.
 */
const FROM_1400 = 'max-[87.5rem]:hidden';
const FROM_XL = 'max-xl:hidden';

/** Desktop table of expenses. */
export function ExpenseTable({
  rows,
  cards,
  now,
  pending,
  onPay,
  onEdit,
  onDelete,
}: ExpenseTableProps) {
  return (
    <div className='hidden max-h-[70vh] overflow-auto rounded-xl border border-border bg-black/15 lg:block'>
      <Table>
        <TableHeader className='sticky top-0 z-10 bg-card'>
          <TableRow className='hover:bg-transparent'>
            <TableHead>Nome</TableHead>
            <TableHead>Categoria</TableHead>
            <TableHead className={FROM_1400}>Frequência</TableHead>
            <TableHead className={FROM_XL}>Cartão</TableHead>
            <TableHead className={FROM_1400}>Desconto</TableHead>
            <TableHead>Término</TableHead>
            <TableHead className='text-right'>Valor</TableHead>
            <TableHead className='w-40 text-right'>Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const { expense } = row;
            return (
              <TableRow key={expense.id}>
                <TableCell className='min-w-40 font-medium whitespace-normal [overflow-wrap:anywhere]'>
                  {expense.name}
                  <StatusNote
                    note={
                      expense.isInvoice && row.note?.tone === 'warn'
                        ? { ...row.note, text: `Falta pagar, ${row.support}` }
                        : row.note
                    }
                    className='mt-0.5'
                  />
                </TableCell>
                <TableCell>
                  <ExpenseCategoryBadge expense={expense} className='max-w-40' />
                </TableCell>
                <TableCell className={cn('text-muted-foreground', FROM_1400)}>
                  {EXPENSE_FREQUENCY_LABELS[expense.frequency]}
                </TableCell>
                <TableCell className={FROM_XL}>
                  <PaymentCell expense={expense} cards={cards} />
                </TableCell>
                <TableCell className={cn('text-muted-foreground', FROM_1400)}>
                  {expenseDiscountLabel(expense) ?? '—'}
                </TableCell>
                <TableCell className='text-muted-foreground'>
                  {endLabel(expense, now)}
                </TableCell>
                <TableCell className='text-right font-semibold'>
                  {formatCurrency(row.amount)}
                </TableCell>
                <TableCell className='text-right'>
                  <ExpenseRowActions
                    expense={expense}
                    payState={
                      row.current || row.payable
                        ? expensePayState(expense, now, pending)
                        : null
                    }
                    pending={pending}
                    onPay={() => onPay(expense)}
                    onEdit={() => onEdit(expense)}
                    onDelete={() => onDelete(expense)}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
