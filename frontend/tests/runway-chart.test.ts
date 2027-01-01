import { act, createElement } from 'react';
import { Window } from 'happy-dom';
import assert from 'node:assert/strict';
import test from 'node:test';

import { RunwayChart } from '@/components/dashboard/runway-chart';
import { buildRunway } from '@/lib/runway';

const TODAY = '2026-12-14';

test('the mouse leaving the chart does not reset the day picked by keyboard', async () => {
  const browser = new Window({ url: 'http://localhost:5180/' });
  const globals = {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const leave = (area: Element) =>
    // React builds pointerleave from a pointerout that goes outside.
    area.dispatchEvent(
      new browser.PointerEvent('pointerout', {
        bubbles: true,
        pointerType: 'mouse',
        relatedTarget: browser.document.body,
      }) as unknown as Event,
    );
  try {
    const runway = buildRunway({
      balance: 1000,
      today: TODAY,
      source: {
        expenses: [],
        incomes: [],
        cards: [],
        piggyBanks: [],
        piggyMovements: [],
        assetTransactions: [],
      },
    });
    await act(async () =>
      root.render(createElement(RunwayChart, { runway, today: TODAY })),
    );
    const slider = container.querySelector('input')!;
    const reading = () => slider.getAttribute('aria-valuetext') ?? '';
    await act(async () => slider.focus());
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        browser.HTMLInputElement.prototype,
        'value',
      )!.set!.call(slider, '4');
      slider.dispatchEvent(
        new browser.Event('input', { bubbles: true }) as unknown as Event,
      );
    });
    assert.match(reading(), /18 de dezembro/);

    await act(async () => leave(slider));
    assert.match(reading(), /18 de dezembro/);

    // Without the keyboard on it, leaving clears the reading.
    await act(async () => slider.blur());
    assert.match(reading(), /14 de dezembro/);
  } finally {
    await act(async () => root.unmount());
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await browser.happyDOM.close();
  }
});
