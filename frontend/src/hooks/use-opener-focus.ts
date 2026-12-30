import { useRef } from 'react';

type FocusHandlers = {
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

/**
 * Gives the focus back to whatever opened a dialog. Radix only does that for
 * its own Trigger, and most dialogs here open from state, which would leave
 * the keyboard at the top of the page.
 */
export function useOpenerFocus({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: FocusHandlers) {
  const opener = useRef<Element | null>(null);

  return {
    onOpenAutoFocus(event: Event) {
      opener.current = document.activeElement;
      onOpenAutoFocus?.(event);
    },
    onCloseAutoFocus(event: Event) {
      onCloseAutoFocus?.(event);
      const target = opener.current;
      opener.current = null;
      // The caller chose another place, or the button left the page.
      if (event.defaultPrevented || !target?.isConnected) return;
      if (target === document.body) return;
      event.preventDefault();
      (target as HTMLElement).focus({ preventScroll: true });
    },
  };
}
