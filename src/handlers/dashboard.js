'use strict';

const { handle, json, getQuery } = require('../http');
const { authenticate } = require('../auth');
const dashboard = require('../services/dashboard');
const audit = require('../services/audit');

const admin = handle(async (event) => {
  const user = authenticate(event);
  return json(200, await dashboard.getAdminDashboard(user));
});

const auditLog = handle(async (event) => {
  const user = authenticate(event);
  const query = getQuery(event);
  const items = await audit.listAudit(user, {
    entityId: query.entityId,
    limit: query.limit,
  });
  return json(200, { items });
});

module.exports = { admin, auditLog };
