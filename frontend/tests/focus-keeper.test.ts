import { createElement as h, type ReactNode } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';

import { withDom } from './dom';

const pay = (disabled = false) =>
  h('button', { key: 'pay', id: 'pay', disabled }, 'Já paguei');
const confirm = h(
  'div',
  { key: 'dialog', role: 'dialog' },
  h('button', { id: 'confirm' }, 'Confirmar'),
);
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 80));
const focused = () => document.activeElement?.id || 'nothing';
const at = (id: string) => document.getElementById(id)!;

async function withPage(
  run: (page: {
    show: (...content: ReactNode[]) => Promise<void>;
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
    });
  });
}

test('a button disabled while it saves gets the focus back', async () => {
  await withPage(async ({ show, step }) => {
    await show(pay());
    // Browsers drop the focus of a disabled button; happy-dom does not.
    await step(() => at('pay').focus());
    await step(() => at('pay').blur());
    await show(pay(true));
    assert.equal(focused(), 'nothing');
    await show(pay());
    assert.equal(focused(), 'pay');
  });
});

test('a dialog whose opener is gone hands the focus to the title', async () => {
  await withPage(async ({ show, step }) => {
    await show(pay(), confirm);
    await step(() => at('pay').focus());
    await step(() => at('confirm').focus());
    await show();
    assert.equal(focused(), 'title');
  });
});

test('a dialog that closes over its opener returns to it', async () => {
  await withPage(async ({ show, step }) => {
    await show(pay(), confirm);
    await step(() => at('pay').focus());
    await step(() => at('confirm').focus());
    await show(pay());
    assert.equal(focused(), 'pay');
  });
});

test('a new page starts from its title', async () => {
  await withPage(async ({ show, step }) => {
    await show(pay());
    await step(() => at('pay').focus());
    await step(() => window.history.pushState({}, '', '/entradas'));
    await show();
    assert.equal(focused(), 'title');
  });
});

test('focus that was dropped on purpose is left alone', async () => {
  await withPage(async ({ show, step }) => {
    // "Concluído" on the iPhone keyboard blurs the field without a tap.
    await show(pay());
    await step(() => at('pay').focus());
    await step(() => at('pay').blur());
    await show(pay(), h('p', { key: 'toast' }, 'Salvo'));
    assert.equal(focused(), 'nothing');

    // A row that leaves the list: the browser continues from that spot.
    await step(() => at('pay').focus());
    await show();
    assert.equal(focused(), 'nothing');

    // A click on an empty area.
    await show(pay(), confirm);
    await step(() => at('confirm').focus());
    await step(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      at('confirm').blur();
    });
    await show();
    assert.equal(focused(), 'nothing');
  });
});
