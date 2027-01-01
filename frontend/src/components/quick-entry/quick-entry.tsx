import { useEffect, useRef, useState } from 'react';

import { ExpenseFormDialog } from '@/components/expenses/expense-form-dialog';
import { IncomeFormDialog } from '@/components/income/income-form-dialog';
import type { ExpenseFormState } from '@/lib/expense-form';
import type { IncomeFormState } from '@/lib/income-form';

import { QuickEntryDialog } from './quick-entry-dialog';

type QuickEntryProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** The sentence dialog and the full forms it can hand its draft over to. */
export function QuickEntry({ open, onOpenChange }: QuickEntryProps) {
  // Kept while closed, so a stray tap outside does not lose the sentence.
  const [text, setText] = useState('');
  const [adjusting, setAdjusting] = useState<'expense' | 'income' | null>(null);
  const [expenseForm, setExpenseForm] = useState<ExpenseFormState>();
  const [incomeForm, setIncomeForm] = useState<IncomeFormState>();

  // The layout outlives the page: without this, the phone's back button would
  // change the page under an open dialog.
  useEffect(() => {
    function close() {
      onOpenChange(false);
      setAdjusting(null);
    }
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [onOpenChange]);

  // Without a DialogTrigger, Radix would leave the focus on the page body.
  const openedBy = useRef<Element | null>(null);
  function focusOpener(event: Event) {
    event.preventDefault();
    if (openedBy.current instanceof HTMLElement) openedBy.current.focus();
  }

  return (
    <>
      <QuickEntryDialog
        open={open}
        onOpenChange={onOpenChange}
        text={text}
        onTextChange={setText}
        onOpened={(opener) => {
          openedBy.current = opener;
        }}
        onCloseAutoFocus={(event) => {
          // The full form is opening and takes the focus itself.
          if (adjusting) event.preventDefault();
          else focusOpener(event);
        }}
        onAdjust={(draft) => {
          if (draft.kind === 'income') setIncomeForm(draft.form);
          else setExpenseForm(draft.form);
          setAdjusting(draft.kind);
          onOpenChange(false);
        }}
      />
      <ExpenseFormDialog
        open={adjusting === 'expense'}
        onOpenChange={(next) => setAdjusting(next ? 'expense' : null)}
        expense={null}
        initial={expenseForm}
        onSaved={() => setText('')}
        onCloseAutoFocus={focusOpener}
      />
      <IncomeFormDialog
        open={adjusting === 'income'}
        onOpenChange={(next) => setAdjusting(next ? 'income' : null)}
        income={null}
        initial={incomeForm}
        onSaved={() => setText('')}
        onCloseAutoFocus={focusOpener}
      />
    </>
  );
}
