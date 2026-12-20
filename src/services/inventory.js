'use strict';

/**
 * Inventory: donation bundles at collection points.
 *
 * Quantity model:
 *   quantity = available + reserved + pickedUp + delivered + damaged
 *
 * `pickedUpQuantity` is the one extension to the four-field MVP model. Stock
 * must live somewhere between pickup and shelter confirmation, otherwise the
 * invariant cannot hold. It covers both PICKED_UP and IN_TRANSIT claims.
 */

const { getItem, tables, queryAll, scanAll, transactWrite } = require('../db');
const { ApiError, requireRole, requireString, optionalString, requireInt, requireEnum } = require('../http');
const { ROLES, CONDITION, ITEM_TYPES } = require('../constants');
const { makeId } = require('../ids');
const { auditPut, nowIso } = require('../audit');
const { isTransactionCanceled } = require('../transactions');

function emptyStock(quantity) {
  return {
    quantity,
    availableQuantity: quantity,
    reservedQuantity: 0,
    pickedUpQuantity: 0,
    deliveredQuantity: 0,
    damagedQuantity: 0,
    version: 1,
  };
}

function byItemType(a, b) {
  return String(a.itemType).localeCompare(String(b.itemType)) || String(a.bundleId).localeCompare(String(b.bundleId));
}

async function listInventory(user) {
  let items;
  if (user.role === ROLES.COLLECTION_MANAGER) {
    items = await queryAll('Inventory', {
      IndexName: 'pointId-index',
      KeyConditionExpression: 'pointId = :pointId',
      ExpressionAttributeValues: { ':pointId': user.pointId },
    });
  } else if (user.role === ROLES.VOLUNTEER) {
    items = await scanAll('Inventory', {
      FilterExpression: 'availableQuantity > :zero AND #status = :active',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':zero': 0, ':active': 'ACTIVE' },
    });
  } else {
    items = await scanAll('Inventory');
  }
  return items.filter((item) => item.status !== 'RETIRED').sort(byItemType);
}

async function createInventory(user, body) {
  requireRole(user, [ROLES.COLLECTION_MANAGER]);

  const point = await getItem('CollectionPoints', { pointId: user.pointId });
  if (!point || point.status !== 'ACTIVE') {
    throw new ApiError(409, 'POINT_NOT_ACTIVE', 'Your collection point is not active.');
  }

  const itemType = requireEnum(body.itemType, 'itemType', ITEM_TYPES);
  const quantity = requireInt(body.quantity, 'quantity', { min: 1, max: 10000 });
  const condition = requireEnum(body.condition || 'GOOD', 'condition', CONDITION);
  const label = optionalString(body.label, 'label', { max: 120 });

  const now = nowIso();
  const bundle = {
    bundleId: makeId('BND'),
    pointId: user.pointId,
    pointName: point.name,
    itemType,
    label,
    condition,
    ...emptyStock(quantity),
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    createdBy: user.userId,
  };

  await transactWrite([
    {
      Put: {
        TableName: tables.Inventory,
        Item: bundle,
        ConditionExpression: 'attribute_not_exists(bundleId)',
      },
    },
    auditPut({
      entityType: 'Inventory',
      entityId: bundle.bundleId,
      action: 'INVENTORY_CREATED',
      performedBy: user.userId,
      oldValue: null,
      newValue: {
        itemType,
        quantity,
        condition,
        pointId: bundle.pointId,
        availableQuantity: quantity,
      },
      timestamp: now,
    }),
  ]);

  return bundle;
}

/**
 * PATCH inventory. Supports adding stock and editing descriptive fields.
 * Stock cannot be reduced here; damaged or reconciled stock is a deferred
 * admin flow (see README).
 */
async function updateInventory(user, bundleId, body) {
  requireRole(user, [ROLES.COLLECTION_MANAGER, ROLES.ADMIN]);

  const bundle = await getItem('Inventory', { bundleId });
  if (!bundle) throw new ApiError(404, 'BUNDLE_NOT_FOUND', 'That bundle does not exist.');
  if (user.role === ROLES.COLLECTION_MANAGER && bundle.pointId !== user.pointId) {
    throw new ApiError(403, 'FORBIDDEN', 'You can only edit inventory at your own collection point.');
  }

  const names = { '#version': 'version' };
  const values = { ':version': bundle.version, ':now': nowIso(), ':one': 1 };
  const sets = ['#version = #version + :one', 'updatedAt = :now'];
  const changes = {};

  if (body.addQuantity !== undefined) {
    const addQuantity = requireInt(body.addQuantity, 'addQuantity', { min: 1, max: 10000 });
    sets.push('quantity = quantity + :addQuantity', 'availableQuantity = availableQuantity + :addQuantity');
    values[':addQuantity'] = addQuantity;
    changes.addQuantity = addQuantity;
  }
  if (body.condition !== undefined) {
    const condition = requireEnum(body.condition, 'condition', CONDITION);
    sets.push('#condition = :condition');
    names['#condition'] = 'condition';
    values[':condition'] = condition;
    changes.condition = condition;
  }
  if (body.label !== undefined) {
    const label = optionalString(body.label, 'label', { max: 120 });
    sets.push('#label = :label');
    names['#label'] = 'label';
    values[':label'] = label;
    changes.label = label;
  }

  if (Object.keys(changes).length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Provide addQuantity, condition, or label.');
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Inventory,
          Key: { bundleId },
          UpdateExpression: `SET ${sets.join(', ')}`,
          ConditionExpression: '#version = :version',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
        },
      },
      auditPut({
        entityType: 'Inventory',
        entityId: bundleId,
        action: 'INVENTORY_UPDATED',
        performedBy: user.userId,
        oldValue: {
          quantity: bundle.quantity,
          availableQuantity: bundle.availableQuantity,
          condition: bundle.condition,
          label: bundle.label,
          version: bundle.version,
        },
        newValue: changes,
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'This bundle changed while you were editing. Refresh and retry.');
    }
    throw error;
  }

  return getItem('Inventory', { bundleId });
}

module.exports = {
  listInventory,
  createInventory,
  updateInventory,
  emptyStock,
};
