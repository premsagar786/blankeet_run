'use strict';

/**
 * Deliveries: the custody chain after a claim.
 *
 *   DELIVERY ACTIVE ─start─▶ IN_TRANSIT ─volunteer complete─▶ AWAITING_RECEIPT
 *                                                     ─shelter confirm─▶ COMPLETED
 *
 * Inventory moves reserved -> pickedUp at pickup and pickedUp -> delivered only
 * when the shelter confirms receipt. That is why collected stock cannot be
 * corrupted by a mid-delivery request change.
 */

const { getItem, tables, docClient, queryAll, scanAll, transactWrite } = require('../db');
const { PutCommand } = require('@aws-sdk/lib-dynamodb');
const { ApiError, requireRole } = require('../http');
const { ROLES, CLAIM_STATUS, DELIVERY_STATUS, COLLECTED_CLAIM_STATUSES } = require('../constants');
const { auditPut, buildEntry, nowIso } = require('../audit');
const { isTransactionCanceled } = require('../transactions');
const { createClaim } = require('./claims');

function byNewest(a, b) {
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

async function getDelivery(deliveryId) {
  const delivery = await getItem('Deliveries', { deliveryId });
  if (!delivery) throw new ApiError(404, 'DELIVERY_NOT_FOUND', 'That delivery does not exist.');
  return delivery;
}

async function listDeliveries(user) {
  let items;
  if (user.role === ROLES.VOLUNTEER) {
    items = await queryAll('Deliveries', {
      IndexName: 'volunteerId-index',
      KeyConditionExpression: 'volunteerId = :volunteerId',
      ExpressionAttributeValues: { ':volunteerId': user.userId },
    });
  } else if (user.role === ROLES.SHELTER_MANAGER) {
    items = await queryAll('Deliveries', {
      IndexName: 'shelterId-index',
      KeyConditionExpression: 'shelterId = :shelterId',
      ExpressionAttributeValues: { ':shelterId': user.shelterId },
    });
  } else if (user.role === ROLES.COLLECTION_MANAGER) {
    items = await queryAll('Deliveries', {
      IndexName: 'pointId-index',
      KeyConditionExpression: 'pointId = :pointId',
      ExpressionAttributeValues: { ':pointId': user.pointId },
    });
  } else {
    items = await scanAll('Deliveries');
  }
  return items.sort(byNewest);
}

function assertVolunteerOwns(user, delivery) {
  if (user.role === ROLES.ADMIN) return;
  if (delivery.volunteerId !== user.userId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only update your own deliveries.');
  }
}

async function startDelivery(user, deliveryId) {
  requireRole(user, [ROLES.VOLUNTEER]);

  const delivery = await getDelivery(deliveryId);
  assertVolunteerOwns(user, delivery);
  if (delivery.status === DELIVERY_STATUS.NEEDS_REVIEW) {
    throw new ApiError(409, 'NEEDS_REVIEW', 'This delivery is awaiting admin review of a changed shelter request.');
  }
  if (delivery.status !== DELIVERY_STATUS.ACTIVE) {
    throw new ApiError(409, 'INVALID_TRANSITION', `This delivery is ${delivery.status.toLowerCase()} and cannot start.`, {
      status: delivery.status,
    });
  }

  const claim = await getItem('Claims', { claimId: delivery.claimId });
  if (!claim) throw new ApiError(404, 'CLAIM_NOT_FOUND', 'The linked claim does not exist.');
  if (claim.status !== CLAIM_STATUS.PICKED_UP) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      `The items are ${claim.status.toLowerCase()}. A collection manager must confirm pickup first.`,
      { status: claim.status },
    );
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Deliveries,
          Key: { deliveryId },
          UpdateExpression: 'SET #status = :inTransit, startedAt = :now, updatedAt = :now',
          ConditionExpression: '#status = :active',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':inTransit': DELIVERY_STATUS.IN_TRANSIT,
            ':active': DELIVERY_STATUS.ACTIVE,
            ':now': now,
          },
        },
      },
      {
        Update: {
          TableName: tables.Claims,
          Key: { claimId: claim.claimId },
          UpdateExpression: 'SET #status = :inTransit, inTransitAt = :now, updatedAt = :now',
          ConditionExpression: '#status = :pickedUp',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':inTransit': CLAIM_STATUS.IN_TRANSIT,
            ':pickedUp': CLAIM_STATUS.PICKED_UP,
            ':now': now,
          },
        },
      },
      auditPut({
        entityType: 'Delivery',
        entityId: deliveryId,
        action: 'DELIVERY_STARTED',
        performedBy: user.userId,
        oldValue: { status: DELIVERY_STATUS.ACTIVE },
        newValue: { status: DELIVERY_STATUS.IN_TRANSIT, requestVersion: delivery.requestVersion },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      throw new ApiError(409, 'INVALID_TRANSITION', 'This delivery changed while starting. Refresh and retry.');
    }
    throw error;
  }

  return { delivery: await getDelivery(deliveryId) };
}

/** Volunteer marks the drop-off done. Stock stays pickedUp until receipt. */
async function completeDelivery(user, deliveryId) {
  requireRole(user, [ROLES.VOLUNTEER]);

  const delivery = await getDelivery(deliveryId);
  assertVolunteerOwns(user, delivery);
  if (delivery.status !== DELIVERY_STATUS.IN_TRANSIT) {
    throw new ApiError(409, 'INVALID_TRANSITION', `This delivery is ${delivery.status.toLowerCase()} and cannot be completed.`, {
      status: delivery.status,
    });
  }

  const claim = await getItem('Claims', { claimId: delivery.claimId });
  if (!claim) throw new ApiError(404, 'CLAIM_NOT_FOUND', 'The linked claim does not exist.');
  if (claim.status !== CLAIM_STATUS.IN_TRANSIT) {
    throw new ApiError(409, 'INVALID_TRANSITION', `The claim is ${claim.status.toLowerCase()}.`, {
      status: claim.status,
    });
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Deliveries,
          Key: { deliveryId },
          UpdateExpression: 'SET #status = :awaiting, deliveredAt = :now, updatedAt = :now',
          ConditionExpression: '#status = :inTransit',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':awaiting': DELIVERY_STATUS.AWAITING_RECEIPT,
            ':inTransit': DELIVERY_STATUS.IN_TRANSIT,
            ':now': now,
          },
        },
      },
      {
        Update: {
          TableName: tables.Claims,
          Key: { claimId: claim.claimId },
          UpdateExpression: 'SET #status = :delivered, deliveredAt = :now, updatedAt = :now',
          ConditionExpression: '#status = :inTransit',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':delivered': CLAIM_STATUS.DELIVERED,
            ':inTransit': CLAIM_STATUS.IN_TRANSIT,
            ':now': now,
          },
        },
      },
      auditPut({
        entityType: 'Delivery',
        entityId: deliveryId,
        action: 'DELIVERY_COMPLETED',
        performedBy: user.userId,
        oldValue: { status: DELIVERY_STATUS.IN_TRANSIT },
        newValue: { status: DELIVERY_STATUS.AWAITING_RECEIPT, awaitingShelterConfirmation: true },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      throw new ApiError(409, 'INVALID_TRANSITION', 'This delivery changed while completing. Refresh and retry.');
    }
    throw error;
  }

  return { delivery: await getDelivery(deliveryId) };
}

/** Shelter confirms receipt: pickedUp -> delivered and request fulfilment grows. */
async function confirmReceipt(user, deliveryId) {
  requireRole(user, [ROLES.SHELTER_MANAGER]);

  const delivery = await getDelivery(deliveryId);
  if (delivery.shelterId !== user.shelterId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only confirm deliveries for your own shelter.');
  }
  if (delivery.status === DELIVERY_STATUS.NEEDS_REVIEW) {
    throw new ApiError(409, 'NEEDS_REVIEW', 'An admin must resolve the changed request before this delivery can be received.');
  }
  if (delivery.status !== DELIVERY_STATUS.AWAITING_RECEIPT) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      `This delivery is ${delivery.status.toLowerCase()}; only deliveries awaiting receipt can be confirmed.`,
      { status: delivery.status },
    );
  }

  const claim = await getItem('Claims', { claimId: delivery.claimId });
  if (!claim) throw new ApiError(404, 'CLAIM_NOT_FOUND', 'The linked claim does not exist.');
  if (claim.status !== CLAIM_STATUS.DELIVERED) {
    throw new ApiError(409, 'INVALID_TRANSITION', `The claim is ${claim.status.toLowerCase()}, not delivered.`);
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Deliveries,
          Key: { deliveryId },
          UpdateExpression: 'SET #status = :completed, completedAt = :now, updatedAt = :now',
          ConditionExpression: '#status = :awaiting',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':completed': DELIVERY_STATUS.COMPLETED,
            ':awaiting': DELIVERY_STATUS.AWAITING_RECEIPT,
            ':now': now,
          },
        },
      },
      {
        Update: {
          TableName: tables.Claims,
          Key: { claimId: claim.claimId },
          UpdateExpression: 'SET receivedAt = :now, receivedBy = :by, updatedAt = :now',
          ConditionExpression: '#status = :delivered',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':delivered': CLAIM_STATUS.DELIVERED,
            ':now': now,
            ':by': user.userId,
          },
        },
      },
      {
        Update: {
          TableName: tables.Inventory,
          Key: { bundleId: delivery.bundleId },
          UpdateExpression:
            'SET pickedUpQuantity = pickedUpQuantity - :quantity, ' +
            'deliveredQuantity = deliveredQuantity + :quantity, ' +
            '#version = #version + :one, updatedAt = :now',
          ConditionExpression: 'pickedUpQuantity >= :quantity',
          ExpressionAttributeNames: { '#version': 'version' },
          ExpressionAttributeValues: {
            ':quantity': delivery.quantity,
            ':one': 1,
            ':now': now,
          },
        },
      },
      {
        Update: {
          TableName: tables.Requests,
          Key: { requestId: delivery.requestId },
          UpdateExpression:
            'SET fulfilledQuantity = if_not_exists(fulfilledQuantity, :zero) + :quantity, updatedAt = :now',
          ConditionExpression: 'attribute_exists(requestId)',
          ExpressionAttributeValues: {
            ':quantity': delivery.quantity,
            ':zero': 0,
            ':now': now,
          },
        },
      },
      auditPut({
        entityType: 'Delivery',
        entityId: deliveryId,
        action: 'DELIVERY_RECEIPT_CONFIRMED',
        performedBy: user.userId,
        oldValue: { status: DELIVERY_STATUS.AWAITING_RECEIPT },
        newValue: {
          status: DELIVERY_STATUS.COMPLETED,
          deliveredQuantity: delivery.quantity,
          requestId: delivery.requestId,
        },
        timestamp: now,
      }),
      auditPut({
        entityType: 'Claim',
        entityId: claim.claimId,
        action: 'CLAIM_RECEIVED',
        performedBy: user.userId,
        oldValue: { status: CLAIM_STATUS.DELIVERED, receivedAt: null },
        newValue: { status: CLAIM_STATUS.DELIVERED, receivedAt: now },
        timestamp: now,
      }),
      auditPut({
        entityType: 'Request',
        entityId: delivery.requestId,
        action: 'REQUEST_FULFILLMENT_UPDATED',
        performedBy: user.userId,
        oldValue: null,
        newValue: { addedFulfilledQuantity: delivery.quantity, deliveryId },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      throw new ApiError(409, 'INVALID_TRANSITION', 'This delivery changed while confirming receipt. Refresh and retry.');
    }
    throw error;
  }

  return { delivery: await getDelivery(deliveryId) };
}

/**
 * Admin resolves a NEEDS_REVIEW delivery after a shelter changed its request.
 *
 * - Nothing collected yet: cancel the claim, release reserved stock, cancel the
 *   stale delivery, then plan a fresh claim/ delivery at the new version.
 * - Already collected: leave the claim and its original requestVersion intact,
 *   restore the delivery, and plan a supplemental delivery for the rest of the
 *   new request if stock allows.
 *
 * Claim quantities and collected stock are never rewritten.
 */
async function approveRevision(user, deliveryId) {
  requireRole(user, [ROLES.ADMIN]);

  const delivery = await getDelivery(deliveryId);
  if (delivery.status !== DELIVERY_STATUS.NEEDS_REVIEW) {
    throw new ApiError(409, 'NOT_NEEDS_REVIEW', 'This delivery is not flagged for review.');
  }

  const claim = await getItem('Claims', { claimId: delivery.claimId });
  if (!claim) throw new ApiError(404, 'CLAIM_NOT_FOUND', 'The linked claim does not exist.');
  const request = await getItem('Requests', { requestId: delivery.requestId });
  if (!request) throw new ApiError(404, 'REQUEST_NOT_FOUND', 'The linked request does not exist.');

  const now = nowIso();
  const collectedQuantity = COLLECTED_CLAIM_STATUSES.includes(claim.status) ? claim.quantity : 0;
  let releasedQuantity = 0;
  const items = [];

  if (claim.status === CLAIM_STATUS.CLAIMED) {
    // Inventory has not left the point: release the uncollected reservation.
    releasedQuantity = claim.quantity;
    items.push(
      {
        Update: {
          TableName: tables.Claims,
          Key: { claimId: claim.claimId },
          UpdateExpression:
            'SET #status = :cancelled, cancelledAt = :now, updatedAt = :now, statusReason = :reason',
          ConditionExpression: '#status = :claimed',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':cancelled': CLAIM_STATUS.CANCELLED,
            ':claimed': CLAIM_STATUS.CLAIMED,
            ':now': now,
            ':reason': 'SUPERSEDED_BY_REVISION',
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
            ':now': now,
          },
        },
      },
      {
        Update: {
          TableName: tables.Deliveries,
          Key: { deliveryId },
          UpdateExpression:
            'SET #status = :cancelled, cancelledAt = :now, updatedAt = :now, statusReason = :reason',
          ConditionExpression: '#status = :review',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':cancelled': DELIVERY_STATUS.CANCELLED,
            ':review': DELIVERY_STATUS.NEEDS_REVIEW,
            ':now': now,
            ':reason': 'SUPERSEDED_BY_REVISION',
          },
        },
      },
      auditPut({
        entityType: 'Claim',
        entityId: claim.claimId,
        action: 'CLAIM_CANCELLED_BY_REVISION',
        performedBy: user.userId,
        oldValue: { status: CLAIM_STATUS.CLAIMED, reservedQuantity: claim.quantity },
        newValue: { status: CLAIM_STATUS.CANCELLED, releasedQuantity: claim.quantity },
        timestamp: now,
      }),
    );
  } else {
    // Items are already in hand; the delivery continues under its old version.
    items.push({
      Update: {
        TableName: tables.Deliveries,
        Key: { deliveryId },
        UpdateExpression:
          'SET #status = :restored, revisionApprovedAt = :now, updatedAt = :now',
        ConditionExpression: '#status = :review',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':restored': delivery.statusBeforeReview || DELIVERY_STATUS.ACTIVE,
          ':review': DELIVERY_STATUS.NEEDS_REVIEW,
          ':now': now,
        },
      },
    });
  }

  items.push(
    auditPut({
      entityType: 'Delivery',
      entityId: deliveryId,
      action: 'DELIVERY_REVISION_APPROVED',
      performedBy: user.userId,
      oldValue: { status: DELIVERY_STATUS.NEEDS_REVIEW, requestVersion: delivery.requestVersion },
      newValue: {
        status: claim.status === CLAIM_STATUS.CLAIMED ? DELIVERY_STATUS.CANCELLED : 'RESTORED',
        latestRequestVersion: request.requestVersion,
        collectedQuantity,
        releasedQuantity,
      },
      timestamp: now,
    }),
  );

  try {
    await transactWrite(items);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      throw new ApiError(409, 'REVISION_CONFLICT', 'The delivery or claim changed while approving. Refresh and retry.');
    }
    throw error;
  }

  // Plan the remainder of the new request, but only reserve what actually exists.
  const needed = Math.max(
    0,
    request.requestedQuantity - (request.fulfilledQuantity || 0) - collectedQuantity,
  );
  const bundle = await getItem('Inventory', { bundleId: delivery.bundleId });
  const available = bundle ? bundle.availableQuantity : 0;
  const supplementalQuantity = Math.min(needed, available);

  let supplemental = null;
  if (supplementalQuantity > 0) {
    supplemental = await createClaim(
      {
        userId: delivery.volunteerId,
        fullName: delivery.volunteerName,
        role: ROLES.VOLUNTEER,
      },
      {
        body: {
          bundleId: delivery.bundleId,
          requestId: delivery.requestId,
          quantity: supplementalQuantity,
        },
        idempotencyKey: `revision:${deliveryId}:${request.requestVersion}`,
        performedBy: user.userId,
      },
    );
  }

  const shortfall = needed - supplementalQuantity;
  if (shortfall > 0) {
    await docClient.send(
      new PutCommand({
        TableName: tables.AuditLogs,
        Item: buildEntry({
          entityType: 'Request',
          entityId: request.requestId,
          action: 'REVISION_STOCK_SHORTFALL',
          performedBy: user.userId,
          oldValue: null,
          newValue: { deliveryId, needed, reserved: supplementalQuantity, shortfall },
        }),
      }),
    );
  }

  return {
    delivery: await getDelivery(deliveryId),
    supplementalDelivery: supplemental ? supplemental.delivery : null,
    supplementalClaim: supplemental ? supplemental.claim : null,
    releasedQuantity,
    collectedQuantity,
    neededQuantity: needed,
    supplementalQuantity,
    shortfall,
    latestRequestVersion: request.requestVersion,
  };
}

module.exports = {
  listDeliveries,
  getDelivery,
  startDelivery,
  completeDelivery,
  confirmReceipt,
  approveRevision,
};
