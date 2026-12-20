'use strict';

/**
 * Admin-managed volunteer onboarding: create, list, deactivate, reactivate.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const usersHandler = require('../src/handlers/users');
const authHandler = require('../src/handlers/auth');
const { getItem, scanAll } = require('../src/db');

before(async () => {
  await h.setup();
  await h.clearData();
});

function newVolunteerBody(overrides = {}) {
  const tag = h.uid('vol').toLowerCase().replace(/[^a-z0-9]/g, '');
  return {
    fullName: 'Meera Nair',
    email: `${tag}@blanketrun.example`,
    password: 'Winter-Warmth-26',
    ...overrides,
  };
}

async function login(email, password) {
  return h.invoke(authHandler.login, h.event(null, { body: { email, password } }));
}

test('admin creates a volunteer who can sign in, and the password hash never leaves the API', async () => {
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const body = newVolunteerBody();

  const created = await h.invoke(usersHandler.create, h.event(admin.token, { body }));
  assert.equal(created.status, 201);
  assert.equal(created.body.user.role, h.ROLES.VOLUNTEER);
  assert.equal(created.body.user.status, 'ACTIVE');
  assert.equal(created.body.user.email, body.email.toLowerCase());
  assert.equal(JSON.stringify(created.body).includes('passwordHash'), false);
  assert.equal(JSON.stringify(created.body).includes('scrypt$'), false);

  const stored = await getItem('Users', { userId: created.body.user.userId });
  assert.match(stored.passwordHash, /^scrypt\$/);
  assert.equal(stored.createdBy, admin.user.userId);

  const signedIn = await login(body.email, body.password);
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.body.user.role, h.ROLES.VOLUNTEER);
  assert.equal(signedIn.body.user.userId, created.body.user.userId);

  const me = await h.invoke(authHandler.me, h.event(signedIn.body.token));
  assert.equal(me.status, 200);
  assert.equal(me.body.user.fullName, body.fullName);

  const audit = await h.auditFor(created.body.user.userId);
  const entry = audit.find((log) => log.action === 'USER_CREATED');
  assert.ok(entry, 'USER_CREATED audit entry written');
  assert.equal(entry.entityType, 'User');
  assert.equal(entry.performedBy, admin.user.userId);
  assert.equal(JSON.stringify(entry).includes('scrypt$'), false);
  assert.equal(JSON.stringify(entry).includes(body.password), false);
});

test('admin lists accounts, optionally filtered to volunteers, without password hashes', async () => {
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);
  await h.makeUser(h.ROLES.COLLECTION_MANAGER);

  const all = await h.invoke(usersHandler.list, h.event(admin.token));
  assert.equal(all.status, 200);
  assert.ok(all.body.items.length >= 4);
  assert.equal(JSON.stringify(all.body).includes('passwordHash'), false);

  const volunteers = await h.invoke(usersHandler.list, h.event(admin.token, { query: { role: 'VOLUNTEER' } }));
  assert.equal(volunteers.status, 200);
  assert.ok(volunteers.body.items.length >= 1);
  assert.ok(volunteers.body.items.every((item) => item.role === 'VOLUNTEER'));
  assert.ok(volunteers.body.items.some((item) => item.userId === volunteer.user.userId));

  const invalid = await h.invoke(usersHandler.list, h.event(admin.token, { query: { role: 'SUPERUSER' } }));
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
});

test('only admins can list, create, or change volunteer accounts', async () => {
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);
  const manager = await h.makeUser(h.ROLES.COLLECTION_MANAGER);
  const shelter = await h.makeUser(h.ROLES.SHELTER_MANAGER);

  for (const actor of [volunteer, manager, shelter]) {
    const list = await h.invoke(usersHandler.list, h.event(actor.token));
    assert.equal(list.status, 403);
    assert.equal(list.body.error.code, 'FORBIDDEN');

    const create = await h.invoke(usersHandler.create, h.event(actor.token, { body: newVolunteerBody() }));
    assert.equal(create.status, 403);
    assert.equal(create.body.error.code, 'FORBIDDEN');

    const update = await h.invoke(
      usersHandler.update,
      h.event(actor.token, { params: { userId: volunteer.user.userId }, body: { status: 'INACTIVE' } }),
    );
    assert.equal(update.status, 403);
  }

  const anonymous = await h.invoke(usersHandler.list, h.event(null));
  assert.equal(anonymous.status, 401);

  const anonymousCreate = await h.invoke(usersHandler.create, h.event(null, { body: newVolunteerBody() }));
  assert.equal(anonymousCreate.status, 401);

  // Sanity: the admin can still do the same operations.
  const adminCreate = await h.invoke(usersHandler.create, h.event(admin.token, { body: newVolunteerBody() }));
  assert.equal(adminCreate.status, 201);
});

test('volunteer creation validates input and rejects duplicate emails case-insensitively', async () => {
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const body = newVolunteerBody();

  const cases = [
    { ...body, fullName: '   ' },
    { ...body, email: 'not-an-email' },
    { ...body, email: '' },
    { ...body, password: 'short' },
    { ...body, role: 'ADMIN' },
  ];
  for (const invalid of cases) {
    const result = await h.invoke(usersHandler.create, h.event(admin.token, { body: invalid }));
    assert.equal(result.status, 400, `expected 400 for ${JSON.stringify(invalid)}`);
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }

  const first = await h.invoke(usersHandler.create, h.event(admin.token, { body }));
  assert.equal(first.status, 201);

  const duplicate = await h.invoke(
    usersHandler.create,
    h.event(admin.token, { body: { ...body, email: `  ${body.email.toUpperCase()} ` } }),
  );
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'EMAIL_IN_USE');

  // No orphaned duplicate account or audit entry was written.
  const users = (await scanAll('Users')).filter((u) => u.email === body.email.toLowerCase());
  assert.equal(users.length, 1);
});

test('deactivating a volunteer blocks login and existing tokens; reactivating restores access', async () => {
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const body = newVolunteerBody();
  const created = await h.invoke(usersHandler.create, h.event(admin.token, { body }));
  const userId = created.body.user.userId;
  const signedIn = await login(body.email, body.password);
  assert.equal(signedIn.status, 200);

  const deactivated = await h.invoke(
    usersHandler.update,
    h.event(admin.token, { params: { userId }, body: { status: 'INACTIVE' } }),
  );
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.user.status, 'INACTIVE');

  const blockedLogin = await login(body.email, body.password);
  assert.equal(blockedLogin.status, 403);
  assert.equal(blockedLogin.body.error.code, 'ACCOUNT_INACTIVE');

  const blockedMe = await h.invoke(authHandler.me, h.event(signedIn.body.token));
  assert.equal(blockedMe.status, 401);
  assert.equal(blockedMe.body.error.code, 'INVALID_USER');

  const reactivated = await h.invoke(
    usersHandler.update,
    h.event(admin.token, { params: { userId }, body: { status: 'ACTIVE' } }),
  );
  assert.equal(reactivated.status, 200);
  assert.equal(reactivated.body.user.status, 'ACTIVE');

  const restoredLogin = await login(body.email, body.password);
  assert.equal(restoredLogin.status, 200);

  const audit = await h.auditFor(userId);
  assert.deepEqual(
    audit.map((log) => log.action).sort(),
    ['USER_CREATED', 'USER_STATUS_CHANGED', 'USER_STATUS_CHANGED'],
  );
  const change = audit.find((log) => log.action === 'USER_STATUS_CHANGED');
  assert.equal(change.performedBy, admin.user.userId);
  assert.equal(JSON.stringify(change).includes('scrypt$'), false);
});

test('status updates only apply to volunteers and validate the target and status', async () => {
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);

  const onAdmin = await h.invoke(
    usersHandler.update,
    h.event(admin.token, { params: { userId: admin.user.userId }, body: { status: 'INACTIVE' } }),
  );
  assert.equal(onAdmin.status, 403);
  assert.equal(onAdmin.body.error.code, 'FORBIDDEN');

  const missing = await h.invoke(
    usersHandler.update,
    h.event(admin.token, { params: { userId: 'U-DOES-NOT-EXIST' }, body: { status: 'INACTIVE' } }),
  );
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'USER_NOT_FOUND');

  const badStatus = await h.invoke(
    usersHandler.update,
    h.event(admin.token, { params: { userId: volunteer.user.userId }, body: { status: 'ARCHIVED' } }),
  );
  assert.equal(badStatus.status, 400);
  assert.equal(badStatus.body.error.code, 'VALIDATION_ERROR');

  // Admin is still active and unaffected.
  const adminRecord = await getItem('Users', { userId: admin.user.userId });
  assert.equal(adminRecord.status, 'ACTIVE');
});

test('router exposes the admin user routes', async () => {
  const { handler } = require('../src/handlers/router');
  const admin = await h.makeUser(h.ROLES.ADMIN);

  const listed = await handler({
    requestContext: { http: { method: 'GET' } },
    rawPath: '/users',
    path: '/users',
    queryStringParameters: { role: 'VOLUNTEER' },
    headers: { authorization: `Bearer ${admin.token}` },
  });
  assert.equal(listed.statusCode, 200);

  const created = await handler({
    requestContext: { http: { method: 'POST' } },
    rawPath: '/users',
    path: '/users',
    headers: { authorization: `Bearer ${admin.token}` },
    body: JSON.stringify(newVolunteerBody()),
  });
  assert.equal(created.statusCode, 201);
  const parsed = JSON.parse(created.body);
  const userId = parsed.user.userId;

  const patched = await handler({
    requestContext: { http: { method: 'PATCH' } },
    rawPath: `/users/${userId}`,
    path: `/users/${userId}`,
    pathParameters: { userId },
    headers: { authorization: `Bearer ${admin.token}` },
    body: JSON.stringify({ status: 'INACTIVE' }),
  });
  assert.equal(patched.statusCode, 200);
  assert.equal(JSON.parse(patched.body).user.status, 'INACTIVE');
});
