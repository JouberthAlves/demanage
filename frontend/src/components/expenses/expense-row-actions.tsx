import { Pencil, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { ExpensePayState } from '@/lib/expense-pay-state';
import type { RecurringExpense } from '@/types/finance';

type ExpenseRowActionsProps = {
  expense: RecurringExpense;
  /** null outside the current month, where there is nothing to pay. */
  payState: ExpensePayState | null;
  pending: boolean;
  onPay: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** Pay / edit / delete buttons of a table row. */
export function ExpenseRowActions({
  expense,
  payState,
  pending,
  onPay,
  onEdit,
  onDelete,
}: ExpenseRowActionsProps) {
  return (
    <div className='flex justify-end gap-1'>
      {payState ? (
        <Button
          variant='secondary'
          size='sm'
          className='rounded-lg'
          disabled={payState.disabled}
          aria-label={`${payState.label}: ${expense.name}`}
          onClick={onPay}
        >
          {payState.label}
        </Button>
      ) : null}
      {!expense.isInvoice ? (
        <Button
          variant='ghost'
          size='icon-sm'
          aria-label={`Editar ${expense.name}`}
          onClick={onEdit}
        >
          <Pencil className='size-4' />
        </Button>
      ) : null}
      <Button
        variant='ghost'
        size='icon-sm'
        aria-label={`Excluir ${expense.name}`}
        disabled={pending}
        onClick={onDelete}
      >
        <Trash2 className='size-4' />
      </Button>
    </div>
  );
}
