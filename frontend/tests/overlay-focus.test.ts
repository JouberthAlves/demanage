import { createElement as h } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';

import { withDom } from './dom';

const loadUi = async () => ({
  ...(await import('@/components/ui/alert-dialog')),
  ...(await import('@/components/ui/dialog')),
  ...(await import('@/components/ui/popover')),
});
type Ui = Awaited<ReturnType<typeof loadUi>>;

const opener = h('button', { id: 'opener' }, 'Abrir');

function dialog(
  ui: Ui,
  open: boolean,
  onCloseAutoFocus?: (event: Event) => void,
) {
  const { Dialog, DialogContent, DialogDescription, DialogTitle } = ui;
  return h(Dialog, {
    open,
    children: h(
      DialogContent,
      { onCloseAutoFocus },
      h(DialogTitle, null, 'Título'),
      h(DialogDescription, null, 'Texto'),
    ),
  });
}

function alertDialog(ui: Ui, open: boolean) {
  const { AlertDialog, AlertDialogCancel, AlertDialogContent } = ui;
  const { AlertDialogDescription, AlertDialogTitle } = ui;
  return h(AlertDialog, {
    open,
    children: h(
      AlertDialogContent,
      null,
      h(AlertDialogTitle, null, 'Título'),
      h(AlertDialogDescription, null, 'Texto'),
      h(AlertDialogCancel, null, 'Cancelar'),
    ),
  });
}

for (const [name, build] of [
  ['dialog', dialog],
  ['alert dialog', alertDialog],
] as const) {
  test(`closing a ${name} gives the focus back to its opener`, async () => {
    await withDom(async ({ render, step }) => {
      const ui = await loadUi();
      await render(h('main', null, opener, build(ui, false)));
      await step(() => document.getElementById('opener')!.focus());
      await render(h('main', null, opener, build(ui, true)));
      assert.notEqual(document.activeElement?.id, 'opener');
      await render(h('main', null, opener, build(ui, false)));
      assert.equal(document.activeElement?.id, 'opener');
    });
  });
}

test('a page that places the focus itself keeps the last word', async () => {
  await withDom(async ({ render, step }) => {
    const ui = await loadUi();
    const place = (event: Event) => {
      event.preventDefault();
      document.getElementById('other')!.focus();
    };
    const page = (open: boolean) =>
      h(
        'main',
        null,
        opener,
        h('button', { id: 'other' }),
        dialog(ui, open, place),
      );
    await render(page(false));
    await step(() => document.getElementById('opener')!.focus());
    await render(page(true));
    await render(page(false));
    assert.equal(document.activeElement?.id, 'other');
  });
});

test('closing a popover gives the focus back to its button', async () => {
  await withDom(async ({ render }) => {
    const { Popover, PopoverContent, PopoverTrigger } = await loadUi();
    const page = (open: boolean) =>
      h(Popover, {
        open,
        children: [
          h(PopoverTrigger, { key: 'trigger', id: 'opener' }, 'Data'),
          h(PopoverContent, { key: 'content' }, h('button', null, '1')),
        ],
      });
    await render(page(true));
    assert.notEqual(document.activeElement?.id, 'opener');
    await render(page(false));
    assert.equal(document.activeElement?.id, 'opener');
  });
});
