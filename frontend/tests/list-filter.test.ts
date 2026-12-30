import assert from 'node:assert/strict';
import test from 'node:test';

import { matchesListFilter, resolveFilterValue } from '@/lib/list-filter';

test('list filter matches name and category or custom tag', () => {
  const item = { name: 'Conta de Luz' };
  assert.equal(matchesListFilter(item, 'outro', ' luz ', 'all'), true);
  assert.equal(matchesListFilter(item, 'outro', 'água', 'all'), false);
  assert.equal(matchesListFilter(item, 'outro', '', 'divida'), false);
  const tagged = { ...item, customTagId: 't1' };
  assert.equal(matchesListFilter(tagged, 'outro', '', 'tag:t1'), true);
  assert.equal(matchesListFilter(tagged, 'outro', '', 'outro'), false);
});

test('unknown filter values from the address fall back to the default', () => {
  const options = ['outro', 'tag:t1'];
  assert.equal(resolveFilterValue('', options, 'all'), 'all');
  assert.equal(resolveFilterValue('outro', options, 'all'), 'outro');
  assert.equal(resolveFilterValue('xyz', options, 'all'), 'all');
  assert.equal(resolveFilterValue('tag:t9', options, 'all'), 'all');
  assert.equal(resolveFilterValue('tag:t9', [], 'all', false), 'tag:t9');
});
