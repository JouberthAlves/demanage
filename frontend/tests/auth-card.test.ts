import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import assert from 'node:assert/strict';
import test from 'node:test';

import { AuthCard } from '@/components/auth/auth-card';
import { PasswordFields } from '@/components/auth/password-fields';

test('sign-in screens have one title inside the main area, in plain words', () => {
  const html = renderToStaticMarkup(
    createElement(AuthCard, {
      brandTitle: 'deManage',
      brandSubtitle: 'Suas finanças, no controle',
      title: 'Criar conta',
      description: 'Cadastre-se',
      children: createElement(PasswordFields, {
        idPrefix: 'register',
        password: '',
        confirmPassword: '',
        confirmError: null,
        onPasswordChange: () => undefined,
        onConfirmPasswordChange: () => undefined,
      }),
    }),
  );
  assert.match(html, /<main[^>]*>.*<h1>Criar conta<\/h1>.*<\/main>/);
  assert.equal(html.split('<h1').length, 2);
  assert.match(html, /Use pelo menos 12 caracteres\./);
  assert.doesNotMatch(html, /bytes|UTF-8/);
});
