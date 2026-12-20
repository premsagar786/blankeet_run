'use strict';

/**
 * Email + password authentication: scrypt hashing, login, and /me refresh.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const { putItem, updateItem } = require('../src/db');
const { hashPassword, verifyPassword } = require('../src/passwords');
const authHandler = require('../src/handlers/auth');

before(h.setup);

function makeAccount(overrides = {}) {
  const userId = h.uid('U-AUTH');
  const email = `${userId.toLowerCase()}@blanketrun.example`;
  const password = 'Correct-Horse-9';
  const user = {
    userId,
    fullName: 'Asha Menon',
    email,
    passwordHash: hashPassword(password),
    role: h.ROLES.VOLUNTEER,
    status: 'ACTIVE',
    ...overrides,
  };
  return { user, email, password };
}

async function putAccount(overrides = {}) {
  const account = makeAccount(overrides);
  await putItem('Users', account.user);
  return account;
}

async function login(email, password) {
  return h.invoke(authHandler.login, h.event(null, { body: { email, password } }));
}

test('password hashes are salted and verify correctly', () => {
  const first = hashPassword('winter-blanket-pass');
  const second = hashPassword('winter-blanket-pass');
  assert.notEqual(first, second);
  assert.match(first, /^scrypt\$\d+\$\d+\$\d+\$/);
  assert.equal(verifyPassword('winter-blanket-pass', first), true);
  assert.equal(verifyPassword('wrong-password', first), false);
  assert.equal(verifyPassword('winter-blanket-pass', 'not-a-hash'), false);
});

test('login is case-insensitive and never returns the password hash', async () => {
  const { user, email, password } = await putAccount();

  const result = await login(`  ${email.toUpperCase()}  `, password);

  assert.equal(result.status, 200);
  assert.equal(result.body.user.userId, user.userId);
  assert.equal(result.body.user.email, email);
  assert.match(result.body.token, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(JSON.stringify(result.body).includes('passwordHash'), false);
  assert.equal(JSON.stringify(result.body).includes('scrypt$'), false);
});

test('wrong password, unknown email, and legacy passwordless accounts fail identically', async () => {
  const { email } = await putAccount();
  const legacyId = h.uid('U-LEGACY');
  await putItem('Users', {
    userId: legacyId,
    fullName: 'Legacy User',
    email: `${legacyId.toLowerCase()}@blanketrun.example`,
    role: h.ROLES.VOLUNTEER,
    status: 'ACTIVE',
  });

  const wrong = await login(email, 'not-the-right-password');
  const unknown = await login('nobody@blanketrun.example', 'not-the-right-password');
  const legacy = await login(`${legacyId.toLowerCase()}@blanketrun.example`, 'any-password');

  for (const result of [wrong, unknown, legacy]) {
    assert.equal(result.status, 401);
    assert.equal(result.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(result.body.error.message, 'Email or password is incorrect.');
  }
});

test('missing credentials are rejected with a validation error', async () => {
  const result = await login('', '');
  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, 'VALIDATION_ERROR');
});

test('a valid token works on /me until the account is deactivated', async () => {
  const { user, email, password } = await putAccount();
  const signedIn = await login(email, password);

  const me = await h.invoke(authHandler.me, h.event(signedIn.body.token));
  assert.equal(me.status, 200);
  assert.equal(me.body.user.userId, user.userId);
  assert.equal(me.body.user.role, h.ROLES.VOLUNTEER);

  await updateItem(
    'Users',
    { userId: user.userId },
    {
      UpdateExpression: 'SET #status = :inactive',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':inactive': 'INACTIVE' },
    },
  );

  const afterDeactivation = await h.invoke(authHandler.me, h.event(signedIn.body.token));
  assert.equal(afterDeactivation.status, 401);
  assert.equal(afterDeactivation.body.error.code, 'INVALID_USER');

  const blockedLogin = await login(email, password);
  assert.equal(blockedLogin.status, 403);
  assert.equal(blockedLogin.body.error.code, 'ACCOUNT_INACTIVE');
});

test('unknown auth routes return 404', async () => {
  const { handler } = require('../src/handlers/router');
  const response = await handler({
    requestContext: { http: { method: 'GET' } },
    rawPath: '/auth/accounts',
    headers: {},
  });
  assert.equal(response.statusCode, 404);
});
