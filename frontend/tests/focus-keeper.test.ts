import { createElement as h, type ReactNode } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';

import { withDom } from './dom';

const pay = (disabled = false) =>
  h('button', { key: 'pay', id: 'pay', disabled }, 'Já paguei');
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 80));
const focused = () => document.activeElement?.id;

async function withPage(
  run: (page: {
    show: (...content: ReactNode[]) => Promise<void>;
    focus: (id: string) => Promise<void>;
    step: (action: () => unknown) => Promise<void>;
  }) => Promise<void>,
) {
  await withDom(async ({ render, step }) => {
    const { useFocusKeeper } = await import('@/hooks/use-focus-keeper');
    function Page({ content }: { content: ReactNode[] }) {
      useFocusKeeper();
      return h('main', null, h('h1', { id: 'title' }, 'Título'), ...content);
    }
    await run({
      step,
      show: async (...content) => {
        await render(h(Page, { content }));
        await step(settle);
      },
      focus: (id) => step(() => document.getElementById(id)!.focus()),
    });
  });
}

test('a focused button that leaves the page hands the focus to the title', async () => {
  await withPage(async ({ show, focus }) => {
    await show(pay());
    await focus('pay');
    await show();
    assert.equal(focused(), 'title');
  });
});

test('a button disabled while it saves gets the focus back', async () => {
  await withPage(async ({ show, focus, step }) => {
    await show(pay());
    await focus('pay');
    // Browsers drop the focus of a disabled button; happy-dom does not.
    await step(() => document.getElementById('pay')!.blur());
    await show(pay(true));
    assert.notEqual(focused(), 'pay');
    await show(pay());
    assert.equal(focused(), 'pay');
  });
});

test('a click on an empty area and an open dialog are left alone', async () => {
  await withPage(async ({ show, focus, step }) => {
    await show(pay());
    await focus('pay');
    await step(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.getElementById('pay')!.blur();
    });
    await show();
    assert.notEqual(focused(), 'title');

    await show(pay());
    await focus('pay');
    await show(h('div', { key: 'd', role: 'dialog', 'data-state': 'open' }));
    assert.notEqual(focused(), 'title');
  });
});
