'use strict';

/**
 * Admin aggregate view. Operational tables are scanned; large deployments
 * would maintain counters or use a read model.
 */

const { scanAll } = require('../db');
const { requireRole } = require('../http');
const { ROLES } = require('../constants');
const { byNewest } = require('../audit');

function sum(items, field) {
  return items.reduce((total, item) => total + Number(item[field] || 0), 0);
}

async function getAdminDashboard(user) {
  requireRole(user, [ROLES.ADMIN]);

  const [inventory, requests, deliveries, logs] = await Promise.all([
    scanAll('Inventory'),
    scanAll('Requests'),
    scanAll('Deliveries'),
    scanAll('AuditLogs'),
  ]);

  const activeInventory = inventory.filter((b) => b.status !== 'RETIRED');
  const totalUnits = sum(activeInventory, 'quantity');
  const availableUnits = sum(activeInventory, 'availableQuantity');
  const reservedUnits = sum(activeInventory, 'reservedQuantity');
  const pickedUpUnits = sum(activeInventory, 'pickedUpQuantity');
  const deliveredUnits = sum(activeInventory, 'deliveredQuantity');
  const damagedUnits = sum(activeInventory, 'damagedQuantity');

  const pendingRequests = requests.filter(
    (r) => Number(r.fulfilledQuantity || 0) < Number(r.requestedQuantity || 0),
  );
  const activeStatuses = ['ACTIVE', 'IN_TRANSIT', 'AWAITING_RECEIPT'];
  const activeDeliveries = deliveries.filter((d) => activeStatuses.includes(d.status));
  const needsReview = deliveries.filter((d) => d.status === 'NEEDS_REVIEW');
  const completedDeliveries = deliveries.filter((d) => d.status === 'COMPLETED');
  const inMotionUnits = deliveredUnits + pickedUpUnits + reservedUnits;
  const completionRate = inMotionUnits === 0
    ? 0
    : Math.round((deliveredUnits / inMotionUnits) * 1000) / 10;

  return {
    totals: {
      bundles: activeInventory.length,
      totalUnits,
      availableUnits,
      reservedUnits,
      pickedUpUnits,
      deliveredUnits,
      damagedUnits,
    },
    pendingRequestCount: pendingRequests.length,
    pendingRequests: pendingRequests.slice(0, 10),
    activeDeliveryCount: activeDeliveries.length,
    needsReviewCount: needsReview.length,
    needsReviewDeliveries: needsReview.sort(byNewest).slice(0, 10),
    completedDeliveryCount: completedDeliveries.length,
    completionRate,
    inventoryByPoint: Object.values(
      activeInventory.reduce((acc, bundle) => {
        const key = bundle.pointId;
        acc[key] = acc[key] || {
          pointId: bundle.pointId,
          pointName: bundle.pointName || bundle.pointId,
          total: 0,
          available: 0,
          reserved: 0,
          pickedUp: 0,
          delivered: 0,
        };
        acc[key].total += Number(bundle.quantity || 0);
        acc[key].available += Number(bundle.availableQuantity || 0);
        acc[key].reserved += Number(bundle.reservedQuantity || 0);
        acc[key].pickedUp += Number(bundle.pickedUpQuantity || 0);
        acc[key].delivered += Number(bundle.deliveredQuantity || 0);
        return acc;
      }, {}),
    ),
    recentActivity: logs.sort(byNewest).slice(0, 10),
  };
}

module.exports = { getAdminDashboard };
