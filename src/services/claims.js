'use strict';

/**
 * Claims: the heart of the app.
 *
 * The invariant we protect is that a bundle can never be double-claimed, even
 * when two volunteers submit at the same instant. Stock moves out of
 * `availableQuantity` inside the same DynamoDB transaction that creates the
 * claim, guarded by a condition on the current quantity.
 */

const config = require('../config');
const { getItem, tables, queryAll, scanAll, transactWrite } = require('../db');
const {
  ApiError,
  requireRole,
  requireString,
  requireInt,
} = require('../http');
const {
  ROLES,
  CLAIM_STATUS,
  DELIVERY_STATUS,
  canTransition,
  COLLECTED_CLAIM_STATUSES,
} = require('../constants');
const { claimIdFor, makeId } = require('../ids');
const { auditPut, nowIso } = require('../audit');
const { isTransactionCanceled, reasonCode } = require('../transactions');

function isExpired(claim, now = new Date()) {
  return claim.status === CLAIM_STATUS.CLAIMED && claim.expiresAt <= now.toISOString();
}

function withExpiryFlag(claim) {
  return { ...claim, expired: isExpired(claim) };
}

function byNewest(a, b) {
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

async function getClaim(claimId) {
  const claim = await getItem('Claims', { claimId });
  if (!claim) throw new ApiError(404, 'CLAIM_NOT_FOUND', 'That claim does not exist.');
  return claim;
}

/**
 * Create a claim and reserve stock atomically.
 *
 * Transaction layout (indexes are used to translate failures):
 *   0. Update Inventory   available -= qty, reserved += qty   (condition: available >= qty)
 *   1. Put Claim          (condition: attribute_not_exists)
 *   2. Put Delivery       (only when linked to a shelter request)
 *   3. Check Request      requestVersion unchanged (only when linked)
 *   4. Put AuditLog
 *
 * `performedBy` lets the admin revision flow reuse this exact reservation
 * logic while attributing the action to the admin.
 */
async function createClaim(volunteer, { body, idempotencyKey, performedBy }) {
  requireRole(volunteer, [ROLES.VOLUNTEER]);

  if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Provide an Idempotency-Key header (8-128 characters).');
  }

  const bundleId = requireString(body.bundleId, 'bundleId', { max: 100 });
  const quantity = requireInt(body.quantity, 'quantity', { min: 1, max: 10000 });
  const requestId = body.requestId
    ? requireString(body.requestId, 'requestId', { max: 100 })
    : null;

  const claimId = claimIdFor(volunteer.userId, idempotencyKey);

  // Replay path: the same volunteer + key already produced a claim.
  const existing = await getItem('Claims', { claimId });
  if (existing) {
    const delivery = existing.deliveryId
      ? await getItem('Deliveries', { deliveryId: existing.deliveryId })
      : null;
    return { claim: withExpiryFlag(existing), delivery, replayed: true };
  }

  const bundle = await getItem('Inventory', { bundleId });
  if (!bundle) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'That bundle does not exist.');
  if (bundle.status !== 'ACTIVE') {
    throw new ApiError(409, 'BUNDLE_INACTIVE', 'That bundle is no longer available.');
  }
  if (bundle.itemType && body.itemType && body.itemType !== bundle.itemType) {
    throw new ApiError(400, 'ITEM_TYPE_MISMATCH', 'Claim item type does not match the bundle.');
  }

  let request = null;
  if (requestId) {
    request = await getItem('Requests', { requestId });
    if (!request) throw new ApiError(404, 'REQUEST_NOT_FOUND', 'That shelter request does not exist.');
    if (request.itemType !== bundle.itemType) {
      throw new ApiError(400, 'ITEM_TYPE_MISMATCH', 'The bundle and request must be for the same item type.');
    }
    const remaining = Math.max(0, request.requestedQuantity - (request.fulfilledQuantity || 0));
    if (remaining === 0) {
      throw new ApiError(409, 'REQUEST_FULFILLED', 'That shelter request is already fulfilled.');
    }
    if (quantity > remaining) {
      throw new ApiError(400, 'VALIDATION_ERROR', `quantity cannot exceed the request's remaining need (${remaining}).`, {
        field: 'quantity',
        remaining,
      });
    }
  }

  const now = nowIso();
  const expiresAt = new Date(Date.now() + config.claimTtlMinutes * 60 * 1000).toISOString();
  const deliveryId = request ? makeId('DLV') : null;

  const claim = {
    claimId,
    bundleId,
    // requestId is a GSI key: a null value is rejected by DynamoDB, so the
    // attribute must be absent for claims that are not tied to a request.
    ...(requestId ? { requestId } : {}),
    volunteerId: volunteer.userId,
    volunteerName: volunteer.fullName,
    itemType: bundle.itemType,
    pointId: bundle.pointId,
    quantity,
    status: CLAIM_STATUS.CLAIMED,
    expiresAt,
    idempotencyKey,
    ...(deliveryId ? { deliveryId } : {}),
    createdAt: now,
    updatedAt: now,
  };
  // Omit null keys so sparse GSIs stay sparse.
  if (request) claim.shelterId = request.shelterId;

  const delivery = request
    ? {
        deliveryId,
        claimId,
        requestId,
        shelterId: request.shelterId,
        shelterName: request.shelterName,
        volunteerId: volunteer.userId,
        volunteerName: volunteer.fullName,
        pointId: bundle.pointId,
        pointName: bundle.pointName,
        bundleId,
        itemType: bundle.itemType,
        quantity,
        requestVersion: request.requestVersion,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      }
    : null;

  const items = [
    {
      Update: {
        TableName: tables.Inventory,
        Key: { bundleId },
        UpdateExpression:
          'SET availableQuantity = availableQuantity - :quantity, ' +
          'reservedQuantity = reservedQuantity + :quantity, ' +
          '#version = #version + :one, updatedAt = :now',
        ConditionExpression: 'attribute_exists(bundleId) AND availableQuantity >= :quantity',
        ExpressionAttributeNames: { '#version': 'version' },
        ExpressionAttributeValues: {
          ':quantity': quantity,
          ':one': 1,
          ':now': now,
        },
      },
    },
    {
      Put: {
        TableName: tables.Claims,
        Item: claim,
        ConditionExpression: 'attribute_not_exists(claimId)',
      },
    },
  ];

  if (request) {
    items.push({
      Put: {
        TableName: tables.Deliveries,
        Item: delivery,
        ConditionExpression: 'attribute_not_exists(deliveryId)',
      },
    });
    items.push({
      ConditionCheck: {
        TableName: tables.Requests,
        Key: { requestId },
        ConditionExpression: '#requestVersion = :requestVersion',
        ExpressionAttributeNames: { '#requestVersion': 'requestVersion' },
        ExpressionAttributeValues: { ':requestVersion': request.requestVersion },
      },
    });
  }

  items.push(
    auditPut({
      entityType: 'Claim',
      entityId: claimId,
      action: 'CLAIM_CREATED',
      performedBy: performedBy || volunteer.userId,
      oldValue: null,
      newValue: {
        bundleId,
        requestId,
        quantity,
        status: claim.status,
        expiresAt,
        deliveryId,
      },
      timestamp: now,
    }),
  );

  try {
    await transactWrite(items);
  } catch (error) {
    if (!isTransactionCanceled(error)) throw error;

    const claimReason = reasonCode(error, 1);
    if (claimReason === 'ConditionalCheckFailed') {
      // Another request with the same idempotency key won the race.
      const replay = await getItem('Claims', { claimId });
      if (replay) {
        const replayedDelivery = replay.deliveryId
          ? await getItem('Deliveries', { deliveryId: replay.deliveryId })
          : null;
        return { claim: withExpiryFlag(replay), delivery: replayedDelivery, replayed: true };
      }
    }

    if (reasonCode(error, 0) === 'ConditionalCheckFailed') {
      const current = await getItem('Inventory', { bundleId });
      if (!current) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'That bundle does not exist.');
      throw new ApiError(
        409,
        'INSUFFICIENT_STOCK',
        `Only ${current.availableQuantity} ${String(current.itemType).toLowerCase()}(s) left in this bundle. ` +
          `You asked for ${quantity}.`,
        {
          bundleId,
          availableQuantity: current.availableQuantity,
          requestedQuantity: quantity,
        },
      );
    }

    if (request && reasonCode(error, 3) === 'ConditionalCheckFailed') {
      throw new ApiError(
        409,
        'REQUEST_CHANGED',
        'The shelter updated this request while you were claiming. Refresh and try again.',
      );
    }

    throw new ApiError(409, 'CLAIM_CONFLICT', 'The reservation could not be completed. Please retry.');
  }

  return { claim: withExpiryFlag(claim), delivery, replayed: false };
}

/**
 * Release a reservation for a claim that is still CLAIMED.
 * Used by both cancel and expiry so the stock movement is identical.
 */
async function releaseClaim(claim, { newStatus, performedBy, timestamp = nowIso(), reason }) {
  const items = [
    {
      Update: {
        TableName: tables.Claims,
        Key: { claimId: claim.claimId },
        UpdateExpression:
          'SET #status = :newStatus, updatedAt = :now, releasedAt = :now, statusReason = :reason',
        ConditionExpression: '#status = :claimed',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':newStatus': newStatus,
          ':claimed': CLAIM_STATUS.CLAIMED,
          ':now': timestamp,
          ':reason': reason,
        },
      },
    },
    {
      Update: {
        TableName: tables.Inventory,
        Key: { bundleId: claim.bundleId },
        UpdateExpression:
          'SET availableQuantity = availableQuantity + :quantity, ' +
          'reservedQuantity = reservedQuantity - :quantity, ' +
          '#version = #version + :one, updatedAt = :now',
        ConditionExpression: 'reservedQuantity >= :quantity',
        ExpressionAttributeNames: { '#version': 'version' },
        ExpressionAttributeValues: {
          ':quantity': claim.quantity,
          ':one': 1,
          ':now': timestamp,
        },
      },
    },
  ];

  // A claim linked to a shelter request owns a delivery row. If the claim is
  // released before pickup, that plan is dead and must not look active.
  if (claim.deliveryId) {
    items.push({
      Update: {
        TableName: tables.Deliveries,
        Key: { deliveryId: claim.deliveryId },
        UpdateExpression:
          'SET #status = :cancelled, cancelledAt = :now, updatedAt = :now, statusReason = :reason',
        ConditionExpression: 'attribute_exists(deliveryId)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':cancelled': DELIVERY_STATUS.CANCELLED,
          ':now': timestamp,
          ':reason': reason,
        },
      },
    });
  }

  items.push(
    auditPut({
      entityType: 'Claim',
      entityId: claim.claimId,
      action: newStatus === CLAIM_STATUS.EXPIRED ? 'CLAIM_EXPIRED' : 'CLAIM_CANCELLED',
      performedBy,
      oldValue: { status: CLAIM_STATUS.CLAIMED, quantity: claim.quantity, bundleId: claim.bundleId },
      newValue: {
        status: newStatus,
        releasedQuantity: claim.quantity,
        reason,
        cancelledDeliveryId: claim.deliveryId || null,
      },
      timestamp,
    }),
  );

  try {
    await transactWrite(items);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      const current = await getItem('Claims', { claimId: claim.claimId });
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        `This claim is already ${String(current?.status || 'changing').toLowerCase()} and its stock cannot be released again.`,
        { status: current?.status || null },
      );
    }
    throw error;
  }

  return getItem('Claims', { claimId: claim.claimId });
}

async function cancelClaim(user, claimId) {
  requireRole(user, [ROLES.VOLUNTEER, ROLES.ADMIN]);

  const claim = await getClaim(claimId);
  if (user.role === ROLES.VOLUNTEER && claim.volunteerId !== user.userId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only cancel your own claims.');
  }
  if (!canTransition(claim.status, CLAIM_STATUS.CANCELLED)) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      claim.status === CLAIM_STATUS.CANCELLED
        ? 'This claim is already cancelled.'
        : `A ${claim.status} claim cannot be cancelled.`,
      { status: claim.status, allowedFrom: [CLAIM_STATUS.CLAIMED] },
    );
  }

  const updated = await releaseClaim(claim, {
    newStatus: CLAIM_STATUS.CANCELLED,
    performedBy: user.userId,
    reason: 'CANCELLED_BY_VOLUNTEER',
  });
  return { claim: withExpiryFlag(updated), releasedQuantity: claim.quantity };
}

/**
 * Collection manager confirms hand-over.
 * reserved -> pickedUp. Stock is still owned by the platform.
 */
async function pickupClaim(user, claimId) {
  requireRole(user, [ROLES.COLLECTION_MANAGER, ROLES.ADMIN]);

  const claim = await getClaim(claimId);
  if (user.role === ROLES.COLLECTION_MANAGER && claim.pointId !== user.pointId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only confirm pickups for your own collection point.');
  }
  if (!canTransition(claim.status, CLAIM_STATUS.PICKED_UP)) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      `This claim is ${claim.status.toLowerCase()} and cannot be picked up.`,
      { status: claim.status, allowedFrom: [CLAIM_STATUS.CLAIMED] },
    );
  }
  if (isExpired(claim)) {
    throw new ApiError(
      409,
      'CLAIM_EXPIRED',
      'This claim has expired. The stock is being released; ask the volunteer to claim again.',
      { status: claim.status, expiresAt: claim.expiresAt },
    );
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Claims,
          Key: { claimId },
          UpdateExpression:
            'SET #status = :pickedUp, pickedUpAt = :now, pickedUpBy = :by, updatedAt = :now',
          ConditionExpression: '#status = :claimed AND expiresAt > :now',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':pickedUp': CLAIM_STATUS.PICKED_UP,
            ':claimed': CLAIM_STATUS.CLAIMED,
            ':now': now,
            ':by': user.userId,
          },
        },
      },
      {
        Update: {
          TableName: tables.Inventory,
          Key: { bundleId: claim.bundleId },
          UpdateExpression:
            'SET reservedQuantity = reservedQuantity - :quantity, ' +
            'pickedUpQuantity = pickedUpQuantity + :quantity, ' +
            '#version = #version + :one, updatedAt = :now',
          ConditionExpression: 'reservedQuantity >= :quantity',
          ExpressionAttributeNames: { '#version': 'version' },
          ExpressionAttributeValues: {
            ':quantity': claim.quantity,
            ':one': 1,
            ':now': now,
          },
        },
      },
      auditPut({
        entityType: 'Claim',
        entityId: claimId,
        action: 'CLAIM_PICKED_UP',
        performedBy: user.userId,
        oldValue: { status: CLAIM_STATUS.CLAIMED, reservedQuantity: claim.quantity },
        newValue: { status: CLAIM_STATUS.PICKED_UP, pickedUpQuantity: claim.quantity },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      const current = await getItem('Claims', { claimId });
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        `This claim changed while you were confirming it (now ${String(current?.status || 'unknown').toLowerCase()}).`,
      );
    }
    throw error;
  }

  return { claim: withExpiryFlag(await getClaim(claimId)) };
}

/**
 * Scheduled expiry. Only CLAIMED claims are released. A claim that was picked
 * up, cancelled, or delivered in the meantime is skipped.
 */
async function expireClaims({ now = new Date() } = {}) {
  const timestamp = now.toISOString();
  const due = await queryAll('Claims', {
    IndexName: 'status-expiresAt-index',
    KeyConditionExpression: '#status = :claimed AND expiresAt <= :now',
    ExpressionAttributeNames: { '#status': 'status' },
    ExpressionAttributeValues: { ':claimed': CLAIM_STATUS.CLAIMED, ':now': timestamp },
  });

  let expired = 0;
  let skipped = 0;
  for (const claim of due) {
    try {
      await releaseClaim(claim, {
        newStatus: CLAIM_STATUS.EXPIRED,
        performedBy: 'SYSTEM',
        timestamp,
        reason: 'CLAIM_TTL_ELAPSED',
      });
      expired += 1;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVALID_TRANSITION') {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }

  return { checked: due.length, expired, skipped, timestamp };
}

async function listClaims(user) {
  let items;
  if (user.role === ROLES.VOLUNTEER) {
    items = await queryAll('Claims', {
      IndexName: 'volunteerId-index',
      KeyConditionExpression: 'volunteerId = :volunteerId',
      ExpressionAttributeValues: { ':volunteerId': user.userId },
    });
  } else if (user.role === ROLES.SHELTER_MANAGER) {
    items = await queryAll('Claims', {
      IndexName: 'shelterId-index',
      KeyConditionExpression: 'shelterId = :shelterId',
      ExpressionAttributeValues: { ':shelterId': user.shelterId },
    });
  } else if (user.role === ROLES.COLLECTION_MANAGER) {
    items = await queryAll('Claims', {
      IndexName: 'pointId-index',
      KeyConditionExpression: 'pointId = :pointId',
      ExpressionAttributeValues: { ':pointId': user.pointId },
    });
  } else {
    items = await scanAll('Claims');
  }
  return items.sort(byNewest).map(withExpiryFlag);
}

module.exports = {
  createClaim,
  cancelClaim,
  pickupClaim,
  expireClaims,
  listClaims,
  getClaim,
  isExpired,
};
