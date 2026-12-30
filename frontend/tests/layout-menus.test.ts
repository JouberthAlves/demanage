import { act, createElement as h } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';

import { withDom } from './dom';

const press = (element: Element) =>
  element.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  );

for (const [name, layer, load, open] of [
  [
    'the "Mais" sheet',
    '[role=dialog]',
    async () => {
      const { AppMoreSheet } =
        await import('@/components/layout/app-more-sheet');
      return h(AppMoreSheet, { className: '' });
    },
    (trigger: HTMLElement) => trigger.click(),
  ],
  [
    'the account menu',
    '[role=menu]',
    async () => {
      const { AppTopbar } = await import('@/components/layout/app-topbar');
      return h(AppTopbar, { onQuickEntry: () => undefined });
    },
    press,
  ],
] as const) {
  test(`going back closes ${name}, and going forward keeps it closed`, async () => {
    await withDom(async ({ render, step }) => {
      const { createMemoryRouter, RouterProvider } =
        await import('react-router');
      const router = createMemoryRouter(
        [{ path: '*', element: await load() }],
        { initialEntries: ['/', '/despesas'] },
      );
      const opened = () => document.querySelectorAll(layer).length;
      await render(h(RouterProvider, { router }));
      const trigger = [
        ...document.querySelectorAll<HTMLElement>('[aria-haspopup]'),
      ].at(-1)!;
      await step(() => open(trigger));
      assert.equal(opened(), 1);

      await step(() => router.navigate(-1));
      assert.equal(opened(), 0);
      await step(() => router.navigate(1));
      assert.equal(router.state.location.pathname, '/despesas');
      assert.equal(opened(), 0);
      await act(async () => router.dispose());
    });
  });
}
