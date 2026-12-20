'use strict';

/**
 * Shelter requests and versioning.
 *
 * Changing a request never touches inventory or existing claim quantities.
 * It increments requestVersion and flags every in-flight delivery that was
 * planned against an older version as NEEDS_REVIEW.
 */

const { getItem, tables, queryAll, scanAll, transactWrite } = require('../db');
const {
  ApiError,
  requireRole,
  requireString,
  optionalString,
  requireInt,
  requireEnum,
} = require('../http');
const { ROLES, URGENCY, ITEM_TYPES, DELIVERY_STATUS } = require('../constants');
const { makeId } = require('../ids');
const { auditPut, nowIso } = require('../audit');
const { isTransactionCanceled, reasonCode } = require('../transactions');

const MAX_FLAGGED_DELIVERIES = 20;

function withComputedStatus(request) {
  const requested = Number(request.requestedQuantity || 0);
  const fulfilled = Number(request.fulfilledQuantity || 0);
  return {
    ...request,
    status: fulfilled >= requested ? 'FULFILLED' : request.status || 'OPEN',
    remainingQuantity: Math.max(0, requested - fulfilled),
  };
}

function sortRequests(a, b) {
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

async function listRequests(user) {
  let items;
  if (user.role === ROLES.SHELTER_MANAGER) {
    items = await queryAll('Requests', {
      IndexName: 'shelterId-index',
      KeyConditionExpression: 'shelterId = :shelterId',
      ExpressionAttributeValues: { ':shelterId': user.shelterId },
    });
  } else {
    items = await scanAll('Requests');
  }
  return items.sort(sortRequests).map(withComputedStatus);
}

async function createRequest(user, body) {
  requireRole(user, [ROLES.SHELTER_MANAGER]);

  const shelter = await getItem('Shelters', { shelterId: user.shelterId });
  if (!shelter || shelter.status !== 'ACTIVE') {
    throw new ApiError(409, 'SHELTER_NOT_ACTIVE', 'Your shelter is not active.');
  }

  const itemType = requireEnum(body.itemType, 'itemType', ITEM_TYPES);
  const requestedQuantity = requireInt(body.requestedQuantity, 'requestedQuantity', { min: 1, max: 100000 });
  const urgency = requireEnum(body.urgency || 'MEDIUM', 'urgency', URGENCY);
  const note = optionalString(body.note, 'note', { max: 500 });

  const now = nowIso();
  const request = {
    requestId: makeId('REQ'),
    shelterId: user.shelterId,
    shelterName: shelter.name,
    itemType,
    requestedQuantity,
    fulfilledQuantity: 0,
    urgency,
    note,
    requestVersion: 1,
    status: 'OPEN',
    createdAt: now,
    updatedAt: now,
    createdBy: user.userId,
  };

  await transactWrite([
    {
      Put: {
        TableName: tables.Requests,
        Item: request,
        ConditionExpression: 'attribute_not_exists(requestId)',
      },
    },
    auditPut({
      entityType: 'Request',
      entityId: request.requestId,
      action: 'REQUEST_CREATED',
      performedBy: user.userId,
      oldValue: null,
      newValue: {
        itemType,
        requestedQuantity,
        urgency,
        requestVersion: 1,
      },
      timestamp: now,
    }),
  ]);

  return withComputedStatus(request);
}

/**
 * PATCH a request. Every call increments requestVersion (the PRD requires it),
 * even if only urgency changes, so downstream plans can be audited.
 */
async function updateRequest(user, requestId, body) {
  requireRole(user, [ROLES.SHELTER_MANAGER]);

  const request = await getItem('Requests', { requestId });
  if (!request) throw new ApiError(404, 'REQUEST_NOT_FOUND', 'That request does not exist.');
  if (request.shelterId !== user.shelterId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only update requests for your own shelter.');
  }

  const names = { '#requestVersion': 'requestVersion' };
  const values = { ':now': nowIso(), ':newVersion': request.requestVersion + 1, ':oldVersion': request.requestVersion };
  const sets = ['#requestVersion = :newVersion', 'updatedAt = :now'];
  const changes = {};

  if (body.requestedQuantity !== undefined) {
    const requestedQuantity = requireInt(body.requestedQuantity, 'requestedQuantity', { min: 1, max: 100000 });
    sets.push('requestedQuantity = :requestedQuantity');
    values[':requestedQuantity'] = requestedQuantity;
    changes.requestedQuantity = requestedQuantity;
  }
  if (body.urgency !== undefined) {
    const urgency = requireEnum(body.urgency, 'urgency', URGENCY);
    sets.push('urgency = :urgency');
    values[':urgency'] = urgency;
    changes.urgency = urgency;
  }
  if (body.note !== undefined) {
    const note = optionalString(body.note, 'note', { max: 500 });
    sets.push('#note = :note');
    names['#note'] = 'note';
    values[':note'] = note;
    changes.note = note;
  }
  if (body.itemType !== undefined) {
    requireEnum(body.itemType, 'itemType', ITEM_TYPES);
    if (body.itemType !== request.itemType) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'itemType cannot change on an existing request. Create a new request instead.', {
        field: 'itemType',
      });
    }
  }
  if (Object.keys(changes).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Provide requestedQuantity, urgency, or note.');
  }

  // Flag every delivery that is still in flight and was planned at an older version.
  const deliveries = await queryAll('Deliveries', {
    IndexName: 'requestId-index',
    KeyConditionExpression: 'requestId = :requestId',
    ExpressionAttributeValues: { ':requestId': requestId },
  });
  const toFlag = deliveries
    .filter((d) => ![DELIVERY_STATUS.COMPLETED, DELIVERY_STATUS.CANCELLED, DELIVERY_STATUS.NEEDS_REVIEW].includes(d.status))
    .slice(0, MAX_FLAGGED_DELIVERIES);

  const now = nowIso();
  const items = [
    {
      Update: {
        TableName: tables.Requests,
        Key: { requestId },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ConditionExpression: '#requestVersion = :oldVersion AND shelterId = :shelterId',
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: { ...values, ':shelterId': user.shelterId },
      },
    },
  ];

  for (const delivery of toFlag) {
    items.push({
      Update: {
        TableName: tables.Deliveries,
        Key: { deliveryId: delivery.deliveryId },
        UpdateExpression:
          'SET #status = :review, statusBeforeReview = if_not_exists(statusBeforeReview, #status), ' +
          'needsReviewAt = :now, updatedAt = :now',
        ConditionExpression: '#status = :expectedStatus',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':review': DELIVERY_STATUS.NEEDS_REVIEW,
          ':expectedStatus': delivery.status,
          ':now': now,
        },
      },
    });
  }

  items.push(
    auditPut({
      entityType: 'Request',
      entityId: requestId,
      action: 'REQUEST_UPDATED',
      performedBy: user.userId,
      oldValue: {
        requestedQuantity: request.requestedQuantity,
        urgency: request.urgency,
        note: request.note,
        requestVersion: request.requestVersion,
      },
      newValue: {
        ...changes,
        requestVersion: request.requestVersion + 1,
        flaggedDeliveryIds: toFlag.map((d) => d.deliveryId),
      },
      timestamp: now,
    }),
  );

  for (const delivery of toFlag) {
    items.push(
      auditPut({
        entityType: 'Delivery',
        entityId: delivery.deliveryId,
        action: 'DELIVERY_NEEDS_REVIEW',
        performedBy: user.userId,
        oldValue: { status: delivery.status, requestVersion: delivery.requestVersion },
        newValue: {
          status: DELIVERY_STATUS.NEEDS_REVIEW,
          requestVersion: delivery.requestVersion,
          latestRequestVersion: request.requestVersion + 1,
        },
        timestamp: now,
      }),
    );
  }

  try {
    await transactWrite(items);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      if (reasonCode(error, 0) === 'ConditionalCheckFailed') {
        throw new ApiError(409, 'REQUEST_CHANGED', 'This request was updated by someone else. Refresh and retry.');
      }
      throw new ApiError(409, 'DELIVERY_CHANGED', 'A linked delivery changed while updating. Refresh and retry.');
    }
    throw error;
  }

  const updated = await getItem('Requests', { requestId });
  return {
    request: withComputedStatus(updated),
    flaggedDeliveryIds: toFlag.map((d) => d.deliveryId),
  };
}

module.exports = {
  listRequests,
  createRequest,
  updateRequest,
  withComputedStatus,
};
