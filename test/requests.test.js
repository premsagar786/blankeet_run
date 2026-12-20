'use strict';

/**
 * Request versioning and the mid-delivery change flow.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const claimsHandler = require('../src/handlers/claims');
const requestHandlers = require('../src/handlers/requests');
const deliveryHandlers = require('../src/handlers/deliveries');
const { getItem } = require('../src/db');

before(h.setup);

async function claimForRequest(world, request, quantity, key) {
  return h.invoke(
    claimsHandler.create,
    h.event(world.volunteer.token, {
      body: { bundleId: world.bundle.bundleId, requestId: request.requestId, quantity },
      idempotencyKey: `revision-${key}-${world.bundle.bundleId}`,
    }),
  );
}

test('changing a request flags the linked delivery without touching claim quantities', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const request = await h.makeRequest({ shelterId: world.shelterId, requestedQuantity: 6 });
  const claim = await claimForRequest(world, request, 6, 'flag');
  assert.equal(claim.status, 201);

  const deliveryId = claim.body.delivery.deliveryId;
  const updated = await h.invoke(
    requestHandlers.update,
    h.event(world.shelterManager.token, {
      params: { requestId: request.requestId },
      body: { requestedQuantity: 10 },
    }),
  );

  assert.equal(updated.status, 200);
  assert.equal(updated.body.request.requestVersion, 2);
  assert.deepEqual(updated.body.flaggedDeliveryIds, [deliveryId]);

  const delivery = await getItem('Deliveries', { deliveryId });
  assert.equal(delivery.status, 'NEEDS_REVIEW');
  assert.equal(delivery.requestVersion, 1, 'the delivery keeps the version it was planned against');
  assert.equal(delivery.quantity, 6);

  const storedClaim = await getItem('Claims', { claimId: claim.body.claim.claimId });
  assert.equal(storedClaim.quantity, 6, 'claim quantities must not be rewritten');

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.reservedQuantity, 6);
  assert.equal(state.availableQuantity, 4);
  h.assertInvariant(assert, state, 10);
});

test('admin approves a revision after pickup and plans a supplemental delivery', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const request = await h.makeRequest({ shelterId: world.shelterId, requestedQuantity: 6 });
  const claim = await claimForRequest(world, request, 6, 'approve');
  const deliveryId = claim.body.delivery.deliveryId;

  await h.invoke(
    requestHandlers.update,
    h.event(world.shelterManager.token, {
      params: { requestId: request.requestId },
      body: { requestedQuantity: 10 },
    }),
  );

  const pickup = await h.invoke(
    claimsHandler.pickup,
    h.event(world.collectionManager.token, { params: { claimId: claim.body.claim.claimId } }),
  );
  assert.equal(pickup.status, 200);

  const approval = await h.invoke(
    deliveryHandlers.approveRevision,
    h.event(world.admin.token, { params: { deliveryId } }),
  );

  assert.equal(approval.status, 200);
  assert.equal(approval.body.collectedQuantity, 6);
  assert.equal(approval.body.releasedQuantity, 0);
  assert.equal(approval.body.neededQuantity, 4);
  assert.equal(approval.body.supplementalQuantity, 4);
  assert.equal(approval.body.shortfall, 0);
  assert.equal(approval.body.delivery.status, 'ACTIVE');
  assert.equal(approval.body.supplementalDelivery.quantity, 4);
  assert.equal(approval.body.supplementalDelivery.requestVersion, 2);
  assert.notEqual(approval.body.supplementalDelivery.deliveryId, deliveryId);

  const storedClaim = await getItem('Claims', { claimId: claim.body.claim.claimId });
  assert.equal(storedClaim.quantity, 6);
  assert.equal(storedClaim.status, 'PICKED_UP');

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.availableQuantity, 0);
  assert.equal(state.reservedQuantity, 4);
  assert.equal(state.pickedUpQuantity, 6);
  h.assertInvariant(assert, state, 10);

  const actions = await h.auditActions(deliveryId);
  assert.ok(actions.includes('DELIVERY_NEEDS_REVIEW'));
  assert.ok(actions.includes('DELIVERY_REVISION_APPROVED'));
});

test('admin approval releases uncollected stock and replans at the new version', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const request = await h.makeRequest({ shelterId: world.shelterId, requestedQuantity: 6 });
  const claim = await claimForRequest(world, request, 6, 'release');
  const deliveryId = claim.body.delivery.deliveryId;

  await h.invoke(
    requestHandlers.update,
    h.event(world.shelterManager.token, {
      params: { requestId: request.requestId },
      body: { requestedQuantity: 8 },
    }),
  );

  // Not picked up yet: approval must release the reservation.
  const approval = await h.invoke(
    deliveryHandlers.approveRevision,
    h.event(world.admin.token, { params: { deliveryId } }),
  );

  assert.equal(approval.status, 200);
  assert.equal(approval.body.releasedQuantity, 6);
  assert.equal(approval.body.collectedQuantity, 0);
  assert.equal(approval.body.neededQuantity, 8);
  assert.equal(approval.body.supplementalQuantity, 8);
  assert.equal(approval.body.delivery.status, 'CANCELLED');
  assert.equal(approval.body.supplementalDelivery.quantity, 8);
  assert.equal(approval.body.supplementalDelivery.requestVersion, 2);

  const oldClaim = await getItem('Claims', { claimId: claim.body.claim.claimId });
  assert.equal(oldClaim.status, 'CANCELLED');
  assert.equal(oldClaim.quantity, 6);

  const state = await h.bundleState(world.bundle.bundleId);
  assert.equal(state.availableQuantity, 2);
  assert.equal(state.reservedQuantity, 8);
  h.assertInvariant(assert, state, 10);

  // The cancelled claim released stock exactly once; the new claim holds 8.
  assert.ok(approval.body.supplementalClaim.claimId.startsWith('CLM-'));
});

test('approve-revision rejects deliveries that are not flagged', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const request = await h.makeRequest({ shelterId: world.shelterId, requestedQuantity: 6 });
  const claim = await claimForRequest(world, request, 6, 'not-flagged');

  const result = await h.invoke(
    deliveryHandlers.approveRevision,
    h.event(world.admin.token, { params: { deliveryId: claim.body.delivery.deliveryId } }),
  );

  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, 'NOT_NEEDS_REVIEW');
});
