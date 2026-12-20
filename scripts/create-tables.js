'use strict';

/**
 * Create the DynamoDB tables used by the app.
 *
 * Run against DynamoDB Local by default:
 *   npm run db:create
 *   npm run reset          # deletes and recreates, then seeds
 */

const {
  CreateTableCommand,
  DeleteTableCommand,
  ListTablesCommand,
  waitUntilTableExists,
  waitUntilTableNotExists,
} = require('@aws-sdk/client-dynamodb');

const { client } = require('../src/db');
const config = require('../src/config');

const TABLE_DEFINITIONS = [
  { name: 'Users', key: 'userId', gsis: [{ name: 'email-index', hash: 'email' }] },
  { name: 'CollectionPoints', key: 'pointId' },
  { name: 'Shelters', key: 'shelterId' },
  {
    name: 'Inventory',
    key: 'bundleId',
    gsis: [{ name: 'pointId-index', hash: 'pointId' }],
  },
  {
    name: 'Requests',
    key: 'requestId',
    gsis: [{ name: 'shelterId-index', hash: 'shelterId' }],
  },
  {
    name: 'Claims',
    key: 'claimId',
    gsis: [
      { name: 'volunteerId-index', hash: 'volunteerId' },
      { name: 'shelterId-index', hash: 'shelterId' },
      { name: 'pointId-index', hash: 'pointId' },
      { name: 'requestId-index', hash: 'requestId' },
      { name: 'status-expiresAt-index', hash: 'status', range: 'expiresAt' },
      { name: 'idempotencyKey-index', hash: 'idempotencyKey' },
    ],
  },
  {
    name: 'Deliveries',
    key: 'deliveryId',
    gsis: [
      { name: 'volunteerId-index', hash: 'volunteerId' },
      { name: 'shelterId-index', hash: 'shelterId' },
      { name: 'pointId-index', hash: 'pointId' },
      { name: 'requestId-index', hash: 'requestId' },
    ],
  },
  {
    name: 'Donations',
    key: 'donationId',
    gsis: [
      { name: 'status-createdAt-index', hash: 'status', range: 'createdAt' },
      { name: 'pointId-index', hash: 'pointId' },
    ],
  },
  {
    name: 'AuditLogs',
    key: 'logId',
    gsis: [{ name: 'entityId-index', hash: 'entityId', range: 'timestamp' }],
  },
];

function physicalName(name) {
  return `${config.tablePrefix}-${name}`;
}

function attributeDefinitions(def) {
  const attrs = new Map([[def.key, 'S']]);
  for (const gsi of def.gsis || []) {
    attrs.set(gsi.hash, 'S');
    if (gsi.range) attrs.set(gsi.range, 'S');
  }
  return [...attrs].map(([AttributeName, AttributeType]) => ({ AttributeName, AttributeType }));
}

function tableParams(def) {
  const params = {
    TableName: physicalName(def.name),
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: attributeDefinitions(def),
    KeySchema: [{ AttributeName: def.key, KeyType: 'HASH' }],
  };
  if (def.gsis?.length) {
    params.GlobalSecondaryIndexes = def.gsis.map((gsi) => ({
      IndexName: gsi.name,
      KeySchema: [
        { AttributeName: gsi.hash, KeyType: 'HASH' },
        ...(gsi.range ? [{ AttributeName: gsi.range, KeyType: 'RANGE' }] : []),
      ],
      Projection: { ProjectionType: 'ALL' },
    }));
  }
  return params;
}

async function listExisting() {
  const result = await client.send(new ListTablesCommand({}));
  return new Set(
    (result.TableNames || []).filter((name) => name.startsWith(`${config.tablePrefix}-`)),
  );
}

async function deleteTables({ quiet = false } = {}) {
  const existing = await listExisting();
  for (const name of existing) {
    if (!quiet) console.log(`[db] Deleting ${name}...`);
    await client.send(new DeleteTableCommand({ TableName: name }));
    await waitUntilTableNotExists({ client, maxWaitTime: 60 }, { TableName: name });
  }
}

async function createTables({ reset = false, quiet = false } = {}) {
  if (reset) await deleteTables({ quiet });

  const existing = await listExisting();
  for (const def of TABLE_DEFINITIONS) {
    const name = physicalName(def.name);
    if (existing.has(name)) {
      if (!quiet) console.log(`[db] ${name} exists.`);
      continue;
    }
    if (!quiet) console.log(`[db] Creating ${name}...`);
    await client.send(new CreateTableCommand(tableParams(def)));
    await waitUntilTableExists({ client, maxWaitTime: 60 }, { TableName: name });
  }
  if (!quiet) console.log(`[db] Tables ready (${config.tablePrefix}-*).`);
}

if (require.main === module) {
  createTables({ reset: process.argv.includes('--reset') }).catch((error) => {
    console.error('[db]', error.message);
    process.exit(1);
  });
}

module.exports = {
  TABLE_DEFINITIONS,
  physicalName,
  createTables,
  deleteTables,
};
