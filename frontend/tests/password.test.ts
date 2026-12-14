import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailError, nameError, passwordError, passwordLevel, passwordRules } from '../src/app/core/password-policy';

const ctx = { email: 'john.carter@demo.55', name: 'John Carter' };

test('length limits', () => {
  assert.match(passwordError('')!, /at least 8/);
  assert.match(passwordError('a1b2c3d')!, /at least 8/);
  assert.equal(passwordError('a1b2c3d4'), null);
  assert.equal(passwordError('a1'.repeat(64)), null, '128 is allowed');
  assert.match(passwordError('a1'.repeat(64) + 'x')!, /at most 128/);
});

test('needs a letter and a number, but no forced symbols', () => {
  assert.match(passwordError('abcdefghij')!, /letter and one number/);
  assert.match(passwordError('1234509876')!, /letter and one number/);
  assert.equal(passwordError('river7stone'), null);
  assert.equal(passwordError('Ünïcode7pass'), null, 'non-English letters count');
});

test('common and guessable passwords are refused', () => {
  for (const pw of ['password1', 'Password123', 'P@ssw0rd', 'passw0rd', 'abcd1234', 'Test@1234', 'aaaaaaaa1'.slice(0, 8) + 'a', '11111111'])
    assert.ok(passwordError(pw), `${pw} should be refused`);
});

test('name and email are refused inside the password', () => {
  assert.match(passwordError('carter2026', ctx)!, /name or email/);
  assert.match(passwordError('xjohn.carter9', ctx)!, /name or email/);
  assert.equal(passwordError('blue7harbour', ctx), null);
});

test('spaces are allowed (passphrases)', () => {
  assert.equal(passwordError('green tea at 9'), null);
});

test('checklist and meter agree with the error', () => {
  for (const pw of ['', 'short1', 'password1', 'river7stone', 'River7stone!long']) {
    const allOk = passwordRules(pw, ctx).every(r => r.ok);
    assert.equal(allOk, passwordError(pw, ctx) === null, pw);
    assert.equal(passwordLevel(pw, ctx) > 1, allOk, pw);
  }
  assert.equal(passwordLevel('River7stone!long', ctx), 4);
});

test('email check', () => {
  for (const ok of ['a@b.co', 'first.last+tag@fiftyfivetech.io']) assert.equal(emailError(ok), null, ok);
  for (const bad of ['', 'a@b', 'a b@c.co', '@b.co', 'a@@b.co', 'a@b..co', 'a@b.c', `${'x'.repeat(65)}@b.co`]) assert.ok(emailError(bad), bad);
});

test('name check', () => {
  assert.equal(nameError(' Asha Rao '), null);
  assert.ok(nameError('   '));
  assert.ok(nameError('x'.repeat(101)));
  assert.ok(nameError('<script>'));
});
