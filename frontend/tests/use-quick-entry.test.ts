import { createElement as h, useState } from 'react';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import assert from 'node:assert/strict';
import test from 'node:test';

import type { useQuickEntry } from '@/components/quick-entry/use-quick-entry';
import { api } from '@/lib/api';
import { listCards } from '@/lib/cards-api';

import { withDom } from './dom';

type Sent = { method: string; url: string; body: Record<string, unknown> };

const CARD = {
  id: 'c1',
  name: 'Nubank',
  limit: '3000.00',
  closingDay: 8,
  dueDay: 15,
  expiresAt: null,
  lastInvoicedOn: null,
  createdAt: '2026-01-01T12:00:00.000Z',
};

/** Answers every read, and records every write before `onWrite` answers it. */
async function withApi(
  onWrite: (config: InternalAxiosRequestConfig) => Promise<unknown>,
  run: (sent: Sent[]) => Promise<void>,
) {
  const originalAdapter = api.defaults.adapter;
  const sent: Sent[] = [];
  api.defaults.adapter = async (config) => {
    let data: unknown = config.url === '/cards' ? [CARD] : [];
    if (config.method !== 'get' && config.url !== '/cards/process-billing') {
      sent.push({
        method: config.method!,
        url: config.url!,
        body: JSON.parse(config.data as string),
      });
      data = await onWrite(config);
    }
    return { data, config, status: 200, statusText: 'OK', headers: {} };
  };
  try {
    await run(sent);
  } finally {
    api.defaults.adapter = originalAdapter;
  }
}

/** The hook with its text kept outside, as the dialog does. */
async function mountHook(initial: string) {
  const { useQuickEntry: useHook } =
    await import('@/components/quick-entry/use-quick-entry');
  const state = { text: initial } as {
    text: string;
    q: ReturnType<typeof useQuickEntry>;
  };
  function Probe() {
    const [text, onTextChange] = useState(initial);
    const q = useHook({ open: true, text, onTextChange });
    Object.assign(state, { text, q });
    return null;
  }
  return { state, node: h(Probe) };
}

const offline = async (config: InternalAxiosRequestConfig) => {
  throw new AxiosError('Network Error', 'ERR_NETWORK', config);
};

test('repeated saves create one expense and clear the sentence', async () => {
  const created = { id: 'e1', name: 'Uber', amount: '18.00' };
  await withApi(
    async () => created,
    (sent) =>
      withDom(async ({ render, step }) => {
        const { state, node } = await mountHook('uber 18');
        await render(node);
        assert.equal(state.q.canSave, true);
        const { save } = state.q;
        const results: boolean[] = [];
        await step(async () => {
          results.push(...(await Promise.all([save(), save()])));
        });
        assert.deepEqual(results, [true, false]);
        assert.equal(sent.length, 1);
        assert.equal(sent[0]?.url, '/expenses');
        assert.equal(sent[0]?.body.amount, 18);
        assert.equal(state.text, '');
        assert.equal(state.q.savedMessage, 'Despesa salva');
      }),
  );
});

test('money already received is confirmed on the day it came in', async () => {
  await withApi(
    async (config) => ({
      ...(JSON.parse(config.data as string) as object),
      id: 'i1',
      type: 'outro',
      createdAt: '2026-12-14T15:00:00.000Z',
      updatedAt: '2026-12-14T15:00:00.000Z',
    }),
    (sent) =>
      withDom(async ({ render, step }) => {
        const { state, node } = await mountHook('recebi 100 do bico');
        await render(node);
        await step(() => state.q.save());
        assert.deepEqual(
          sent.map((request) => request.url),
          ['/entries', '/entries/i1/receipt-state'],
        );
        assert.equal(sent[1]?.body.state, 'received');
        assert.equal(sent[1]?.body.receivedOn, sent[0]?.body.date);
        assert.equal(state.text, '');
      }),
  );
});

test('offline, a save fails right away and keeps the sentence', async () => {
  await withApi(offline, (sent) =>
    withDom(async ({ render, step }) => {
      const { onlineManager } = await import('@tanstack/react-query');
      const { state, node } = await mountHook('uber 18');
      await render(node);
      try {
        onlineManager.setOnline(false);
        await step(() => void state.q.save());
        assert.equal(sent.length, 1);
        assert.equal(state.q.saving, false);
        assert.match(state.q.saveError!, /Seu texto continua aqui/);
        assert.equal(state.text, 'uber 18');
      } finally {
        // Back online nothing is sent by itself: only the person repeats it.
        await step(() => onlineManager.setOnline(true));
      }
      assert.equal(sent.length, 1);
    }),
  );
});

test('a session that expires while saving does not promise to keep the text', async () => {
  let fail = () => {};
  await withApi(
    (config) =>
      new Promise((_resolve, reject) => {
        fail = () => reject(new AxiosError('401', 'ERR_BAD_REQUEST', config));
      }),
    () =>
      withDom(async ({ render, type, submit, step }) => {
        const { toast } = await import('sonner');
        const { QuickEntry } =
          await import('@/components/quick-entry/quick-entry');
        const before = toast.getHistory().length;
        await render(
          h(QuickEntry, { open: true, onOpenChange: () => undefined }),
        );
        const input = 'input[placeholder="mercado 45,90 ontem"]';
        await type(input, 'uber 18');
        await submit(input);
        await render(null);
        await step(() => fail());
        const [message, ...others] = toast.getHistory().slice(before);
        assert.equal(others.length, 0);
        assert.match(
          String(message && 'title' in message && message.title),
          /Sua sessão expirou/,
        );
      }),
  );
});

test('the due day of a card survives the trip from the API', async () => {
  await withApi(offline, async () => {
    const [card] = await listCards();
    assert.equal(card?.dueDay, 15);
  });
});
