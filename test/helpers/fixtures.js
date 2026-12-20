'use strict';

/**
 * Shared test fixture helpers.
 *
 * Tests run against a real DynamoDB Local instance (not a mock) so the
 * conditional transaction semantics are the real thing.
 */

require('./env');

const crypto = require('crypto');
const { ensureRunning } = require('../../scripts/dynamodb-local');
const { createTables } = require('../../scripts/create-tables');
const { signToken } = require('../../src/auth');
const { putItem, getItem, updateItem, scanAll } = require('../../src/db');
const { emptyStock } = require('../../src/services/inventory');
const { ROLES } = require('../../src/constants');

let ready;

/** Start DynamoDB Local if needed and make sure test tables exist. */
function setup() {
  if (!ready) {
    ready = (async () => {
      await ensureRunning();
      await createTables({ quiet: true });
    })();
  }
  return ready;
}

let counter = 0;
function uid(prefix) {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}-${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * Wipe every test table. Files that assert city-wide dashboard totals call
 * this once in `before` so totals cannot depend on earlier test files.
 */
async function clearData() {
  const { deleteItem } = require('../../src/db');
  const primaryKeys = {
    Users: 'userId',
    CollectionPoints: 'pointId',
    Shelters: 'shelterId',
    Inventory: 'bundleId',
    Requests: 'requestId',
    Claims: 'claimId',
    Deliveries: 'deliveryId',
    Donations: 'donationId',
    AuditLogs: 'logId',
  };
  for (const [table, key] of Object.entries(primaryKeys)) {
    const items = await scanAll(table);
    for (const item of items) {
      await deleteItem(table, { [key]: item[key] });
    }
  }
}

async function makePoint(overrides = {}) {
  const pointId = overrides.pointId || uid('P');
  await putItem('CollectionPoints', {
    pointId,
    name: overrides.name || `Test Point ${pointId}`,
    address: '1 Test Street, New Delhi',
    status: 'ACTIVE',
    ...overrides,
  });
  return pointId;
}

async function makeShelter(overrides = {}) {
  const shelterId = overrides.shelterId || uid('S');
  await putItem('Shelters', {
    shelterId,
    name: overrides.name || `Test Shelter ${shelterId}`,
    address: '2 Test Street, New Delhi',
    status: 'ACTIVE',
    ...overrides,
  });
  return shelterId;
}

async function makeUser(role, { pointId = null, shelterId = null, fullName } = {}) {
  const userId = uid('U');
  const user = {
    userId,
    fullName: fullName || `Test ${role} ${userId.slice(-4)}`,
    email: `${userId.toLowerCase()}@test.example`,
    role,
    status: 'ACTIVE',
  };
  if (pointId) user.pointId = pointId;
  if (shelterId) user.shelterId = shelterId;
  await putItem('Users', user);
  return { user, token: signToken(user) };
}

async function makeBundle({
  pointId,
  quantity = 10,
  itemType = 'BLANKET',
  condition = 'GOOD',
  label = 'Test bundle',
} = {}) {
  const bundle = {
    bundleId: uid('BND'),
    pointId,
    pointName: 'Test point',
    itemType,
    label,
    condition,
    ...emptyStock(quantity),
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await putItem('Inventory', bundle);
  return bundle;
}

async function makeRequest({
  shelterId,
  itemType = 'BLANKET',
  requestedQuantity = 6,
  urgency = 'HIGH',
} = {}) {
  const now = new Date().toISOString();
  const request = {
    requestId: uid('REQ'),
    shelterId,
    shelterName: 'Test shelter',
    itemType,
    requestedQuantity,
    fulfilledQuantity: 0,
    urgency,
    note: 'Test request',
    requestVersion: 1,
    status: 'OPEN',
    createdAt: now,
    updatedAt: now,
  };
  await putItem('Requests', request);
  return request;
}

/** Build an API Gateway-ish event for a handler. */
function event(token, { body, params = {}, query = {}, idempotencyKey } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
  return {
    headers,
    pathParameters: params,
    queryStringParameters: query,
    body: body ? JSON.stringify(body) : '',
    requestContext: { http: { method: 'POST' } },
    isBase64Encoded: false,
  };
}

async function invoke(handler, evt) {
  const response = await handler(evt);
  let body = null;
  try {
    body = response.body ? JSON.parse(response.body) : null;
  } catch {
    body = response.body;
  }
  return { status: response.statusCode, body, headers: response.headers };
}

async function bundleState(bundleId) {
  return getItem('Inventory', { bundleId });
}

function invariant(bundle) {
  return (
    Number(bundle.availableQuantity || 0) +
    Number(bundle.reservedQuantity || 0) +
    Number(bundle.pickedUpQuantity || 0) +
    Number(bundle.deliveredQuantity || 0) +
    Number(bundle.damagedQuantity || 0)
  );
}

function assertInvariant(assert, bundle, expectedTotal) {
  const total = invariant(bundle);
  assert.equal(
    total,
    expectedTotal ?? bundle.quantity,
    `invariant failed: available ${bundle.availableQuantity} + reserved ${bundle.reservedQuantity} + pickedUp ${bundle.pickedUpQuantity} + delivered ${bundle.deliveredQuantity} + damaged ${bundle.damagedQuantity} = ${total}, expected ${expectedTotal ?? bundle.quantity}`,
  );
}

async function setClaimExpiry(claimId, iso) {
  await updateItem(
    'Claims',
    { claimId },
    {
      UpdateExpression: 'SET expiresAt = :expiresAt',
      ExpressionAttributeValues: { ':expiresAt': iso },
    },
  );
}

async function auditFor(entityId) {
  const logs = await scanAll('AuditLogs');
  return logs.filter((log) => log.entityId === entityId);
}

async function auditActions(entityId) {
  return (await auditFor(entityId)).map((log) => log.action).sort();
}

function wait(ms = 50) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A complete world: point, shelter, both managers, volunteer, stock. */
async function makeWorld({ quantity = 10, itemType = 'BLANKET' } = {}) {
  const pointId = await makePoint();
  const shelterId = await makeShelter();
  const bundle = await makeBundle({ pointId, quantity, itemType });
  const admin = await makeUser(ROLES.ADMIN);
  const collectionManager = await makeUser(ROLES.COLLECTION_MANAGER, { pointId });
  const shelterManager = await makeUser(ROLES.SHELTER_MANAGER, { shelterId });
  const volunteer = await makeUser(ROLES.VOLUNTEER);
  const otherVolunteer = await makeUser(ROLES.VOLUNTEER);
  return {
    pointId,
    shelterId,
    bundle,
    admin,
    collectionManager,
    shelterManager,
    volunteer,
    otherVolunteer,
  };
}

module.exports = {
  setup,
  clearData,
  uid,
  makePoint,
  makeShelter,
  makeUser,
  makeBundle,
  makeRequest,
  makeWorld,
  event,
  invoke,
  bundleState,
  invariant,
  assertInvariant,
  setClaimExpiry,
  auditFor,
  auditActions,
  wait,
  ROLES,
};
