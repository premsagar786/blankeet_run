'use strict';

/**
 * Clear every Blanket Run table, recreate the schema, and reseed sample data.
 */

const { createTables } = require('./create-tables');
const { seed } = require('./seed');

async function reset() {
  console.log('[reset] Rebuilding tables and sample data...');
  await createTables({ reset: true, quiet: true });
  await seed();
  console.log('[reset] Done. Tables are back to a clean, seeded state.');
}

if (require.main === module) {
  reset().catch((error) => {
    console.error('[reset]', error.message);
    process.exit(1);
  });
}

module.exports = { reset };
