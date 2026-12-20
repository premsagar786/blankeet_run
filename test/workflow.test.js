'use strict';

/**
 * End-to-end workflow test through the handlers: stock, claim conflict,
 * request revision, delivery, receipt, and audit trail.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const inventoryHandler = require('../src/handlers/inventory');
const requestHandler = require('../src/handlers/requests');
const claimsHandler = require('../src/handlers/claims');
const deliveryHandler = require('../src/handlers/deliveries');
const dashboardHandler = require('../src/handlers/dashboard');
const { getItem } = require('../src/db');

before(async () => {
  await h.setup();
  await h.clearData();
});

test('workflow: stock, conflict, request change, revision, delivery, audit', async () => {
  const pointId = await h.makePoint();
  const shelterId = await h.makeShelter();
  const admin = await h.makeUser(h.ROLES.ADMIN);
  const collectionManager = await h.makeUser(h.ROLES.COLLECTION_MANAGER, { pointId });
  const shelterManager = await h.makeUser(h.ROLES.SHELTER_MANAGER, { shelterId });
  const volunteerA = await h.makeUser(h.ROLES.VOLUNTEER, { fullName: 'Jordan Blake' });
  const volunteerB = await h.makeUser(h.ROLES.VOLUNTEER, { fullName: 'Mei Chen' });

  // 1. Collection manager adds 10 blankets and 10 jackets.
  const blankets = await h.invoke(
    inventoryHandler.create,
    h.event(collectionManager.token, {
      body: { itemType: 'BLANKET', quantity: 10, condition: 'NEW', label: 'Wool blankets' },
    }),
  );
  const jackets = await h.invoke(
    inventoryHandler.create,
    h.event(collectionManager.token, {
      body: { itemType: 'JACKET', quantity: 10, condition: 'GOOD', label: 'Winter jackets' },
    }),
  );
  assert.equal(blankets.status, 201);
  assert.equal(jackets.status, 201);
  const blanketBundleId = blankets.body.bundle.bundleId;

  // 2. Shelter A requests 6 blankets and 4 jackets.
  const blanketRequest = await h.invoke(
    requestHandler.create,
    h.event(shelterManager.token, {
      body: { itemType: 'BLANKET', requestedQuantity: 6, urgency: 'HIGH', note: 'Below -15°C tonight.' },
    }),
  );
  const jacketRequest = await h.invoke(
    requestHandler.create,
    h.event(shelterManager.token, {
      body: { itemType: 'JACKET', requestedQuantity: 4, urgency: 'HIGH' },
    }),
  );
  assert.equal(blanketRequest.status, 201);
  assert.equal(jacketRequest.status, 201);

  // 3. Volunteer A claims 6 blankets. Volunteer B races for 5 and is rejected.
  const claimA = await h.invoke(
    claimsHandler.create,
    h.event(volunteerA.token, {
      body: { bundleId: blanketBundleId, requestId: blanketRequest.body.request.requestId, quantity: 6 },
      idempotencyKey: `workflow-claim-a-${blanketBundleId}`,
    }),
  );
  assert.equal(claimA.status, 201);
  assert.equal(claimA.body.delivery.requestVersion, 1);
  const deliveryAId = claimA.body.delivery.deliveryId;

  const claimB = await h.invoke(
    claimsHandler.create,
    h.event(volunteerB.token, {
      body: { bundleId: blanketBundleId, requestId: blanketRequest.body.request.requestId, quantity: 5 },
      idempotencyKey: `workflow-claim-b-${blanketBundleId}`,
    }),
  );
  assert.equal(claimB.status, 409);
  assert.equal(claimB.body.error.code, 'INSUFFICIENT_STOCK');
  assert.equal(claimB.body.error.availableQuantity, 4);
  assert.match(claimB.body.error.message, /only 4/i);

  let dashboard = await h.invoke(dashboardHandler.admin, h.event(admin.token));
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.needsReviewCount, 0);

  // 4. Shelter A changes the blanket request to 10. Delivery A is flagged.
  const changed = await h.invoke(
    requestHandler.update,
    h.event(shelterManager.token, {
      params: { requestId: blanketRequest.body.request.requestId },
      body: { requestedQuantity: 10 },
    }),
  );
  assert.equal(changed.status, 200);
  assert.equal(changed.body.request.requestVersion, 2);
  assert.ok(changed.body.flaggedDeliveryIds.includes(deliveryAId));

  let deliveryA = await getItem('Deliveries', { deliveryId: deliveryAId });
  assert.equal(deliveryA.status, 'NEEDS_REVIEW');
  assert.equal(deliveryA.requestVersion, 1);
  assert.equal(deliveryA.quantity, 6);

  const originalClaim = await getItem('Claims', { claimId: claimA.body.claim.claimId });
  assert.equal(originalClaim.quantity, 6, 'existing claim must keep its original quantity');

  dashboard = await h.invoke(dashboardHandler.admin, h.event(admin.token));
  assert.equal(dashboard.body.needsReviewCount, 1);
  assert.ok(
    dashboard.body.needsReviewDeliveries.some((d) => d.deliveryId === deliveryAId),
    'admin must see the flagged delivery',
  );

  const blockedStart = await h.invoke(
    deliveryHandler.start,
    h.event(volunteerA.token, { params: { deliveryId: deliveryAId } }),
  );
  assert.equal(blockedStart.status, 409);
  assert.equal(blockedStart.body.error.code, 'NEEDS_REVIEW');

  // 5. Collection manager confirms pickup, then admin approves the revision.
  const pickup = await h.invoke(
    claimsHandler.pickup,
    h.event(collectionManager.token, { params: { claimId: claimA.body.claim.claimId } }),
  );
  assert.equal(pickup.status, 200);
  assert.equal(pickup.body.claim.status, 'PICKED_UP');

  const approval = await h.invoke(
    deliveryHandler.approveRevision,
    h.event(admin.token, { params: { deliveryId: deliveryAId } }),
  );
  assert.equal(approval.status, 200);
  assert.equal(approval.body.collectedQuantity, 6);
  assert.equal(approval.body.releasedQuantity, 0);
  assert.equal(approval.body.supplementalQuantity, 4);
  assert.equal(approval.body.supplementalDelivery.quantity, 4);
  assert.equal(approval.body.supplementalDelivery.requestVersion, 2);
  assert.equal(approval.body.delivery.status, 'ACTIVE');

  dashboard = await h.invoke(dashboardHandler.admin, h.event(admin.token));
  assert.equal(dashboard.body.needsReviewCount, 0);

  // 6. Volunteer completes delivery A; shelter confirms receipt.
  const started = await h.invoke(
    deliveryHandler.start,
    h.event(volunteerA.token, { params: { deliveryId: deliveryAId } }),
  );
  assert.equal(started.status, 200);

  const completed = await h.invoke(
    deliveryHandler.complete,
    h.event(volunteerA.token, { params: { deliveryId: deliveryAId } }),
  );
  assert.equal(completed.status, 200);
  assert.equal(completed.body.delivery.status, 'AWAITING_RECEIPT');

  const receipt = await h.invoke(
    deliveryHandler.confirmReceipt,
    h.event(shelterManager.token, { params: { deliveryId: deliveryAId } }),
  );
  assert.equal(receipt.status, 200);
  assert.equal(receipt.body.delivery.status, 'COMPLETED');

  const blanketStock = await h.bundleState(blanketBundleId);
  assert.equal(blanketStock.availableQuantity, 0);
  assert.equal(blanketStock.reservedQuantity, 4);
  assert.equal(blanketStock.pickedUpQuantity, 0);
  assert.equal(blanketStock.deliveredQuantity, 6);
  h.assertInvariant(assert, blanketStock, 10);

  const updatedRequest = await getItem('Requests', { requestId: blanketRequest.body.request.requestId });
  assert.equal(updatedRequest.fulfilledQuantity, 6);
  assert.equal(updatedRequest.requestedQuantity, 10);

  dashboard = await h.invoke(dashboardHandler.admin, h.event(admin.token));
  assert.equal(dashboard.body.totals.totalUnits, 20);
  assert.equal(dashboard.body.totals.availableUnits, 10);
  assert.equal(dashboard.body.totals.reservedUnits, 4);
  assert.equal(dashboard.body.totals.deliveredUnits, 6);
  assert.equal(dashboard.body.completedDeliveryCount, 1);
  assert.equal(dashboard.body.completionRate, 60);

  // The audit trail tells the whole story.
  const claimAudit = await h.invoke(
    dashboardHandler.auditLog,
    h.event(admin.token, { query: { entityId: claimA.body.claim.claimId } }),
  );
  const claimActions = claimAudit.body.items.map((entry) => entry.action);
  for (const action of ['CLAIM_CREATED', 'CLAIM_PICKED_UP', 'CLAIM_RECEIVED']) {
    assert.ok(claimActions.includes(action), `missing audit action ${action}`);
  }

  const deliveryAudit = await h.invoke(
    dashboardHandler.auditLog,
    h.event(admin.token, { query: { entityId: deliveryAId } }),
  );
  const deliveryActions = deliveryAudit.body.items.map((entry) => entry.action);
  for (const action of [
    'DELIVERY_NEEDS_REVIEW',
    'DELIVERY_REVISION_APPROVED',
    'DELIVERY_STARTED',
    'DELIVERY_COMPLETED',
    'DELIVERY_RECEIPT_CONFIRMED',
  ]) {
    assert.ok(deliveryActions.includes(action), `missing audit action ${action}`);
  }
});
