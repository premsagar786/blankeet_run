'use strict';

/**
 * Retries must be safe. The Idempotency-Key is part of the claim identity, so
 * a duplicate submission finds the existing row instead of reserving twice.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const claimsHandler = require('../src/handlers/claims');
const { scanAll } = require('../src/db');

before(h.setup);

test('the same idempotency key twice returns one claim and one reservation', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);
  const key = `idem-sequential-${bundle.bundleId}`;

  const first = await h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, {
      body: { bundleId: bundle.bundleId, quantity: 3 },
      idempotencyKey: key,
    }),
  );
  const second = await h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, {
      body: { bundleId: bundle.bundleId, quantity: 3 },
      idempotencyKey: key,
    }),
  );

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.idempotentReplay, true);
  assert.equal(second.body.claim.claimId, first.body.claim.claimId);

  const state = await h.bundleState(bundle.bundleId);
  assert.equal(state.availableQuantity, 7);
  assert.equal(state.reservedQuantity, 3);
  h.assertInvariant(assert, state, 10);

  const claims = (await scanAll('Claims')).filter((c) => c.bundleId === bundle.bundleId);
  assert.equal(claims.length, 1);
});

test('concurrent duplicate submissions still create one reservation', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);
  const key = `idem-concurrent-${bundle.bundleId}`;

  const makeRequest = () =>
    h.invoke(
      claimsHandler.create,
      h.event(volunteer.token, {
        body: { bundleId: bundle.bundleId, quantity: 4 },
        idempotencyKey: key,
      }),
    );

  const results = await Promise.all([makeRequest(), makeRequest()]);

  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  assert.equal(results[0].body.claim.claimId, results[1].body.claim.claimId);

  const state = await h.bundleState(bundle.bundleId);
  assert.equal(state.availableQuantity, 6);
  assert.equal(state.reservedQuantity, 4);
  h.assertInvariant(assert, state, 10);

  const claims = (await scanAll('Claims')).filter((c) => c.bundleId === bundle.bundleId);
  assert.equal(claims.length, 1);
});

test('different idempotency keys reserve separately', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);

  const first = await h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, {
      body: { bundleId: bundle.bundleId, quantity: 2 },
      idempotencyKey: `idem-a-${bundle.bundleId}`,
    }),
  );
  const second = await h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, {
      body: { bundleId: bundle.bundleId, quantity: 2 },
      idempotencyKey: `idem-b-${bundle.bundleId}`,
    }),
  );

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.body.claim.claimId, second.body.claim.claimId);

  const state = await h.bundleState(bundle.bundleId);
  assert.equal(state.reservedQuantity, 4);
  assert.equal(state.availableQuantity, 6);
  h.assertInvariant(assert, state, 10);
});

test('a missing Idempotency-Key is rejected before touching stock', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);

  const result = await h.invoke(
    claimsHandler.create,
    h.event(volunteer.token, { body: { bundleId: bundle.bundleId, quantity: 1 } }),
  );

  assert.equal(result.status, 400);
  assert.equal(result.body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');

  const state = await h.bundleState(bundle.bundleId);
  assert.equal(state.availableQuantity, 10);
  assert.equal(state.reservedQuantity, 0);
});
