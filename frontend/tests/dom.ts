import { act, createElement, type ReactNode } from 'react';
import { Window } from 'happy-dom';

/** AbortController stays Node's: its Request refuses any other signal. */
const DOM_KEYS = [
  'document',
  'navigator',
  'location',
  'Element',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLButtonElement',
  'HTMLFormElement',
  'DocumentFragment',
  'Node',
  'NodeFilter',
  'Event',
  'CustomEvent',
  'KeyboardEvent',
  'FocusEvent',
  'MouseEvent',
  'MutationObserver',
  'ResizeObserver',
];

type TestDom = {
  render: (node: ReactNode) => Promise<void>;
  /** Runs an interaction and lets timers of 0 ms and requests settle. */
  step: (run: () => unknown) => Promise<void>;
  type: (selector: string, value: string) => Promise<void>;
  submit: (selector: string) => Promise<void>;
};

/**
 * A fake browser for one test, with every global put back at the end.
 *
 * Radix and React Query decide on import whether there is a browser: import
 * components inside `run`, never at the top of the test file.
 */
export async function withDom(run: (dom: TestDom) => Promise<void>) {
  const browser = new Window({ url: 'http://localhost:5180/' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  };
  const source = browser as unknown as Record<string, unknown>;
  setGlobal('window', browser);
  setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  for (const key of DOM_KEYS) setGlobal(key, source[key]);
  setGlobal('getComputedStyle', browser.getComputedStyle.bind(browser));

  const { createRoot } = await import('react-dom/client');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { createQueryClient } = await import('@/lib/query-client');
  const client = createQueryClient();
  // The app's own options, minus the cache timers that would keep Node alive.
  const { mutations, queries } = client.getDefaultOptions();
  client.setDefaultOptions({
    mutations: { ...mutations, gcTime: 0 },
    queries: { ...queries, gcTime: 0 },
  });
  const root = createRoot(
    document.body.appendChild(document.createElement('div')),
  );
  const step = async (action: () => unknown) => {
    await act(async () => void (await action()));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)));
  };

  try {
    await run({
      step,
      render: (node) =>
        step(() =>
          root.render(createElement(QueryClientProvider, { client }, node)),
        ),
      type: (selector, value) =>
        step(() => {
          const input = document.querySelector<HTMLInputElement>(selector)!;
          Object.getOwnPropertyDescriptor(
            browser.HTMLInputElement.prototype,
            'value',
          )!.set!.call(input, value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }),
      submit: (selector) =>
        step(() => {
          document
            .querySelector(selector)!
            .closest('form')!
            .dispatchEvent(
              new Event('submit', { bubbles: true, cancelable: true }),
            );
        }),
    });
  } finally {
    await act(async () => root.unmount());
    client.clear();
    await browser.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}
