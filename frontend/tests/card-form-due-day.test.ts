import { act, createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { Window } from 'happy-dom';
import assert from 'node:assert/strict';
import test from 'node:test';

import { api } from '@/lib/api';
import type { Card } from '@/types/finance';

const CARD: Card = {
  id: 'c1',
  name: 'Nubank',
  limit: 3000,
  closingDay: 18,
  dueDay: 25,
  committed: 0,
  available: 3000,
};

test('leaving an invalid due day never clears the saved one', async () => {
  const browser = new Window({ url: 'http://localhost:5180/perfil' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (key: string, value: unknown) => {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  };
  const dom = browser as unknown as Record<string, unknown>;
  setGlobal('window', browser);
  setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  for (const key of [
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
    'MutationObserver',
    'ResizeObserver',
  ]) {
    setGlobal(key, dom[key]);
  }
  setGlobal('getComputedStyle', browser.getComputedStyle.bind(browser));

  const originalAdapter = api.defaults.adapter;
  const sent: { dueDay: number | null }[] = [];
  api.defaults.adapter = async (
    config: InternalAxiosRequestConfig,
  ): Promise<AxiosResponse> => {
    if (config.method === 'patch') sent.push(JSON.parse(config.data as string));
    return { data: CARD, config, status: 200, statusText: 'OK', headers: {} };
  };

  const client = new QueryClient({
    defaultOptions: { mutations: { gcTime: 0 }, queries: { gcTime: 0 } },
  });
  let root: import('react-dom/client').Root | undefined;
  try {
    const { CardFormDialog } =
      await import('@/components/profile/card-form-dialog');
    const { createRoot } = await import('react-dom/client');
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => {
      root!.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(CardFormDialog, {
            open: true,
            onOpenChange: () => {},
            card: CARD,
          }),
        ),
      );
    });

    const input = document.querySelector<HTMLInputElement>('#card-due');
    assert.ok(input);
    // Same order as clicking "Salvar": type, blur the field, submit.
    const save = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(
          browser.HTMLInputElement.prototype,
          'value',
        )!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        input.dispatchEvent(new Event('focusout', { bubbles: true }));
      });
      await act(async () => {
        input
          .closest('form')!
          .dispatchEvent(
            new Event('submit', { bubbles: true, cancelable: true }),
          );
        await new Promise<void>((resolve) => setImmediate(resolve));
      });
    };

    await save('0');
    assert.equal(sent.length, 0);
    assert.equal(input.value, '0');

    await save('7');
    assert.equal(sent[0]?.dueDay, 7);

    await save('');
    assert.equal(sent[1]?.dueDay, null);
  } finally {
    await act(async () => root?.unmount());
    client.clear();
    api.defaults.adapter = originalAdapter;
    await browser.happyDOM.close();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
});
