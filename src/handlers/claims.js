'use strict';

const { handle, json, getBody, getPathParams, getIdempotencyKey } = require('../http');
const { authenticate } = require('../auth');
const claims = require('../services/claims');

const list = handle(async (event) => {
  const user = authenticate(event);
  return json(200, { items: await claims.listClaims(user) });
});

/**
 * POST /claims
 * Idempotency-Key is mandatory. The response is 201 for a new reservation and
 * 200 when the same key is replayed, which makes retries safe.
 */
const create = handle(async (event) => {
  const user = authenticate(event);
  const result = await claims.createClaim(user, {
    body: getBody(event),
    idempotencyKey: getIdempotencyKey(event),
  });
  return json(result.replayed ? 200 : 201, {
    claim: result.claim,
    delivery: result.delivery,
    idempotentReplay: result.replayed,
  });
});

const cancel = handle(async (event) => {
  const user = authenticate(event);
  const { claimId } = getPathParams(event);
  return json(200, await claims.cancelClaim(user, claimId));
});

const pickup = handle(async (event) => {
  const user = authenticate(event);
  const { claimId } = getPathParams(event);
  return json(200, await claims.pickupClaim(user, claimId));
});

/** EventBridge target: release expired CLAIMED reservations. */
const expire = handle(async () => {
  const result = await claims.expireClaims();
  console.log('[expiry]', JSON.stringify(result));
  return json(200, result);
});

module.exports = { list, create, cancel, pickup, expire };
