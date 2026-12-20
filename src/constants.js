'use strict';

/**
 * Shared constants and validation vocabularies.
 * Keeping these in one file keeps the UI and API speaking the same language.
 */

const ROLES = {
  ADMIN: 'ADMIN',
  COLLECTION_MANAGER: 'COLLECTION_MANAGER',
  SHELTER_MANAGER: 'SHELTER_MANAGER',
  VOLUNTEER: 'VOLUNTEER',
};

const CLAIM_STATUS = {
  CLAIMED: 'CLAIMED',
  PICKED_UP: 'PICKED_UP',
  IN_TRANSIT: 'IN_TRANSIT',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
};

/**
 * Explicit claim state machine. Anything not listed here is rejected with 409.
 * See src/services/claims.js for where this table is consulted.
 */
const CLAIM_TRANSITIONS = {
  CLAIMED: ['PICKED_UP', 'CANCELLED', 'EXPIRED'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
  EXPIRED: [],
};

const DELIVERY_STATUS = {
  ACTIVE: 'ACTIVE',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  IN_TRANSIT: 'IN_TRANSIT',
  AWAITING_RECEIPT: 'AWAITING_RECEIPT',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

/**
 * Public donation offers. This is deliberately separate from Inventory:
 * an offer is a promise on a porch, not counted stock. A volunteer collects
 * it, a collection point records the drop-off, and only then does a manager
 * decide whether to add a counted bundle to Inventory.
 */
const DONATION_STATUS = {
  PENDING: 'PENDING',
  COLLECTED: 'COLLECTED',
  RECEIVED: 'RECEIVED',
  CANCELLED: 'CANCELLED',
};

const DONATION_TRANSITIONS = {
  PENDING: ['COLLECTED', 'CANCELLED'],
  COLLECTED: ['RECEIVED'],
  RECEIVED: [],
  CANCELLED: [],
};

/**
 * Metropolitan city centroids used by the OpenStreetMap donation map and to derive
 * coordinates when a donor picks a city without clicking the map. Real
 * online geocoding is not required; these are approximate city centres.
 */
const DONATION_AREAS = {
  'Delhi NCR': { lat: 28.6139, lng: 77.209 },
  Gurugram: { lat: 28.4595, lng: 77.0266 },
  Noida: { lat: 28.5355, lng: 77.391 },
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Kolkata: { lat: 22.5726, lng: 88.3639 },
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Jaipur: { lat: 26.9124, lng: 75.7873 },
  Lucknow: { lat: 26.8467, lng: 80.9462 },
  Chandigarh: { lat: 30.7333, lng: 76.7794 },
  Indore: { lat: 22.7196, lng: 75.8577 },
  Kochi: { lat: 9.9312, lng: 76.2673 },
  Guwahati: { lat: 26.1445, lng: 91.7362 },
};

/** Bounds for accepting a map pin from the public donation form. */
const DONATION_BOUNDS = {
  minLat: 6.5,
  maxLat: 36.5,
  minLng: 68,
  maxLng: 98,
};

const REQUEST_STATUS = {
  OPEN: 'OPEN',
  FULFILLED: 'FULFILLED',
};

const URGENCY = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const CONDITION = ['NEW', 'GOOD', 'FAIR'];
const ITEM_TYPES = ['BLANKET', 'JACKET', 'SLEEPING_BAG', 'GLOVES', 'HAT', 'SOCKS', 'OTHER'];

/** Claims in these states have physically left the collection point. */
const COLLECTED_CLAIM_STATUSES = [
  CLAIM_STATUS.PICKED_UP,
  CLAIM_STATUS.IN_TRANSIT,
  CLAIM_STATUS.DELIVERED,
];

/** Claims in these states still hold reserved stock. */
const HOLDING_CLAIM_STATUSES = [CLAIM_STATUS.CLAIMED];

function canTransition(from, to) {
  return Boolean(CLAIM_TRANSITIONS[from]?.includes(to));
}

function canTransitionDonation(from, to) {
  return Boolean(DONATION_TRANSITIONS[from]?.includes(to));
}

module.exports = {
  ROLES,
  CLAIM_STATUS,
  CLAIM_TRANSITIONS,
  DELIVERY_STATUS,
  REQUEST_STATUS,
  URGENCY,
  CONDITION,
  ITEM_TYPES,
  COLLECTED_CLAIM_STATUSES,
  HOLDING_CLAIM_STATUSES,
  DONATION_STATUS,
  DONATION_TRANSITIONS,
  DONATION_AREAS,
  DONATION_BOUNDS,
  canTransition,
  canTransitionDonation,
};
