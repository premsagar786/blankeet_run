'use strict';

/**
 * DynamoDB access layer.
 *
 * All tables use a single string partition key. Access patterns that need
 * filtering use GSIs (created by scripts/create-tables.js and template.yaml).
 */

const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, UpdateCommand, QueryCommand, ScanCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');

const config = require('./config');

const TABLE_PREFIX = config.tablePrefix;

const tables = {
  Users: `${TABLE_PREFIX}-Users`,
  CollectionPoints: `${TABLE_PREFIX}-CollectionPoints`,
  Shelters: `${TABLE_PREFIX}-Shelters`,
  Inventory: `${TABLE_PREFIX}-Inventory`,
  Requests: `${TABLE_PREFIX}-Requests`,
  Claims: `${TABLE_PREFIX}-Claims`,
  Deliveries: `${TABLE_PREFIX}-Deliveries`,
  Donations: `${TABLE_PREFIX}-Donations`,
  AuditLogs: `${TABLE_PREFIX}-AuditLogs`,
};

const client = new DynamoDBClient({
  region: config.region,
  endpoint: config.endpoint,
  // DynamoDB Local ignores credentials but the SDK still wants some.
  credentials: config.endpoint
    ? { accessKeyId: 'local', secretAccessKey: 'local' }
    : undefined,
});

const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

async function getItem(table, key) {
  const result = await docClient.send(
    new GetCommand({ TableName: tables[table], Key: key }),
  );
  return result.Item || null;
}

async function putItem(table, item) {
  await docClient.send(new PutCommand({ TableName: tables[table], Item: item }));
  return item;
}

async function deleteItem(table, key) {
  await docClient.send(new DeleteCommand({ TableName: tables[table], Key: key }));
}

/** Query every page of a partition. Use sparingly; suitable for bounded access patterns. */
async function queryAll(table, params) {
  const items = [];
  let lastKey;
  do {
    const result = await docClient.send(
      new QueryCommand({
        TableName: tables[table],
        ...params,
        ExclusiveStartKey: lastKey,
      }),
    );
    items.push(...(result.Items || []));
    lastKey = result.LastEvaluatedKey;
  } while (lastKey);
  return items;
}

/** Scan every page. Intended for small operational tables; revisit before large-scale growth. */
async function scanAll(table, params = {}) {
  const items = [];
  let lastKey;
  do {
    const result = await docClient.send(
      new ScanCommand({
        TableName: tables[table],
        ...params,
        ExclusiveStartKey: lastKey,
      }),
    );
    items.push(...(result.Items || []));
    lastKey = result.LastEvaluatedKey;
  } while (lastKey);
  return items;
}

async function updateItem(table, key, params) {
  const result = await docClient.send(
    new UpdateCommand({
      TableName: tables[table],
      Key: key,
      ReturnValues: 'ALL_NEW',
      ...params,
    }),
  );
  return result.Attributes;
}

/** Run an all-or-nothing TransactWriteItems. */
async function transactWrite(items) {
  await docClient.send(new TransactWriteCommand({ TransactItems: items }));
}

module.exports = {
  client,
  docClient,
  tables,
  tableName: (name) => tables[name],
  getItem,
  putItem,
  deleteItem,
  queryAll,
  scanAll,
  updateItem,
  transactWrite,
};
