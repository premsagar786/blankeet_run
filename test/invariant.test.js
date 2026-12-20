'use strict';

/**
 * The stock invariant must survive every operation:
 *   quantity = available + reserved + pickedUp + delivered + damaged
 *
 * `pickedUp` is the explicit holding bucket between pickup and shelter receipt.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const claimsHandler = require('../src/handlers/claims');
const deliveriesHandler = require('../src/handlers/deliveries');

before(h.setup);

async function claim(volunteer, bundleId, quantity, key, requestId) {
  const body = { bundleId, quantity };
  if (requestId) body.requestId = requestId;
  return h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, { body, idempotencyKey: `invariant-${key}-${bundleId}` }),
  );
}

test('invariant holds through claim, cancel, pickup, expiry, delivery, and receipt', async () => {
  const world = await h.makeWorld({ quantity: 10 });
  const { bundle } = world;
  const request = await h.makeRequest({
    shelterId: world.shelterId,
    itemType: 'BLANKET',
    requestedQuantity: 1,
  });

  const check = async (label) => {
    const state = await h.bundleState(bundle.bundleId);
    h.assertInvariant(assert, state, 10);
    return state;
  };

  // 1. Claim then cancel.
  const first = await claim(world.volunteer, bundle.bundleId, 4, 'a');
  assert.equal(first.status, 201);
  let state = await check('after claim');
  assert.equal(state.availableQuantity, 6);
  assert.equal(state.reservedQuantity, 4);

  const cancelled = await h.invoke(
    claimsHandler.cancel,
    h.event(world.volunteer.token, { params: { claimId: first.body.claim.claimId } }),
  );
  assert.equal(cancelled.status, 200);
  state = await check('after cancel');
  assert.equal(state.availableQuantity, 10);
  assert.equal(state.reservedQuantity, 0);

  // 2. Claim then pickup: reserved moves to pickedUp.
  const second = await claim(world.volunteer, bundle.bundleId, 3, 'b');
  assert.equal(second.status, 201);
  const pickedUp = await h.invoke(
    claimsHandler.pickup,
    h.event(world.collectionManager.token, { params: { claimId: second.body.claim.claimId } }),
  );
  assert.equal(pickedUp.status, 200);
  state = await check('after pickup');
  assert.equal(state.availableQuantity, 7);
  assert.equal(state.reservedQuantity, 0);
  assert.equal(state.pickedUpQuantity, 3);

  // 3. Claim then expire: reserved goes back to available.
  const third = await claim(world.otherVolunteer, bundle.bundleId, 2, 'c');
  assert.equal(third.status, 201);
  await h.setClaimExpiry(third.body.claim.claimId, new Date(Date.now() - 60_000).toISOString());
  await h.wait(50);
  const expiry = await h.invoke(claimsHandler.expire, h.event(null));
  assert.equal(expiry.status, 200);
  assert.ok(expiry.body.expired >= 1);
  state = await check('after expiry');
  assert.equal(state.availableQuantity, 7);
  assert.equal(state.reservedQuantity, 0);

  // 4. Full delivery lifecycle.
  const fourth = await claim(world.volunteer, bundle.bundleId, 1, 'd', request.requestId);
  assert.equal(fourth.status, 201);
  const deliveryId = fourth.body.delivery.deliveryId;

  const pickup = await h.invoke(
    claimsHandler.pickup,
    h.event(world.collectionManager.token, { params: { claimId: fourth.body.claim.claimId } }),
  );
  assert.equal(pickup.status, 200);
  state = await check('after delivery pickup');
  assert.equal(state.pickedUpQuantity, 4);

  const started = await h.invoke(
    deliveriesHandler.start,
    h.event(world.volunteer.token, { params: { deliveryId } }),
  );
  assert.equal(started.status, 200);
  state = await check('after start');
  assert.equal(state.pickedUpQuantity, 4);
  assert.equal(state.deliveredQuantity, 0);

  const completed = await h.invoke(
    deliveriesHandler.complete,
    h.event(world.volunteer.token, { params: { deliveryId } }),
  );
  assert.equal(completed.status, 200);
  state = await check('after volunteer completion');
  assert.equal(state.pickedUpQuantity, 4, 'stock stays pickedUp until shelter confirms');

  const receipt = await h.invoke(
    deliveriesHandler.confirmReceipt,
    h.event(world.shelterManager.token, { params: { deliveryId } }),
  );
  assert.equal(receipt.status, 200);
  state = await check('after shelter receipt');
  assert.equal(state.pickedUpQuantity, 3);
  assert.equal(state.deliveredQuantity, 1);
  assert.equal(state.availableQuantity, 6);

  const { getItem } = require('../src/db');
  const finalRequest = await getItem('Requests', { requestId: request.requestId });
  assert.equal(finalRequest.fulfilledQuantity, 1);
});
