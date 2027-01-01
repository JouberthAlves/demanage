import { act, createElement } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';

import { createPreloader } from '@/lib/page-loaders';

import { withDom } from './dom';

test('pages preload one at a time, stop at a failure and start over', async () => {
  const calls: string[] = [];
  let active = 0;
  let online = false;
  const loader = (name: string) => async () => {
    calls.push(name);
    active += 1;
    assert.equal(active, 1, 'never two downloads at once');
    await new Promise<void>((resolve) => setImmediate(resolve));
    active -= 1;
    if (name === 'b' && !online) throw new Error('offline');
  };
  const preload = createPreloader(['a', 'b', 'c'].map(loader));

  await Promise.all([preload(), preload()]);
  assert.deepEqual(calls, ['a', 'b']);

  online = true;
  await preload();
  await preload();
  assert.deepEqual(calls, ['a', 'b', 'a', 'b', 'c']);
});

test('a page that failed to download opens on "Tentar de novo"', async () => {
  const consoleError = console.error;
  console.error = () => undefined;
  try {
    await withDom(async ({ render, step }) => {
      const { createMemoryRouter, RouterProvider } =
        await import('react-router');
      const { PageErrorPanel } = await import('@/pages/app-error-page');
      let online = false;
      const router = createMemoryRouter(
        [
          {
            path: '/',
            errorElement: createElement(PageErrorPanel),
            children: [
              {
                path: 'entradas',
                lazy: async () => {
                  if (!online) throw new Error('offline');
                  return { Component: () => 'Lista de entradas' };
                },
              },
            ],
          },
        ],
        { initialEntries: ['/entradas?busca=lu'] },
      );
      await render(createElement(RouterProvider, { router }));
      assert.match(document.body.textContent!, /Esta tela não abriu/);

      online = true;
      const retry = [...document.querySelectorAll('button')].find(
        (button) => button.textContent === 'Tentar de novo',
      )!;
      await step(() => retry.click());
      assert.equal(document.body.textContent, 'Lista de entradas');
      assert.equal(router.state.location.search, '?busca=lu');
      await act(async () => router.dispose());
    });
  } finally {
    console.error = consoleError;
  }
});
