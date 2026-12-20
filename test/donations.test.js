'use strict';

/**
 * Public donation offers: anonymous submission, privacy-safe live summary,
 * volunteer pickup, drop-off receipt, and role enforcement.
 */

require('./helpers/env');

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers/fixtures');
const donationsHandler = require('../src/handlers/donations');
const { getItem } = require('../src/db');

before(async () => {
  await h.setup();
  await h.clearData();
});

function offer(overrides = {}) {
  return {
    donorName: h.uid('Donor'),
    email: `${h.uid('donor')}@test.example`,
    address: `${h.uid('addr')} Test Avenue, New Delhi`,
    area: 'Delhi NCR',
    itemType: 'BLANKET',
    quantity: 4,
    condition: 'NEW',
    note: 'Porch pickup after 5pm.',
    ...overrides,
  };
}

async function createOffer(overrides = {}) {
  return h.invoke(donationsHandler.createPublic, h.event(null, { body: offer(overrides) }));
}

test('public offer is accepted without a token and the summary stays private', async () => {
  const body = offer({
    donorName: 'Privacy Tester',
    email: 'privacy-tester@example.test',
    address: '999 Secret Porch Lane, New Delhi',
    quantity: 13,
    photo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==',
  });

  const created = await h.invoke(donationsHandler.createPublic, h.event(null, { body }));
  assert.equal(created.status, 201);
  assert.match(created.body.donation.donationId, /^DON-/);
  assert.equal(created.body.donation.status, 'PENDING');
  assert.equal(created.body.donation.quantity, 13);

  const summary = await h.invoke(donationsHandler.publicSummary, h.event(null));
  assert.equal(summary.status, 200);
  assert.ok(summary.body.totals.donationCount >= 1);
  assert.ok(summary.body.totals.blanketCount >= 13);

  const delhi = summary.body.areas.find((area) => area.area === 'Delhi NCR');
  assert.ok(delhi);
  assert.ok(delhi.itemCount >= 13);

  const serialized = JSON.stringify(summary.body);
  assert.equal(serialized.includes('privacy-tester@example.test'), false);
  assert.equal(serialized.includes('999 Secret Porch Lane'), false);
  assert.equal(serialized.includes('data:image'), false);

  const receipt = summary.body.recent.find((entry) => entry.donationId === created.body.donation.donationId);
  assert.ok(receipt);
  assert.equal(receipt.donorDisplay, 'Privacy T.');
  assert.equal(Object.hasOwn(receipt, 'address'), false);
});

test('public validation rejects incomplete or malformed offers', async () => {
  const cases = [
    { body: offer({ email: undefined, phone: undefined }), field: 'contact' },
    { body: offer({ quantity: 0 }), field: 'quantity' },
    { body: offer({ area: 'Atlantis' }), field: 'area' },
    { body: offer({ itemType: 'PIANO' }), field: 'itemType' },
    { body: offer({ photo: 'https://example.com/photo.jpg' }), field: 'photo' },
    { body: offer({ lat: 90, lng: 0 }), field: 'lat' },
  ];

  for (const testCase of cases) {
    const result = await h.invoke(donationsHandler.createPublic, h.event(null, { body: testCase.body }));
    assert.equal(result.status, 400, `expected 400 for ${testCase.field}`);
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }
});

test('a donation without a preferred point is routed to the nearest active point', async () => {
  const west = await h.makePoint({ name: 'Dwarka Point', lat: 28.59, lng: 77.04 });
  const east = await h.makePoint({ name: 'Noida Point', lat: 28.53, lng: 77.39 });

  const created = await createOffer({ area: 'Gurugram', lat: 28.4595, lng: 77.0266 });
  assert.equal(created.status, 201);
  assert.equal(created.body.donation.pointId, west);
  assert.notEqual(created.body.donation.pointId, east);
  assert.equal(created.body.donation.pointName, 'Dwarka Point');
});

test('volunteers see full pickup details, shelter managers do not, and managers see their point only', async () => {
  const pointId = await h.makePoint();
  const otherPointId = await h.makePoint();
  const own = await createOffer({ pointId });
  const other = await createOffer({ pointId: otherPointId });
  assert.equal(own.status, 201);
  assert.equal(other.status, 201);

  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);
  const shelterManager = await h.makeUser(h.ROLES.SHELTER_MANAGER, { shelterId: await h.makeShelter() });
  const collectionManager = await h.makeUser(h.ROLES.COLLECTION_MANAGER, { pointId });

  const volunteerList = await h.invoke(donationsHandler.list, h.event(volunteer.token));
  assert.equal(volunteerList.status, 200);
  const ownRow = volunteerList.body.items.find((item) => item.donationId === own.body.donation.donationId);
  assert.ok(ownRow);
  assert.match(ownRow.address, /Test Avenue/);
  assert.ok(ownRow.email);

  const shelterList = await h.invoke(donationsHandler.list, h.event(shelterManager.token));
  assert.equal(shelterList.status, 403);
  assert.equal(shelterList.body.error.code, 'FORBIDDEN');

  const managerList = await h.invoke(donationsHandler.list, h.event(collectionManager.token));
  assert.equal(managerList.status, 200);
  const managerIds = managerList.body.items.map((item) => item.donationId);
  assert.ok(managerIds.includes(own.body.donation.donationId));
  assert.equal(managerIds.includes(other.body.donation.donationId), false);
});

test('a pickup is conditional: exactly one volunteer can collect an offer', async () => {
  const created = await createOffer();
  const donationId = created.body.donation.donationId;
  const jordan = await h.makeUser(h.ROLES.VOLUNTEER, { fullName: 'Jordan Blake' });
  const mei = await h.makeUser(h.ROLES.VOLUNTEER, { fullName: 'Mei Chen' });

  const first = await h.invoke(
    donationsHandler.collect,
    h.event(jordan.token, { params: { donationId } }),
  );
  assert.equal(first.status, 200);
  assert.equal(first.body.donation.status, 'COLLECTED');
  assert.equal(first.body.donation.collectedByName, 'Jordan Blake');

  const second = await h.invoke(
    donationsHandler.collect,
    h.event(mei.token, { params: { donationId } }),
  );
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'DONATION_ALREADY_HANDLED');
  assert.equal(second.body.error.currentStatus, 'COLLECTED');

  const stored = await getItem('Donations', { donationId });
  assert.equal(stored.collectedBy, jordan.user.userId);

  const actions = await h.auditActions(donationId);
  assert.ok(actions.includes('DONATION_OFFERED'));
  assert.ok(actions.includes('DONATION_COLLECTED'));
});

test('only the destination point can record the drop-off', async () => {
  const pointId = await h.makePoint();
  const otherPointId = await h.makePoint();
  const manager = await h.makeUser(h.ROLES.COLLECTION_MANAGER, { pointId });
  const otherManager = await h.makeUser(h.ROLES.COLLECTION_MANAGER, { pointId: otherPointId });
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);

  const created = await createOffer({ pointId });
  const donationId = created.body.donation.donationId;

  const tooEarly = await h.invoke(
    donationsHandler.receive,
    h.event(manager.token, { params: { donationId } }),
  );
  assert.equal(tooEarly.status, 409);
  assert.equal(tooEarly.body.error.code, 'DONATION_NOT_COLLECTED');

  await h.invoke(donationsHandler.collect, h.event(volunteer.token, { params: { donationId } }));

  const wrongPoint = await h.invoke(
    donationsHandler.receive,
    h.event(otherManager.token, { params: { donationId } }),
  );
  assert.equal(wrongPoint.status, 403);

  const received = await h.invoke(
    donationsHandler.receive,
    h.event(manager.token, { params: { donationId } }),
  );
  assert.equal(received.status, 200);
  assert.equal(received.body.donation.status, 'RECEIVED');
  assert.equal(received.body.donation.receivedByName, manager.user.fullName);

  const duplicate = await h.invoke(
    donationsHandler.receive,
    h.event(manager.token, { params: { donationId } }),
  );
  assert.equal(duplicate.status, 409);

  const actions = await h.auditActions(donationId);
  assert.ok(actions.includes('DONATION_RECEIVED'));
});

test('admin donation overview groups the city by area and is admin-only', async () => {
  await createOffer({ area: 'Kochi', quantity: 9, itemType: 'BLANKET' });
  await createOffer({ area: 'Jaipur', quantity: 3, itemType: 'JACKET' });

  const admin = await h.makeUser(h.ROLES.ADMIN);
  const volunteer = await h.makeUser(h.ROLES.VOLUNTEER);

  const overview = await h.invoke(donationsHandler.overview, h.event(admin.token));
  assert.equal(overview.status, 200);
  assert.ok(overview.body.totals.donationCount >= 2);
  assert.ok(overview.body.totals.itemCount >= 12);
  assert.ok(overview.body.areas.some((area) => area.area === 'Kochi'));
  assert.ok(overview.body.byItem.some((row) => row.itemType === 'JACKET'));
  assert.ok(overview.body.locations.every((location) => typeof location.lat === 'number'));
  assert.ok(overview.body.recent.every((row) => !Object.hasOwn(row, 'photo')));

  const forbidden = await h.invoke(donationsHandler.overview, h.event(volunteer.token));
  assert.equal(forbidden.status, 403);
});
