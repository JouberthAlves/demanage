import { useEffect } from 'react';

const LAYER = '[role=dialog],[role=alertdialog],[role=menu],[role=listbox]';
const OPEN_DIALOG =
  '[role=dialog][data-state=open],[role=alertdialog][data-state=open]';

type Held = {
  element: HTMLElement;
  path: string;
  inLayer: boolean;
  /** It was disabled while it had the focus, which takes the focus away. */
  disabled: boolean;
};

function focus(element: HTMLElement) {
  element.focus({ preventScroll: true });
}

/**
 * Keeps the keyboard where the person was when the browser drops the focus:
 * a button disabled while it saves gets it back, and a dialog whose opener is
 * gone, or a new page, starts from the title. A control that just leaves the
 * page is left alone: the browser already continues from that spot.
 */
export function useFocusKeeper() {
  useEffect(() => {
    let held: Held | null = null;
    let opener: HTMLElement | null = null;
    let timer: number | undefined;

    const isLost = () =>
      held !== null && document.activeElement === document.body;

    function recover() {
      if (!held || !isLost() || document.querySelector(OPEN_DIALOG)) return;
      const { element, path, inLayer, disabled } = held;
      if (element.isConnected) {
        // Does nothing while it is disabled; the next change tries again.
        if (disabled) focus(element);
        return;
      }
      if (inLayer && opener?.isConnected) {
        focus(opener);
        return;
      }
      if (inLayer || path !== window.location.pathname) {
        const title = document.querySelector<HTMLElement>('main h1');
        if (!title) return;
        title.tabIndex = -1;
        focus(title);
      }
      held = null;
    }

    const remember = (event: Event) => {
      const element = event.target as HTMLElement;
      const inLayer = element.closest(LAYER) !== null;
      held = {
        element,
        inLayer,
        path: window.location.pathname,
        disabled: false,
      };
      if (!inLayer) opener = element;
    };
    // A click on an empty area leaves the body focused on purpose.
    const forget = () => {
      held = null;
    };
    const observer = new MutationObserver(() => {
      if (!held) return;
      if (held.element.matches(':disabled')) held.disabled = true;
      if (!isLost()) return;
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
