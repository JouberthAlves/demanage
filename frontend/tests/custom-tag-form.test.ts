import { createElement as h } from 'react';
import assert from 'node:assert/strict';
import test from 'node:test';

import { api } from '@/lib/api';

import { withDom } from './dom';

test('creating a tag never submits the form it was opened from', async () => {
  const originalAdapter = api.defaults.adapter;
  const sent: string[] = [];
  const created: string[] = [];
  let outerSubmits = 0;
  api.defaults.adapter = async (config) => {
    if (config.method === 'post') sent.push(config.url!);
    const data = { id: 't1', scope: 'expense', name: 'Pets', color: '#60A5FA' };
    return { data, config, status: 200, statusText: 'OK', headers: {} };
  };
  try {
    await withDom(async ({ render, type, submit }) => {
      const { CustomTagFormDialog } =
        await import('@/components/shared/custom-tag-form-dialog');
      await render(
        h(
          'form',
          {
            onSubmit: (event) => {
              event.preventDefault();
              outerSubmits += 1;
            },
          },
          h(CustomTagFormDialog, {
            open: true,
            onOpenChange: () => undefined,
            scope: 'expense',
            onCreated: (tag) => created.push(tag.name),
          }),
        ),
      );
      await type('#custom-tag-name', 'Pets');
      await submit('#custom-tag-name');
      assert.deepEqual(sent, ['/custom-tags']);
      assert.deepEqual(created, ['Pets']);
      assert.equal(outerSubmits, 0);
    });
  } finally {
    api.defaults.adapter = originalAdapter;
  }
});
