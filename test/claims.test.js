'use strict';

/**
 * Claim lifecycle: cancellation, pickup, expiry, and invalid transitions.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const claimsHandler = require('../src/handlers/claims');
const { getItem } = require('../src/db');

before(h.setup);

/**
 * Release anything an interrupted earlier run left due. The expiry job sweeps
 * the whole table, so a leftover claim would otherwise inflate the counts the
 * expiry test asserts on.
 */
before(async () => {
  await h.invoke(claimsHandler.expire, h.event(null));
});

async function createClaim(volunteer, bundleId, quantity, key, requestId) {
  const body = { bundleId, quantity };
  if (requestId) body.requestId = requestId;
  return h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, { body, idempotencyKey: `claims-${key}-${bundleId}` }),
  );
}

test('cancel releases reserved stock in the same transaction and audits it', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const created = await createClaim(world.volunteer, world.bundle.bundleId, 4, 'cancel');
  assert.equal(created.status, 201);

  const result = await h.invoke(
    claimsHandler.cancel,
    h.event(world.volunteer.token, { params: { claimId: created.body.claim.claimId } }),
  );

  assert.equal(result.status, 200);
  assert.equal(result.body.claim.status, 'CANCELLED');
  assert.equal(result.body.releasedQuantity, 4);

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.availableQuantity, 10);
  assert.equal(state.reservedQuantity, 0);
  h.assertInvariant(assert, state, 10);

  const actions = await h.auditActions(created.body.claim.claimId);
  assert.ok(actions.includes('CLAIM_CREATED'));
  assert.ok(actions.includes('CLAIM_CANCELLED'));
});

test('cancel after pickup is rejected with 409 and does not change stock', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const created = await createClaim(world.volunteer, world.bundle.bundleId, 4, 'late-cancel');

  const pickup = await h.invoke(
    claimsHandler.pickup,
    h.event(world.collectionManager.token, { params: { claimId: created.body.claim.claimId } }),
  );
  assert.equal(pickup.status, 200);

  const result = await h.invoke(
    claimsHandler.cancel,
    h.event(world.volunteer.token, { params: { claimId: created.body.claim.claimId } }),
  );

  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, 'INVALID_TRANSITION');

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.pickedUpQuantity, 4);
  assert.equal(state.availableQuantity, 6);
  assert.equal(state.reservedQuantity, 0);
  h.assertInvariant(assert, state, 10);
});

test('expiry skips claims that were already picked up', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const pickedUpClaim = await createClaim(world.volunteer, world.bundle.bundleId, 3, 'keep');
  const staleClaim = await createClaim(world.otherVolunteer, world.bundle.bundleId, 2, 'stale');

  await h.invoke(
    claimsHandler.pickup,
    h.event(world.collectionManager.token, { params: { claimId: pickedUpClaim.body.claim.claimId } }),
  );

  const past = new Date(Date.now() - 60_000).toISOString();
  await h.setClaimExpiry(pickedUpClaim.body.claim.claimId, past);
  await h.setClaimExpiry(staleClaim.body.claim.claimId, past);
  await h.wait(50);

  const expiry = await h.invoke(claimsHandler.expire, h.event(null));
  assert.equal(expiry.status, 200);
  assert.equal(expiry.body.expired, 1);

  const kept = await getItem('Claims', { claimId: pickedUpClaim.body.claim.claimId });
  const expired = await getItem('Claims', { claimId: staleClaim.body.claim.claimId });
  assert.equal(kept.status, 'PICKED_UP');
  assert.equal(expired.status, 'EXPIRED');

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.availableQuantity, 7);
  assert.equal(state.reservedQuantity, 0);
  assert.equal(state.pickedUpQuantity, 3);
  h.assertInvariant(assert, state, 10);
});

test('pickup after expiry is rejected and leaves stock for the expiry job', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const created = await createClaim(world.volunteer, world.bundle.bundleId, 4, 'expired-pickup');
  await h.setClaimExpiry(created.body.claim.claimId, new Date(Date.now() - 60_000).toISOString());

  const pickup = await h.invoke(
    claimsHandler.pickup,
    h.event(world.collectionManager.token, { params: { claimId: created.body.claim.claimId } }),
  );
  assert.equal(pickup.status, 409);
  assert.equal(pickup.body.error.code, 'CLAIM_EXPIRED');

  let state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.reservedQuantity, 4, 'nothing may be handed over after expiry');
  h.assertInvariant(assert, state, 10);

  await h.wait(50);
  const expiry = await h.invoke(claimsHandler.expire, h.event(null));
  assert.ok(expiry.body.expired >= 1);

  state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.availableQuantity, 10);
  assert.equal(state.reservedQuantity, 0);
  h.assertInvariant(assert, state, 10);
});

test('a collection manager cannot confirm pickup at another point', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const otherPointId = await h.makePoint();
  const otherManager = await h.makeUser(h.ROLES.COLLECTION_MANAGER, { pointId: otherPointId });
  const created = await createClaim(world.volunteer, world.bundle.bundleId, 2, 'other-point');

  const result = await h.invoke(
    claimsHandler.pickup,
    h.event(otherManager.token, { params: { claimId: created.body.claim.claimId } }),
  );

  assert.equal(result.status, 403);
  assert.equal(result.body.error.code, 'FORBIDDEN');

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.reservedQuantity, 2);
});
