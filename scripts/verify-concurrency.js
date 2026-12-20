'use strict';

/**
 * Atomic reservation check, runnable from the terminal.
 *
 * Uses its own table prefix so it never touches application data, fires two
 * claims at the same moment, and prints the outcome.
 *
 *   npm run verify:concurrency
 */

process.env.TABLE_PREFIX = process.env.RACE_TABLE_PREFIX || 'BlanketRunRaceCheck';

const { ensureRunning } = require('./dynamodb-local');
const { createTables, deleteTables } = require('./create-tables');
const { putItem, getItem } = require('../src/db');
const { emptyStock } = require('../src/services/inventory');
const { createClaim } = require('../src/services/claims');
const { ROLES } = require('../src/constants');

const BUNDLE_ID = 'BND-RACE-10';
const QUANTITY = 10;

const volunteerA = { userId: 'U-RACE-A', fullName: 'Volunteer A', role: ROLES.VOLUNTEER };
const volunteerB = { userId: 'U-RACE-B', fullName: 'Volunteer B', role: ROLES.VOLUNTEER };

function line() {
  console.log('-'.repeat(64));
}

async function attempt(label, volunteer, quantity, key) {
  try {
    const result = await createClaim(volunteer, {
      body: { bundleId: BUNDLE_ID, quantity },
      idempotencyKey: key,
    });
    console.log(`  ${label.padEnd(12)} 201 CLAIMED          claim=${result.claim.claimId} qty=${quantity}`);
    return { ok: true, ...result };
  } catch (error) {
    const details = error.details || {};
    console.log(
      `  ${label.padEnd(12)} ${error.statusCode || 500} ${error.code || 'ERROR'}  ` +
        `${error.message}${details.availableQuantity !== undefined ? ` (available=${details.availableQuantity})` : ''}`,
    );
    return { ok: false, error };
  }
}

async function main() {
  console.log('');
  console.log('Blanket Run - atomic reservation check');
  line();
  console.log('  Starting DynamoDB Local and creating an isolated table set...');
  await ensureRunning();
  await createTables({ quiet: true });

  await putItem('Inventory', {
    bundleId: BUNDLE_ID,
    pointId: 'P-RACE',
    pointName: 'Race Test Point',
    itemType: 'BLANKET',
    label: 'Atomicity test bundle',
    condition: 'NEW',
    ...emptyStock(QUANTITY),
    status: 'ACTIVE',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  console.log('');
  console.log(`  Bundle ${BUNDLE_ID}: ${QUANTITY} blankets available`);
  console.log('  Claims in flight: 6 units (A) and 5 units (B), fired simultaneously');
  line();

  const [a, b] = await Promise.all([
    attempt('Volunteer A', volunteerA, 6, `race-a-${Date.now()}`),
    attempt('Volunteer B', volunteerB, 5, `race-b-${Date.now()}`),
  ]);

  const state = await getItem('Inventory', { bundleId: BUNDLE_ID });
  const total =
    state.availableQuantity +
    state.reservedQuantity +
    state.pickedUpQuantity +
    state.deliveredQuantity +
    state.damagedQuantity;

  line();
  console.log(`  available=${state.availableQuantity}  reserved=${state.reservedQuantity}  ` +
    `pickedUp=${state.pickedUpQuantity}  delivered=${state.deliveredQuantity}  ` +
    `damaged=${state.damagedQuantity}  total=${total}`);
  console.log(`  reserved === winner quantity: ${state.reservedQuantity === (a.ok ? 6 : 5)}`);
  console.log(`  total === ${QUANTITY}: ${total === QUANTITY}`);
  line();

  const exactlyOne = a.ok !== b.ok;
  const invariantHolds = total === QUANTITY && state.availableQuantity + state.reservedQuantity === QUANTITY;
  if (exactlyOne && invariantHolds) {
    console.log('  PASS - exactly one claim succeeded and no stock was double-claimed.');
  } else {
    console.log('  FAIL - the reservation invariant was violated.');
    process.exitCode = 1;
  }

  await deleteTables({ quiet: true });
  console.log('  Cleaned up the isolated check tables.');
  console.log('');
}

main().catch(async (error) => {
  console.error('[verify:concurrency]', error);
  process.exitCode = 1;
  try {
    await deleteTables({ quiet: true });
  } catch {
    // Best-effort cleanup.
  }
});
