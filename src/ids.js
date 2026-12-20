'use strict';

const crypto = require('crypto');

/** Human-readable, collision-resistant IDs. */
function makeId(prefix, bytes = 8) {
  return `${prefix}-${crypto.randomBytes(bytes).toString('hex').toUpperCase()}`;
}

/**
 * Claims are keyed deterministically from (volunteer, idempotency key).
 * That makes duplicate submissions resolve to the same claim row even when
 * two requests race: only one Put can succeed.
 */
function claimIdFor(volunteerId, idempotencyKey) {
  const digest = crypto
    .createHash('sha256')
    .update(`${volunteerId}|${idempotencyKey}`)
    .digest('hex')
    .slice(0, 24)
    .toUpperCase();
  return `CLM-${digest}`;
}

module.exports = { makeId, claimIdFor };
