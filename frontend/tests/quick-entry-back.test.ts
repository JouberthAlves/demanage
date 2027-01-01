import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import assert from 'node:assert/strict';
import test from 'node:test';

import { api } from '@/lib/api';

test('the back button closes the quick entry, which outlives the page', async () => {
  const browser = new Window({ url: 'http://localhost:5180/despesas' });
  const globals: Record<string, unknown> = {
    window: browser,
    document: browser.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  const originalAdapter = api.defaults.adapter;
  api.defaults.adapter = async (config) => ({
    data: [],
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
  });

  const client = new QueryClient();
  try {
    const { QuickEntry } = await import('@/components/quick-entry/quick-entry');
    const { createRoot } = await import('react-dom/client');
    const host = browser.document.createElement('div');
    const root = createRoot(host as unknown as HTMLDivElement);
    const changes: boolean[] = [];
    const onOpenChange = (open: boolean) => changes.push(open);
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(QuickEntry, { open: false, onOpenChange }),
        ),
      );
    });

    const goBack = () =>
      act(async () => {
        browser.dispatchEvent(new browser.Event('popstate'));
      });
    await goBack();
    assert.deepEqual(changes, [false]);

    await act(async () => root.unmount());
    await goBack();
    assert.deepEqual(changes, [false], 'listener removed on unmount');
  } finally {
    client.clear();
    api.defaults.adapter = originalAdapter;
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await browser.happyDOM.close();
  }
});
