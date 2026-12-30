import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import test from 'node:test';

import { BalanceHero } from '@/components/dashboard/balance-hero';

function render(balance: number) {
  return renderToStaticMarkup(
    createElement(BalanceHero, { balance, runway: null, today: '2026-12-14' }),
  ).replace(/\s/g, ' ');
}

test('a balance that adds up to zero is never shown as a red minus zero', () => {
  // Received 0.30, spent 0.10 and 0.20: the float result is below zero.
  const html = render(0.3 - (0.1 + 0.2));
  assert.match(html, />R\$ 0,00</);
  assert.doesNotMatch(html, /text-rose-400/);
});

test('one cent below zero is still negative', () => {
  const html = render(-0.01);
  assert.match(html, />-R\$ 0,01</);
  assert.match(html, /text-rose-400/);
});
