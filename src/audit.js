'use strict';

/**
 * Audit log helpers.
 *
 * Audit entries are built as Put objects so they can be added to the same
 * DynamoDB transaction as the state change they describe. When a transaction
 * commits, the change and its audit entry commit together.
 */

const crypto = require('crypto');

const { tables } = require('./db');

function nowIso() {
  return new Date().toISOString();
}

function buildEntry({
  entityType,
  entityId,
  action,
  performedBy,
  oldValue = null,
  newValue = null,
  timestamp,
}) {
  const at = timestamp || nowIso();
  return {
    // Timestamp prefix keeps recent entries roughly ordered when scanning.
    logId: `${at}#${crypto.randomUUID()}`,
    entityType,
    entityId,
    action,
    performedBy,
    oldValue,
    newValue,
    timestamp: at,
  };
}

/** Build the TransactWriteItems Put for an audit entry. */
function auditPut(entry) {
  return {
    Put: {
      TableName: tables.AuditLogs,
      Item: buildEntry(entry),
    },
  };
}

/** Sort newest first; used by the admin feed. */
function byNewest(a, b) {
  return String(b.timestamp).localeCompare(String(a.timestamp));
}

module.exports = { buildEntry, auditPut, nowIso, byNewest };
