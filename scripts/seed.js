'use strict';

/**
 * Seed sample data for local development and testing.
 *
 * Two collection points, two shelters, one account per role, and a second
 * collection manager so both points are usable. No claims or deliveries are
 * created. Accounts receive scrypt password hashes from SEED_PASSWORD.
 */

const { putItem } = require('../src/db');
const { emptyStock } = require('../src/services/inventory');
const { DONATION_AREAS } = require('../src/constants');
const { createTables } = require('./create-tables');
const { hashPassword } = require('../src/passwords');
const { donationPhoto } = require('./seed-photos');

const NOW = new Date().toISOString();

const collectionPoints = [
  {
    pointId: 'P-A',
    name: 'Koramangala Community Centre',
    address: '80 Feet Road, Koramangala 4th Block, Bengaluru 560034',
    lat: 12.9352,
    lng: 77.6245,
    contact: 'front-desk@koramangala.example',
    status: 'ACTIVE',
  },
  {
    pointId: 'P-B',
    name: 'Sector 18 Community Hall',
    address: 'Sector 18 Market Road, Noida 201301',
    lat: 28.5708,
    lng: 77.326,
    contact: 'winter-drive@sector18.example',
    status: 'ACTIVE',
  },
];

const shelters = [
  {
    shelterId: 'S-A',
    name: 'Umeed Night Shelter',
    address: '24 Paharganj Road, New Delhi 110055',
    contact: 'coordinator@umeed.example',
    status: 'ACTIVE',
  },
  {
    shelterId: 'S-B',
    name: 'Sahara Winter Shelter',
    address: '8 Sadar Bazaar Road, Gurugram 122001',
    contact: 'team@saharawinter.example',
    status: 'ACTIVE',
  },
];

const users = [
  {
    userId: 'U-ADMIN',
    fullName: 'Priya Sharma',
    email: 'priya@blanketrun.example',
    role: 'ADMIN',
    status: 'ACTIVE',
  },
  {
    userId: 'U-CM-A',
    fullName: 'Arjun Mehta',
    email: 'arjun@blanketrun.example',
    role: 'COLLECTION_MANAGER',
    pointId: 'P-A',
    status: 'ACTIVE',
  },
  {
    userId: 'U-CM-B',
    fullName: 'Neha Kapoor',
    email: 'neha@blanketrun.example',
    role: 'COLLECTION_MANAGER',
    pointId: 'P-B',
    status: 'ACTIVE',
  },
  {
    userId: 'U-SM-A',
    fullName: 'Ananya Iyer',
    email: 'ananya@blanketrun.example',
    role: 'SHELTER_MANAGER',
    shelterId: 'S-A',
    status: 'ACTIVE',
  },
  {
    userId: 'U-SM-B',
    fullName: 'Rohan Verma',
    email: 'rohan@blanketrun.example',
    role: 'SHELTER_MANAGER',
    shelterId: 'S-B',
    status: 'ACTIVE',
  },
  {
    userId: 'U-VOL-1',
    fullName: 'Aditya Rao',
    email: 'aditya@blanketrun.example',
    role: 'VOLUNTEER',
    status: 'ACTIVE',
  },
  {
    userId: 'U-VOL-2',
    fullName: 'Sneha Patel',
    email: 'sneha@blanketrun.example',
    role: 'VOLUNTEER',
    status: 'ACTIVE',
  },
  {
    userId: 'U-VOL-3',
    fullName: 'Karan Singh',
    email: 'karan@blanketrun.example',
    role: 'VOLUNTEER',
    status: 'ACTIVE',
  },
  {
    userId: 'U-VOL-4',
    fullName: 'Meera Nair',
    email: 'meera@blanketrun.example',
    role: 'VOLUNTEER',
    status: 'ACTIVE',
  },
];

function bundle(overrides) {
  return {
    ...emptyStock(overrides.quantity),
    ...overrides,
    status: 'ACTIVE',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const inventory = [
  bundle({
    bundleId: 'BND-101',
    pointId: 'P-A',
    pointName: 'Koramangala Community Centre',
    itemType: 'BLANKET',
    label: 'Kambal wool blankets (adult)',
    condition: 'NEW',
    quantity: 10,
  }),
  bundle({
    bundleId: 'BND-102',
    pointId: 'P-A',
    pointName: 'Koramangala Community Centre',
    itemType: 'JACKET',
    label: 'Insulated winter jackets',
    condition: 'GOOD',
    quantity: 10,
  }),
  bundle({
    bundleId: 'BND-201',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    itemType: 'BLANKET',
    label: 'Fleece blankets',
    condition: 'GOOD',
    quantity: 6,
  }),
  bundle({
    bundleId: 'BND-202',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    itemType: 'JACKET',
    label: 'Packable down jackets',
    condition: 'FAIR',
    quantity: 5,
  }),
];

const requests = [
  {
    requestId: 'REQ-A-101',
    shelterId: 'S-A',
    shelterName: 'Umeed Night Shelter',
    itemType: 'BLANKET',
    requestedQuantity: 6,
    fulfilledQuantity: 0,
    urgency: 'HIGH',
    note: 'Night temperatures are dropping below 5°C in Delhi.',
    requestVersion: 1,
    status: 'OPEN',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    requestId: 'REQ-A-102',
    shelterId: 'S-A',
    shelterName: 'Umeed Night Shelter',
    itemType: 'JACKET',
    requestedQuantity: 4,
    fulfilledQuantity: 0,
    urgency: 'HIGH',
    note: 'Adult sizes medium to extra-large preferred.',
    requestVersion: 1,
    status: 'OPEN',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    requestId: 'REQ-B-101',
    shelterId: 'S-B',
    shelterName: 'Sahara Winter Shelter',
    itemType: 'BLANKET',
    requestedQuantity: 5,
    fulfilledQuantity: 0,
    urgency: 'MEDIUM',
    note: 'For families in the overflow hall.',
    requestVersion: 1,
    status: 'OPEN',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function coords(area, latOffset = 0, lngOffset = 0) {
  const centroid = DONATION_AREAS[area];
  return {
    lat: Math.round((centroid.lat + latOffset) * 100000) / 100000,
    lng: Math.round((centroid.lng + lngOffset) * 100000) / 100000,
  };
}

/**
 * A believable morning of public offers across India's metro cities. Three are
 * already in motion or received so the admin map has more than one colour of
 * status to show, and both collection points have a drop-off waiting.
 */
const donations = [
  {
    donationId: 'DON-2001',
    donorName: 'Ritika Sharma',
    email: 'ritika.sharma@example.org',
    phone: '+91 98100 12345',
    address: 'C-42, Greater Kailash II, New Delhi 110048',
    area: 'Delhi NCR',
    ...coords('Delhi NCR', 0.002, -0.003),
    itemType: 'BLANKET',
    quantity: 12,
    condition: 'NEW',
    note: 'Wool blend, still in the original packing. Pickup after 6pm.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Wool blend blankets', subtitle: '12 blankets · Delhi NCR', index: 0 }),
    status: 'PENDING',
    source: 'PUBLIC',
    createdAt: hoursAgo(2),
    updatedAt: hoursAgo(2),
  },
  {
    donationId: 'DON-2002',
    donorName: 'Rahul Verma',
    email: 'rahul.verma@example.org',
    address: 'Tower 7, DLF Phase 3, Gurugram 122002',
    area: 'Gurugram',
    ...coords('Gurugram', -0.001, 0.004),
    itemType: 'BLANKET',
    quantity: 6,
    condition: 'GOOD',
    note: 'Washed and folded. Two large fleece, four medium.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Fleece blankets', subtitle: '6 blankets · Gurugram', index: 1 }),
    status: 'PENDING',
    source: 'PUBLIC',
    createdAt: hoursAgo(5),
    updatedAt: hoursAgo(5),
  },
  {
    donationId: 'DON-2003',
    donorName: 'Sneha Iyer',
    phone: '+91 98450 22198',
    address: '14, 5th Cross, Indiranagar, Bengaluru 560038',
    area: 'Bengaluru',
    ...coords('Bengaluru', 0.001, -0.002),
    itemType: 'JACKET',
    quantity: 8,
    condition: 'GOOD',
    note: 'Adult winter coats, mostly medium and large. One small repair on the navy coat.',
    pointId: 'P-A',
    pointName: 'Koramangala Community Centre',
    photo: donationPhoto({ title: 'Winter coats', subtitle: '8 jackets · Bengaluru', index: 2 }),
    status: 'PENDING',
    source: 'PUBLIC',
    createdAt: hoursAgo(8),
    updatedAt: hoursAgo(8),
  },
  {
    donationId: 'DON-2004',
    donorName: 'Vikram Nair',
    email: 'vikram.nair@example.org',
    address: 'B-1104, Powai Lake Road, Mumbai 400076',
    area: 'Mumbai',
    ...coords('Mumbai', 0.003, 0.002),
    itemType: 'BLANKET',
    quantity: 10,
    condition: 'GOOD',
    note: 'Ten clean moving blankets. Heavy but warm.',
    pointId: 'P-A',
    pointName: 'Koramangala Community Centre',
    photo: donationPhoto({ title: 'Moving blankets', subtitle: '10 blankets · Mumbai', index: 3 }),
    status: 'COLLECTED',
    collectedBy: 'U-VOL-2',
    collectedByName: 'Sneha Patel',
    collectedAt: hoursAgo(1),
    source: 'PUBLIC',
    createdAt: hoursAgo(20),
    updatedAt: hoursAgo(1),
  },
  {
    donationId: 'DON-2005',
    donorName: 'Ananya Bose',
    email: 'ananya.bose@example.org',
    address: '27B, Ballygunge Circular Road, Kolkata 700019',
    area: 'Kolkata',
    ...coords('Kolkata', -0.002, 0.001),
    itemType: 'SLEEPING_BAG',
    quantity: 4,
    condition: 'NEW',
    note: 'Rated to 0°C. Four separate bags, all with stuff sacks.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Cold-weather bags', subtitle: '4 sleeping bags · Kolkata', index: 4 }),
    status: 'PENDING',
    source: 'PUBLIC',
    createdAt: hoursAgo(11),
    updatedAt: hoursAgo(11),
  },
  {
    donationId: 'DON-2006',
    donorName: 'Arjun Reddy',
    email: 'arjun.reddy@example.org',
    phone: '+91 90000 40110',
    address: 'Plot 58, Jubilee Hills, Hyderabad 500033',
    area: 'Hyderabad',
    ...coords('Hyderabad', 0.002, -0.001),
    itemType: 'BLANKET',
    quantity: 15,
    condition: 'NEW',
    note: 'A workplace drive. Fifteen sealed two-packs.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Workplace blanket drive', subtitle: '15 blankets · Hyderabad', index: 0 }),
    status: 'RECEIVED',
    collectedBy: 'U-VOL-1',
    collectedByName: 'Aditya Rao',
    collectedAt: hoursAgo(26),
    receivedBy: 'U-CM-B',
    receivedByName: 'Neha Kapoor',
    receivedAt: hoursAgo(24),
    source: 'PUBLIC',
    createdAt: hoursAgo(30),
    updatedAt: hoursAgo(24),
  },
  {
    donationId: 'DON-2007',
    donorName: 'Meera Joshi',
    email: 'meera.joshi@example.org',
    address: 'Flat 3, Koregaon Park Lane 5, Pune 411001',
    area: 'Pune',
    ...coords('Pune', -0.002, -0.003),
    itemType: 'BLANKET',
    quantity: 5,
    condition: 'GOOD',
    note: 'Five cotton throws. Please message before pickup.',
    pointId: 'P-A',
    pointName: 'Koramangala Community Centre',
    photo: donationPhoto({ title: 'Cotton throws', subtitle: '5 blankets · Pune', index: 1 }),
    status: 'COLLECTED',
    collectedBy: 'U-VOL-3',
    collectedByName: 'Karan Singh',
    collectedAt: hoursAgo(3),
    source: 'PUBLIC',
    createdAt: hoursAgo(16),
    updatedAt: hoursAgo(3),
  },
  {
    donationId: 'DON-2008',
    donorName: 'Kabir Malhotra',
    phone: '+91 98180 55175',
    address: 'A-77, Sector 50, Noida 201301',
    area: 'Noida',
    ...coords('Noida', 0.001, 0.002),
    itemType: 'JACKET',
    quantity: 7,
    condition: 'GOOD',
    note: 'Seven winter jackets from a family clean-out. Sizes S to XL.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Winter jackets', subtitle: '7 jackets · Noida', index: 2 }),
    status: 'COLLECTED',
    collectedBy: 'U-VOL-1',
    collectedByName: 'Aditya Rao',
    collectedAt: hoursAgo(6),
    source: 'PUBLIC',
    createdAt: hoursAgo(22),
    updatedAt: hoursAgo(6),
  },
  {
    donationId: 'DON-2009',
    donorName: 'Farah Khan',
    email: 'farah.khan@example.org',
    address: '12, Hazratganj Main Road, Lucknow 226001',
    area: 'Lucknow',
    ...coords('Lucknow', 0.002, 0.001),
    itemType: 'BLANKET',
    quantity: 9,
    condition: 'NEW',
    note: 'Nine microfibre blankets, still bagged. Can drop off Saturday morning.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Microfibre blankets', subtitle: '9 blankets · Lucknow', index: 3 }),
    status: 'PENDING',
    source: 'PUBLIC',
    createdAt: hoursAgo(14),
    updatedAt: hoursAgo(14),
  },
  {
    donationId: 'DON-2010',
    donorName: 'Rohan Das',
    email: 'rohan.das@example.org',
    address: 'GS Road, Christian Basti, Guwahati 781005',
    area: 'Guwahati',
    ...coords('Guwahati', -0.002, 0.002),
    itemType: 'BLANKET',
    quantity: 3,
    condition: 'FAIR',
    note: 'Three wool camp blankets. A little worn but freshly cleaned.',
    pointId: 'P-B',
    pointName: 'Sector 18 Community Hall',
    photo: donationPhoto({ title: 'Wool camp blankets', subtitle: '3 blankets · Guwahati', index: 4 }),
    status: 'PENDING',
    source: 'PUBLIC',
    createdAt: hoursAgo(18),
    updatedAt: hoursAgo(18),
  },
];

async function seed({ quiet = false } = {}) {
  await createTables({ quiet: true });

  const seedPassword = process.env.SEED_PASSWORD || 'BlanketRun@2026';
  if (process.env.NODE_ENV === 'production' && !process.env.SEED_PASSWORD) {
    throw new Error('Set SEED_PASSWORD when seeding a production environment.');
  }
  if (seedPassword.length < 8) throw new Error('SEED_PASSWORD must be at least 8 characters.');

  const seededUsers = users.map((user) => ({
    ...user,
    email: user.email.toLowerCase(),
    passwordHash: hashPassword(seedPassword),
    createdAt: user.createdAt || NOW,
  }));

  for (const item of collectionPoints) await putItem('CollectionPoints', item);
  for (const item of shelters) await putItem('Shelters', item);
  for (const item of seededUsers) await putItem('Users', item);
  for (const item of inventory) await putItem('Inventory', item);
  for (const item of requests) await putItem('Requests', item);
  for (const item of donations) await putItem('Donations', item);

  if (!quiet) {
    console.log('');
    console.log('  Seeded Blanket Run sample data');
    console.log('  ------------------------------');
    console.log(`  Collection points: ${collectionPoints.map((p) => p.pointId).join(', ')}`);
    console.log(`  Shelters:          ${shelters.map((s) => s.shelterId).join(', ')}`);
    console.log(`  Bundles:           ${inventory.map((b) => `${b.bundleId} (${b.quantity} ${b.itemType.toLowerCase()})`).join(', ')}`);
    console.log(`  Requests:          ${requests.map((r) => `${r.requestId} (${r.requestedQuantity} ${r.itemType.toLowerCase()})`).join(', ')}`);
    const pending = donations.filter((donation) => donation.status === 'PENDING').length;
    const units = donations.reduce((total, donation) => total + donation.quantity, 0);
    console.log(`  Donations:         ${donations.length} public offers, ${units} items (${pending} waiting for pickup)`);
    console.log('');
    console.log('  Sample accounts (email / password):');
    for (const user of seededUsers) {
      console.log(`    ${user.role.padEnd(20)} ${user.email.padEnd(32)} ${user.fullName}`);
    }
    console.log(`  Password: ${process.env.SEED_PASSWORD ? '(from SEED_PASSWORD)' : seedPassword}`);
    console.log('');
    console.log('  Seed data is for local development and evaluation only.');
    console.log('');
  }

  return { collectionPoints, shelters, users: seededUsers, inventory, requests, donations };
}

if (require.main === module) {
  seed().catch((error) => {
    console.error('[seed]', error.message);
    process.exit(1);
  });
}

module.exports = { seed, users, inventory, requests, donations, collectionPoints, shelters };
