'use strict';

/**
 * Audit log search. Admins can inspect any entity; entityId is the usual
 * handle from a claim, request, delivery, or bundle detail screen.
 */

const { queryAll, scanAll } = require('../db');
const { requireRole } = require('../http');
const { ROLES } = require('../constants');
const { byNewest } = require('../audit');

async function listAudit(user, { entityId, limit = 100 } = {}) {
  requireRole(user, [ROLES.ADMIN]);

  let items;
  if (entityId) {
    items = await queryAll('AuditLogs', {
      IndexName: 'entityId-index',
      KeyConditionExpression: 'entityId = :entityId',
      ExpressionAttributeValues: { ':entityId': String(entityId) },
    });
  } else {
    items = await scanAll('AuditLogs');
  }

  const max = Math.min(Number(limit) || 100, 500);
  return items.sort(byNewest).slice(0, max);
}

module.exports = { listAudit };
