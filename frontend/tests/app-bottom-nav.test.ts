import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import assert from 'node:assert/strict';
import test from 'node:test';

import { AppBottomNav } from '@/components/layout/app-bottom-nav';
import {
  APP_NAV_ITEMS,
  BOTTOM_NAV_END,
  BOTTOM_NAV_START,
  MORE_NAV_ITEMS,
} from '@/components/layout/nav-items';

function render(path: string) {
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(AppBottomNav, { onQuickEntry: () => undefined }),
    ),
  );
}

test('the phone bar has five places, with the new entry in the middle', () => {
  const places = [...render('/').matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(
    ([, content]) =>
      /aria-label="([^"]*)"/.exec(content!)?.[1] ??
      content!.split(/<[^>]*>/).join(''),
  );
  assert.deepEqual(places, [
    'Início',
    'Calendário',
    'Lançar despesa ou entrada',
    'Despesas',
    'Mais',
  ]);
});

test('the current page is marked, or "Mais" when it lives there', () => {
  const current = (path: string) =>
    [
      ...render(path).matchAll(/<(a|button)[^>]*aria-current="(\w+)"[^>]*>/g),
    ].map(([tag, element, value]) => [
      element === 'a' ? /href="([^"]*)"/.exec(tag)?.[1] : 'Mais',
      value,
    ]);
  assert.deepEqual(current('/'), [['/', 'page']]);
  assert.deepEqual(current('/despesas'), [['/despesas', 'page']]);
  for (const { to } of MORE_NAV_ITEMS) {
    assert.deepEqual(current(to), [['Mais', 'true']], to);
  }
});

test('every sidebar page is reachable on the phone', () => {
  const phone = [...BOTTOM_NAV_START, ...BOTTOM_NAV_END, ...MORE_NAV_ITEMS];
  for (const { to } of APP_NAV_ITEMS) {
    assert.ok(
      phone.some((item) => item.to === to),
      to,
    );
  }
});
