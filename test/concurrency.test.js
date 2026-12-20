'use strict';

/**
 * The hero test.
 *
 * Two volunteers race for overlapping quantities. DynamoDB Local gives us the
 * real transactional condition semantics, so this exercises the real locking path.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const claimsHandler = require('../src/handlers/claims');
const { scanAll } = require('../src/db');

before(h.setup);

test('two overlapping claims: exactly one succeeds and the invariant holds', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const alice = await h.makeUser(h.ROLES.VOLUNTEER, { fullName: 'Alice Volunteer' });
  const ben = await h.makeUser(h.ROLES.VOLUNTEER, { fullName: 'Ben Volunteer' });

  // Fire both at the same moment, without awaiting the first one.
  const [six, five] = await Promise.all([
    h.invoke(
      claimsHandler.create,
      h.event(alice.token, {
        body: { bundleId: bundle.bundleId, quantity: 6 },
        idempotencyKey: `race-alice-${bundle.bundleId}`,
      }),
    ),
    h.invoke(
      claimsHandler.create,
      h.event(ben.token, {
        body: { bundleId: bundle.bundleId, quantity: 5 },
        idempotencyKey: `race-ben-${bundle.bundleId}`,
      }),
    ),
  ]);

  const responses = [six, five];
  const successes = responses.filter((r) => r.status === 201);
  const conflicts = responses.filter((r) => r.status === 409);

  assert.equal(successes.length, 1, 'exactly one claim must succeed');
  assert.equal(conflicts.length, 1, 'exactly one claim must be rejected');
  assert.equal(conflicts[0].body.error.code, 'INSUFFICIENT_STOCK');
  assert.equal(typeof conflicts[0].body.error.availableQuantity, 'number');
  assert.match(conflicts[0].body.error.message, /only 4|only 5/i);

  const winnerClaim = successes[0].body.claim;
  const state = await h.bundleState(bundle.bundleId);

  // No matter which claim won, the loser reserved nothing.
  assert.equal(state.reservedQuantity, winnerClaim.quantity);
  assert.equal(state.availableQuantity, 10 - winnerClaim.quantity);
  assert.ok([4, 5].includes(state.availableQuantity), 'available must be 4 or 5 depending on the winner');
  h.assertInvariant(assert, state, 10);

  // Exactly one claim row exists for this bundle.
  const claims = (await scanAll('Claims')).filter((c) => c.bundleId === bundle.bundleId);
  assert.equal(claims.length, 1);
});

test('three concurrent claims cannot oversell a bundle', async () => {
  const pointId = await h.makePoint();
  const bundle = await h.makeBundle({ pointId, quantity: 10 });
  const volunteers = await Promise.all([
    h.makeUser(h.ROLES.VOLUNTEER),
    h.makeUser(h.ROLES.VOLUNTEER),
    h.makeUser(h.ROLES.VOLUNTEER),
  ]);

  const results = await Promise.all(
    volunteers.map((volunteer, index) =>
      h.invoke(
        claimsHandler.create,
        h.event(volunteer.token, {
          body: { bundleId: bundle.bundleId, quantity: 4 },
          idempotencyKey: `burst-${index}-${bundle.bundleId}`,
        }),
      ),
    ),
  );

  const successes = results.filter((r) => r.status === 201);
  const conflicts = results.filter((r) => r.status === 409);
  assert.equal(successes.length, 2, 'only two 4-unit claims fit in 10 units');
  assert.equal(conflicts.length, 1);

  const state = await h.bundleState(bundle.bundleId);
  assert.equal(state.reservedQuantity, 8);
  assert.equal(state.availableQuantity, 2);
  h.assertInvariant(assert, state, 10);
});
