import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { useCards } from '@/hooks/use-cards';
import {
  useCreateEntry,
  useEntries,
  useEntryReceiptState,
} from '@/hooks/use-entries';
import { useCreateExpense, useExpenses } from '@/hooks/use-expenses';
import { useFinancialNow } from '@/hooks/use-financial-now';
import { getApiErrorMessage } from '@/lib/api-error';
import { todayKey } from '@/lib/dates';
import {
  buildExpensePayload,
  type ExpenseFormState,
  validateExpenseForm,
} from '@/lib/expense-form';
import {
  buildIncomePayload,
  type IncomeFormState,
  validateIncomeForm,
} from '@/lib/income-form';
import { buildOneOffReceiptConfirmation } from '@/lib/income-receipt-confirmation';
import { type QuickEntry, readQuickEntry } from '@/lib/quick-entry';
import {
  expenseFormFromQuickEntry,
  incomeFormFromQuickEntry,
} from '@/lib/quick-entry-form';
import type { Card, Income, RecurringExpense } from '@/types/finance';

const NO_CARDS: Card[] = [];
const NO_EXPENSES: RecurringExpense[] = [];
const NO_INCOMES: Income[] = [];

/** The sentence as the state of the full form it belongs to. */
export type QuickEntryDraft =
  | { kind: 'expense'; form: ExpenseFormState }
  | { kind: 'income'; form: IncomeFormState };

function draftOf(entry: QuickEntry, now: Date): QuickEntryDraft {
  return entry.kind === 'income'
    ? { kind: 'income', form: incomeFormFromQuickEntry(entry, now) }
    : { kind: 'expense', form: expenseFormFromQuickEntry(entry, now) };
}

type UseQuickEntryArgs = {
  open: boolean;
  text: string;
  onTextChange: (text: string) => void;
};

/** Live reading of the sentence plus the save, one record at a time. */
export function useQuickEntry({ open, text, onTextChange }: UseQuickEntryArgs) {
  const now = useFinancialNow();
  const cardsQuery = useCards();
  const cards = cardsQuery.data ?? NO_CARDS;
  // Only used to repeat the category of a known name.
  const expenses = useExpenses(open).data ?? NO_EXPENSES;
  const incomes = useEntries(open).data ?? NO_INCOMES;

  const createExpense = useCreateExpense();
  const createEntry = useCreateEntry();
  const entryReceipt = useEntryReceiptState();

  // Repeated clicks land before React re-renders with `saving`.
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState('');

  const entry = useMemo(
    () =>
      text.trim()
        ? readQuickEntry(text, { now, cards, expenses, incomes })
        : null,
    [text, now, cards, expenses, incomes],
  );
  const draft = useMemo(
    () => (entry ? draftOf(entry, now) : null),
    [entry, now],
  );

  /** What the full form would refuse, e.g. the card limit. */
  const formProblem = useMemo(() => {
    if (!entry || !draft || entry.issues.length > 0) return null;
    const problem =
      draft.kind === 'income'
        ? validateIncomeForm(draft.form, { now })
        : validateExpenseForm(draft.form, { cards, editing: false, now });
    return problem?.message ?? null;
  }, [entry, draft, cards, now]);

  // Without the cards, "no nubank" would be saved as part of the name.
  const loadingCards = cardsQuery.isPending;
  const canSave =
    entry != null &&
    entry.issues.length === 0 &&
    !formProblem &&
    !loadingCards &&
    !saving;

  function changeText(next: string) {
    if (savingRef.current) return;
    setSaveError(null);
    setSavedMessage('');
    onTextChange(next);
  }

  async function saveExpense(form: ExpenseFormState) {
    await createExpense.mutateAsync(buildExpensePayload(form, { now }));
    toast.success('Despesa salva');
    return 'Despesa salva';
  }

  async function saveIncome(form: IncomeFormState) {
    const payload = buildIncomePayload(form, { now });
    const created = await createEntry.mutateAsync(payload);
    const receivedOn = payload.frequency === 'unica' ? payload.date : null;
    if (receivedOn && receivedOn <= todayKey(now)) {
      try {
        await entryReceipt.mutateAsync(
          buildOneOffReceiptConfirmation(created, receivedOn, now),
        );
      } catch {
        // The income exists: failing here must never invite a second save.
        const message =
          'Entrada salva, mas falta confirmar. Em Entradas, toque em "Já recebi" para ela contar no saldo.';
        toast.warning(message, { duration: 10_000 });
        return message;
      }
    }
    toast.success('Entrada salva');
    return 'Entrada salva';
  }

  /** Resolves to true when the record was created. */
  async function save() {
    if (!draft || !canSave || savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const message =
        draft.kind === 'income'
          ? await saveIncome(draft.form)
          : await saveExpense(draft.form);
      setSavedMessage(message);
      onTextChange('');
      return true;
    } catch (error) {
      setSaveError(
        getApiErrorMessage(
          error,
          'Não foi possível salvar. Seu texto continua aqui, tente de novo.',
        ),
      );
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return {
    now,
    cards,
    cardsFailed: cardsQuery.isError && !cardsQuery.data,
    loadingCards,
    entry,
    draft,
    formProblem,
    canSave,
    saving,
    saveError,
    savedMessage,
    changeText,
    save,
  };
}
