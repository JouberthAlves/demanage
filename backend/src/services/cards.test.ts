/* eslint-disable simple-import-sort/imports -- db-env precisa ser o primeiro import (define DATABASE_URL antes de carregar @/lib/prisma) */
import '@/test-support/db-env';

import assert from 'node:assert/strict';
import test from 'node:test';

import { AppError } from '@/http/errors';

import { parseCreateCard, parseUpdateCard } from './cards';

const NEW_CARD = { name: 'Nubank', limit: null, closingDay: 18 };
const INVALID_DUE_DAYS = [0, 32, -1, 1.5, '00', '32', 'abc', true, {}];

function isInvalidDueDay(error: unknown) {
  return (
    error instanceof AppError &&
    error.status === 400 &&
    error.message === 'Vencimento inválido. Use um dia entre 01 e 31'
  );
}

test('creating a card accepts an optional due day', () => {
  assert.equal(parseCreateCard({ ...NEW_CARD, dueDay: 25 }).dueDay, 25);
  assert.equal(parseCreateCard({ ...NEW_CARD, dueDay: '05' }).dueDay, 5);
  assert.equal(parseCreateCard({ ...NEW_CARD, dueDay: null }).dueDay, null);
  assert.equal(parseCreateCard(NEW_CARD).dueDay, null);
});

test('updating a card keeps an absent due day and clears a null one', () => {
  assert.equal(parseUpdateCard({ name: 'Nubank' }).dueDay, undefined);
  assert.equal(parseUpdateCard({ dueDay: null }).dueDay, null);
  assert.equal(parseUpdateCard({ dueDay: 31 }).dueDay, 31);
});

test('a due day outside 1..31 is rejected on create and update', () => {
  for (const dueDay of INVALID_DUE_DAYS) {
    assert.throws(
      () => parseCreateCard({ ...NEW_CARD, dueDay }),
      isInvalidDueDay,
    );
    assert.throws(() => parseUpdateCard({ dueDay }), isInvalidDueDay);
  }
});
