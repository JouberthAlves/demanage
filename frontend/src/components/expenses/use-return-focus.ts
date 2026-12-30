import { useEffect, useRef } from 'react';

import type { ExpenseMonthRow } from '@/lib/expense-month';

const TITLE_ID = 'expenses-title';

/** DOM id of the phone line that opens an expense. */
export function expenseLineId(expenseId: string) {
  return `expense-line-${expenseId}`;
}

function tryFocus(element: Element | null) {
  if (!(element instanceof HTMLElement) || element === document.body) {
    return false;
  }
  element.focus({ preventScroll: true });
  return document.activeElement === element;
}

/**
 * The sheet and the dialogs of this page open from state, without a trigger,
 * so nothing gives the focus back when they close. It returns to the control
 * that opened them or, once that is gone, to the line of the expense.
 */
export function useReturnFocus(rows: ExpenseMonthRow[]) {
  const opener = useRef<Element | null>(null);
  const lineId = useRef<string | null>(null);
  const paidId = useRef<string | null>(null);

  // The list refreshes after the dialog closes, and a paid line changes group:
  // the element that had the focus is replaced.
  useEffect(() => {
    if (paidId.current === null || document.activeElement !== document.body) {
      return;
    }
    const target =
      document.querySelector('[data-slot=sheet-content]') ??
      document.getElementById(paidId.current);
    if (tryFocus(target)) paidId.current = null;
  }, [rows]);

  return {
    titleId: TITLE_ID,
    /** Call before opening the sheet or a dialog; `pays` may move the line. */
    remember(expenseId: string, pays = false) {
      // The sheet keeps its own line; a dialog over it returns to the sheet.
      opener.current = document.activeElement;
      lineId.current = expenseLineId(expenseId);
      paidId.current = pays ? lineId.current : null;
    },
    /** Call when the payment is cancelled: the line stays where it is. */
    cancelPay() {
      paidId.current = null;
    },
    restore(event: Event) {
      event.preventDefault();
      const targets = [
        opener.current?.isConnected ? opener.current : null,
        document.querySelector('[data-slot=sheet-content][data-state=open]'),
        lineId.current ? document.getElementById(lineId.current) : null,
        document.getElementById(TITLE_ID),
      ];
      targets.some(tryFocus);
    },
  };
}
