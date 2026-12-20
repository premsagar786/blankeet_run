'use strict';

/**
 * Role checks are enforced in the handlers/services, not in the UI.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const inventoryHandler = require('../src/handlers/inventory');
const requestHandler = require('../src/handlers/requests');
const claimsHandler = require('../src/handlers/claims');

before(h.setup);

test('volunteers cannot write inventory', async () => {
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);

  const result = await h.invoke(
    inventoryHandler.create,
    h.event(volunteer.token, {
      body: { itemType: 'BLANKET', quantity: 10, condition: 'NEW' },
    }),
  );

  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'FORBIDDEN');
});

test('shelter managers cannot update another shelter request', async () => {
  const pointId = await h.makePoint();
  const shelterA = await h.makeShelter();
  const shelterB = await h.makeShelter();
  const managerA = await h.makeUser(h.ROLES.SHELTER_MANAGER, { shelterId: shelterA });
  await h.makeBundle({ pointId, quantity: 10 });
  const requestB = await h.makeRequest({ shelterId: shelterB, requestedQuantity: 6 });

  const result = await h.invoke(
    requestHandler.update,
    h.event(managerA.token, {
      params: { requestId: requestB.requestId },
      body: { requestedQuantity: 9 },
    }),
  );

  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'FORBIDDEN');
});

test('collection managers cannot edit another point inventory', async () => {
  const pointA = await h.makePoint();
  const pointB = await h.makePoint();
  const managerA = await h.makeUser(h.ROLES.COLLECTION_MANAGER, { pointId: pointA });
  const bundleB = await h.makeBundle({ pointId: pointB, quantity: 10 });

  const result = await h.invoke(
    inventoryHandler.update,
    h.event(managerA.token, {
      params: { bundleId: bundleB.bundleId },
      body: { addQuantity: 5 },
    }),
  );

  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'FORBIDDEN');
});

test('admins cannot claim stock as volunteers', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const admin = await h.makeUser(h.ROLES.ADMIN);

  const result = await h.invoke(
    claimsHandler.create,
    h.event(admin.token, {
      body: { bundleId: bundle.bundleId, quantity: 1 },
      idempotencyKey: `admin-claim-${bundle.bundleId}`,
    }),
  );

  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'FORBIDDEN');
});

test('volunteers cannot cancel someone else’s claim', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const owner = await h.makeUser(h.ROLES.VOLUNTEER);
  const stranger = await h.makeUser(h.ROLES.VOLUNTEER);

  const claim = await h.invoke(
    claimsHandler.create,
    h.event(owner.token, {
      body: { bundleId: bundle.bundleId, quantity: 3 },
      idempotencyKey: `ownership-${bundle.bundleId}`,
    }),
  );

  const result = await h.invoke(
    claimsHandler.cancel,
    h.event(stranger.token, { params: { claimId: claim.body.claim.claimId } }),
  );

  assert.equal(result.status, 403);
});

test('requests without a bearer token are rejected', async () => {
  const result = await h.invoke(inventoryHandler.list, h.event(null));
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, 'UNAUTHENTICATED');
});

test('a forged token is rejected', async () => {
  const result = await h.invoke(
    inventoryHandler.list,
    h.event('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJoYWNrZXIifQ.not-a-real-signature'),
  );
  assert.equal(result.status, 401);
  assert.equal(result.body.error.code, 'INVALID_TOKEN');
});
