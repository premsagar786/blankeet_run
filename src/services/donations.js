'use strict';

/**
 * Public donation offers.
 *
 * The flow is intentionally separate from Inventory and Claims:
 *   public donor → PENDING offer → volunteer COLLECTED → point RECEIVED
 *
 * An offer only becomes counted stock when a collection manager adds a bundle.
 * That keeps the `quantity = available + reserved + pickedUp + delivered + damaged`
 * invariant honest: a promise on a porch is not stock until someone weighs it.
 */

const { getItem, scanAll, tables, transactWrite } = require('../db');
const {
  ApiError,
  requireRole,
  requireString,
  optionalString,
  requireInt,
  requireEnum,
} = require('../http');
const {
  ROLES,
  DONATION_STATUS,
  DONATION_TRANSITIONS,
  DONATION_AREAS,
  DONATION_BOUNDS,
  ITEM_TYPES,
  CONDITION,
} = require('../constants');
const { makeId } = require('../ids');
const { auditPut, nowIso } = require('../audit');
const { isTransactionCanceled } = require('../transactions');

const MAX_PHOTO_CHARS = 240000;
const AREA_NAMES = Object.keys(DONATION_AREAS);
const STATUS_ORDER = {
  [DONATION_STATUS.PENDING]: 0,
  [DONATION_STATUS.COLLECTED]: 1,
  [DONATION_STATUS.RECEIVED]: 2,
  [DONATION_STATUS.CANCELLED]: 3,
};

const PUBLIC_VISIBLE_STATUSES = [DONATION_STATUS.PENDING, DONATION_STATUS.COLLECTED, DONATION_STATUS.RECEIVED];

function sum(items, field) {
  return items.reduce((total, item) => total + Number(item[field] || 0), 0);
}

function byCreatedAt(a, b) {
  return String(b.createdAt).localeCompare(String(a.createdAt));
}

function byDonationPriority(a, b) {
  const status = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
  if (status !== 0) return status;
  return byCreatedAt(a, b);
}

function displayName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'A neighbour';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

function requireArea(value) {
  const area = requireString(value, 'area', { max: 80 });
  if (!DONATION_AREAS[area]) {
    throw new ApiError(400, 'VALIDATION_ERROR', `area must be one of: ${AREA_NAMES.join(', ')}.`, {
      field: 'area',
      allowed: AREA_NAMES,
    });
  }
  return area;
}

function optionalCoordinate(value, field, min, max) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = typeof value === 'string' ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be between ${min} and ${max}.`, { field });
  }
  return Math.round(parsed * 100000) / 100000;
}

function parsePhoto(value) {
  const photo = optionalString(value, 'photo', { max: MAX_PHOTO_CHARS });
  if (!photo) return null;
  if (!/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/i.test(photo)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'photo must be an inline image data URL.', { field: 'photo' });
  }
  return photo;
}

function publicReceipt(donation) {
  return {
    donationId: donation.donationId,
    donorName: donation.donorName,
    area: donation.area,
    itemType: donation.itemType,
    quantity: donation.quantity,
    condition: donation.condition,
    status: donation.status,
    pointId: donation.pointId || null,
    pointName: donation.pointName || null,
    createdAt: donation.createdAt,
  };
}

function areaBucket(areaName, donations) {
  const inArea = donations.filter((donation) => donation.area === areaName);
  const centroid = DONATION_AREAS[areaName];
  return {
    area: areaName,
    lat: centroid.lat,
    lng: centroid.lng,
    donationCount: inArea.length,
    itemCount: sum(inArea, 'quantity'),
    blanketCount: sum(
      inArea.filter((donation) => donation.itemType === 'BLANKET'),
      'quantity',
    ),
    pendingCount: inArea.filter((donation) => donation.status === DONATION_STATUS.PENDING).length,
    collectedCount: inArea.filter((donation) => donation.status === DONATION_STATUS.COLLECTED).length,
    receivedCount: inArea.filter((donation) => donation.status === DONATION_STATUS.RECEIVED).length,
  };
}

function totalsFor(donations) {
  const active = donations.filter((donation) => donation.status !== DONATION_STATUS.CANCELLED);
  const donors = new Set(active.map((donation) => String(donation.donorName || '').trim().toLowerCase()));
  return {
    donationCount: active.length,
    itemCount: sum(active, 'quantity'),
    blanketCount: sum(
      active.filter((donation) => donation.itemType === 'BLANKET'),
      'quantity',
    ),
    donorCount: donors.size,
    areaCount: new Set(active.map((donation) => donation.area)).size,
    pendingCount: active.filter((donation) => donation.status === DONATION_STATUS.PENDING).length,
    collectedCount: active.filter((donation) => donation.status === DONATION_STATUS.COLLECTED).length,
    receivedCount: active.filter((donation) => donation.status === DONATION_STATUS.RECEIVED).length,
  };
}

async function activePoints() {
  const points = await scanAll('CollectionPoints');
  return points
    .filter((point) => point.status === 'ACTIVE')
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * Donations without an explicit drop-off are routed to the closest active
 * collection point, so a volunteer never collects an offer that no point can
 * receive. Seed points carry lat/lng; the fallback keeps the API honest if a
 * deployment has points without coordinates.
 */
function nearestPoint(points, lat, lng) {
  let best = null;
  let bestDistance = Infinity;
  for (const point of points) {
    if (typeof point.lat !== 'number' || typeof point.lng !== 'number') continue;
    const dx = point.lng - lng;
    const dy = point.lat - lat;
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = point;
    }
  }
  return best || points[0] || null;
}

/** Public, unauthenticated donation submission. No account required. */
async function createPublicDonation(body = {}) {
  const donorName = requireString(body.donorName, 'donorName', { max: 120 });
  const email = optionalString(body.email, 'email', { max: 160 });
  const phone = optionalString(body.phone, 'phone', { max: 40 });

  if (!email && !phone) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Provide an email or phone number so a volunteer can coordinate pickup.',
      { field: 'contact' },
    );
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'email must be a valid address.', { field: 'email' });
  }

  const address = requireString(body.address, 'address', { max: 240 });
  const area = requireArea(body.area);
  const itemType = requireEnum(body.itemType, 'itemType', ITEM_TYPES);
  const quantity = requireInt(body.quantity, 'quantity', { min: 1, max: 500 });
  const condition = requireEnum(body.condition || 'GOOD', 'condition', CONDITION);
  const note = optionalString(body.note, 'note', { max: 500 });
  const photo = parsePhoto(body.photo);

  const centroid = DONATION_AREAS[area];
  const lat =
    optionalCoordinate(body.lat, 'lat', DONATION_BOUNDS.minLat, DONATION_BOUNDS.maxLat) ?? centroid.lat;
  const lng =
    optionalCoordinate(body.lng, 'lng', DONATION_BOUNDS.minLng, DONATION_BOUNDS.maxLng) ?? centroid.lng;

  let point = null;
  if (body.pointId) {
    const pointId = requireString(body.pointId, 'pointId', { max: 100 });
    point = await getItem('CollectionPoints', { pointId });
    if (!point || point.status !== 'ACTIVE') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Choose an active collection point for drop-off.', {
        field: 'pointId',
      });
    }
  } else {
    point = nearestPoint(await activePoints(), lat, lng);
  }

  const now = nowIso();
  const donation = {
    donationId: makeId('DON'),
    donorName,
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    address,
    area,
    lat,
    lng,
    itemType,
    quantity,
    condition,
    ...(note ? { note } : {}),
    ...(photo ? { photo } : {}),
    ...(point ? { pointId: point.pointId, pointName: point.name } : {}),
    status: DONATION_STATUS.PENDING,
    source: 'PUBLIC',
    createdAt: now,
    updatedAt: now,
  };

  await transactWrite([
    { Put: { TableName: tables.Donations, Item: donation } },
    auditPut({
      entityType: 'DONATION',
      entityId: donation.donationId,
      action: 'DONATION_OFFERED',
      performedBy: 'public-donor',
      oldValue: null,
      newValue: {
        donorName,
        area,
        itemType,
        quantity,
        condition,
        status: DONATION_STATUS.PENDING,
        ...(point ? { pointId: point.pointId } : {}),
      },
      timestamp: now,
    }),
  ]);

  return { donation: publicReceipt(donation) };
}

/**
 * Authenticated detail list. Volunteers need the address and contact details;
 * collection managers only see offers headed to their own point.
 */
async function listDonations(user) {
  requireRole(user, [ROLES.ADMIN, ROLES.COLLECTION_MANAGER, ROLES.VOLUNTEER]);

  const all = await scanAll('Donations');
  let items = all;
  if (user.role === ROLES.COLLECTION_MANAGER) {
    items = all.filter((donation) => donation.pointId === user.pointId);
  }
  return items.sort(byDonationPriority);
}

async function getDonation(donationId) {
  const donation = await getItem('Donations', { donationId });
  if (!donation) {
    throw new ApiError(404, 'DONATION_NOT_FOUND', 'That donation offer does not exist.');
  }
  return donation;
}

/** A volunteer claims a porch pickup. Conditional on PENDING. */
async function collectDonation(user, donationId) {
  requireRole(user, [ROLES.VOLUNTEER, ROLES.ADMIN]);
  const donation = await getDonation(donationId);

  if (donation.status !== DONATION_STATUS.PENDING) {
    throw new ApiError(409, 'DONATION_ALREADY_HANDLED', 'That donation is no longer waiting for pickup.', {
      currentStatus: donation.status,
    });
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Donations,
          Key: { donationId },
          UpdateExpression:
            'SET #status = :next, collectedBy = :by, collectedByName = :byName, collectedAt = :at, updatedAt = :at',
          ConditionExpression: '#status = :pending',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':next': DONATION_STATUS.COLLECTED,
            ':pending': DONATION_STATUS.PENDING,
            ':by': user.userId,
            ':byName': user.fullName,
            ':at': now,
          },
        },
      },
      auditPut({
        entityType: 'DONATION',
        entityId: donationId,
        action: 'DONATION_COLLECTED',
        performedBy: user.userId,
        oldValue: { status: DONATION_STATUS.PENDING },
        newValue: { status: DONATION_STATUS.COLLECTED, collectedBy: user.userId, collectedAt: now },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      const current = await getItem('Donations', { donationId });
      throw new ApiError(409, 'DONATION_ALREADY_HANDLED', 'Another volunteer picked up this offer first.', {
        currentStatus: current?.status || DONATION_STATUS.COLLECTED,
      });
    }
    throw error;
  }

  return { donation: await getItem('Donations', { donationId }) };
}

/** A collection point records the drop-off. Conditional on COLLECTED. */
async function receiveDonation(user, donationId) {
  requireRole(user, [ROLES.COLLECTION_MANAGER, ROLES.ADMIN]);
  const donation = await getDonation(donationId);

  if (
    user.role === ROLES.COLLECTION_MANAGER &&
    (!donation.pointId || donation.pointId !== user.pointId)
  ) {
    throw new ApiError(403, 'FORBIDDEN', 'That donation is headed to a different collection point.');
  }
  if (donation.status !== DONATION_STATUS.COLLECTED) {
    throw new ApiError(409, 'DONATION_NOT_COLLECTED', 'The donation must be collected before it can be received.', {
      currentStatus: donation.status,
    });
  }

  const now = nowIso();
  try {
    await transactWrite([
      {
        Update: {
          TableName: tables.Donations,
          Key: { donationId },
          UpdateExpression:
            'SET #status = :next, receivedBy = :by, receivedByName = :byName, receivedAt = :at, updatedAt = :at',
          ConditionExpression: '#status = :collected',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':next': DONATION_STATUS.RECEIVED,
            ':collected': DONATION_STATUS.COLLECTED,
            ':by': user.userId,
            ':byName': user.fullName,
            ':at': now,
          },
        },
      },
      auditPut({
        entityType: 'DONATION',
        entityId: donationId,
        action: 'DONATION_RECEIVED',
        performedBy: user.userId,
        oldValue: { status: DONATION_STATUS.COLLECTED },
        newValue: { status: DONATION_STATUS.RECEIVED, receivedBy: user.userId, receivedAt: now },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      const current = await getItem('Donations', { donationId });
      throw new ApiError(409, 'DONATION_NOT_COLLECTED', 'That donation changed before the drop-off was recorded.', {
        currentStatus: current?.status || DONATION_STATUS.COLLECTED,
      });
    }
    throw error;
  }

  return { donation: await getItem('Donations', { donationId }) };
}

/**
 * Public summary used by the landing page and the donation form.
 * It never returns an address, email, or phone number.
 */
async function publicSummary() {
  const [all, points] = await Promise.all([scanAll('Donations'), activePoints()]);
  const active = all.filter((donation) => PUBLIC_VISIBLE_STATUSES.includes(donation.status));

  const areas = AREA_NAMES.map((area) => areaBucket(area, active))
    .filter((bucket) => bucket.donationCount > 0)
    .sort((a, b) => b.itemCount - a.itemCount);

  return {
    generatedAt: nowIso(),
    totals: totalsFor(active),
    areas,
    areaOptions: AREA_NAMES.map((area) => ({ area, ...DONATION_AREAS[area] })),
    recent: [...active]
      .sort(byCreatedAt)
      .slice(0, 6)
      .map((donation) => ({
        donationId: donation.donationId,
        donorDisplay: displayName(donation.donorName),
        area: donation.area,
        itemType: donation.itemType,
        quantity: donation.quantity,
        condition: donation.condition,
        createdAt: donation.createdAt,
      })),
    points: points.map((point) => ({
      pointId: point.pointId,
      name: point.name,
      address: point.address,
    })),
  };
}

/** Admin map view: totals, metro areas, item mix, points, and recent offers. */
async function getDonationOverview(user) {
  requireRole(user, [ROLES.ADMIN]);

  const [all, points] = await Promise.all([scanAll('Donations'), activePoints()]);
  const active = all.filter((donation) => donation.status !== DONATION_STATUS.CANCELLED);

  const areas = AREA_NAMES.map((area) => areaBucket(area, active))
    .filter((bucket) => bucket.donationCount > 0)
    .sort((a, b) => b.itemCount - a.itemCount);

  const byItem = ITEM_TYPES.map((itemType) => {
    const matching = active.filter((donation) => donation.itemType === itemType);
    return {
      itemType,
      donationCount: matching.length,
      itemCount: sum(matching, 'quantity'),
    };
  })
    .filter((row) => row.donationCount > 0)
    .sort((a, b) => b.itemCount - a.itemCount);

  return {
    generatedAt: nowIso(),
    totals: totalsFor(active),
    areas,
    byItem,
    points: points.map((point) => {
      const matching = active.filter((donation) => donation.pointId === point.pointId);
      return {
        pointId: point.pointId,
        pointName: point.name,
        address: point.address,
        donationCount: matching.length,
        itemCount: sum(matching, 'quantity'),
        receivedCount: matching.filter((donation) => donation.status === DONATION_STATUS.RECEIVED).length,
      };
    }),
    locations: active
      .filter((donation) => typeof donation.lat === 'number' && typeof donation.lng === 'number')
      .map((donation) => ({
        donationId: donation.donationId,
        donorName: donation.donorName,
        area: donation.area,
        lat: donation.lat,
        lng: donation.lng,
        itemType: donation.itemType,
        quantity: donation.quantity,
        status: donation.status,
      })),
    recent: [...active]
      .sort(byCreatedAt)
      .slice(0, 10)
      .map((donation) => ({
        donationId: donation.donationId,
        donorName: donation.donorName,
        area: donation.area,
        address: donation.address,
        itemType: donation.itemType,
        quantity: donation.quantity,
        condition: donation.condition,
        status: donation.status,
        pointId: donation.pointId || null,
        pointName: donation.pointName || null,
        hasPhoto: Boolean(donation.photo),
        createdAt: donation.createdAt,
      })),
  };
}

module.exports = {
  createPublicDonation,
  listDonations,
  collectDonation,
  receiveDonation,
  publicSummary,
  getDonationOverview,
  DONATION_TRANSITIONS,
};
