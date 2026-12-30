import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import test from 'node:test';

import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Select, SelectTrigger } from '@/components/ui/select';

const classesOf = (element: ReactElement) =>
  /class="([^"]*focus-visible[^"]*)"/
    .exec(renderToStaticMarkup(element))![1]!
    .split(' ');

test('a ticked checkbox, white on its own, shows the focus with a gap', () => {
  const classes = classesOf(h(Checkbox, { defaultChecked: true }));
  assert.ok(classes.includes('focus-visible:ring-offset-2'));
  assert.ok(classes.includes('focus-visible:ring-ring'));
});

for (const [name, element] of [
  ['input', h(Input)],
  ['select', h(Select, { children: h(SelectTrigger) })],
  ['date', h(DatePicker, { value: '', onValueChange: () => undefined })],
] as const) {
  test(`the focus still shows on a ${name} marked with an error`, () => {
    // Without it the red ring of the error hides where the keyboard is.
    assert.ok(
      classesOf(element).includes(
        'dark:aria-invalid:focus-visible:border-ring',
      ),
    );
  });
}
