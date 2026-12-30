import { useEffect } from 'react';

const OPEN_LAYER =
  '[role=dialog][data-state=open],[role=alertdialog][data-state=open]';

/**
 * Keeps the keyboard on the page. A button that is disabled while it saves, or
 * whose line leaves the list, drops the focus on <body>, and the next Tab would
 * start from the top. The focus returns to the button once it works again or,
 * when it is gone, to the page title.
 */
export function useFocusKeeper() {
  useEffect(() => {
    let last: Element | null = null;
    let timer: number | undefined;

    const lost = () =>
      last !== null && document.activeElement === document.body;

    function recover() {
      if (!lost() || document.querySelector(OPEN_LAYER)) return;
      const target = last?.isConnected
        ? last
        : document.querySelector('main h1');
      if (!(target instanceof HTMLElement)) return;
      if (target !== last) target.tabIndex = -1;
      // Does nothing while the button is disabled; the next change tries again.
      target.focus({ preventScroll: true });
    }

    const remember = (event: Event) => {
      last = event.target as Element;
    };
    // A click on an empty area leaves the body focused on purpose.
    const forget = () => {
      last = null;
    };
    const observer = new MutationObserver(() => {
      if (!lost()) return;
      window.clearTimeout(timer);
      // A page or a dialog may have a better place, and it goes first.
      timer = window.setTimeout(recover, 60);
    });

    document.addEventListener('focusin', remember);
    document.addEventListener('pointerdown', forget, true);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['disabled'],
    });
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('focusin', remember);
      document.removeEventListener('pointerdown', forget, true);
    };
  }, []);
}
