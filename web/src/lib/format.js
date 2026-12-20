export const ITEM_LABELS = {
  BLANKET: 'Blanket',
  JACKET: 'Jacket',
  SLEEPING_BAG: 'Sleeping bag',
  GLOVES: 'Gloves',
  HAT: 'Hat',
  SOCKS: 'Socks',
  OTHER: 'Other',
};

export const ROLE_PATHS = {
  ADMIN: '/admin',
  COLLECTION_MANAGER: '/collection',
  SHELTER_MANAGER: '/shelter',
  VOLUNTEER: '/volunteer',
};

export const ROLE_LABELS = {
  ADMIN: 'Admin',
  COLLECTION_MANAGER: 'Collection manager',
  SHELTER_MANAGER: 'Shelter manager',
  VOLUNTEER: 'Volunteer',
};

export const ACTION_LABELS = {
  CLAIM_CREATED: 'Claim created',
  CLAIM_CANCELLED: 'Claim cancelled',
  CLAIM_EXPIRED: 'Claim expired',
  CLAIM_PICKED_UP: 'Pickup confirmed',
  CLAIM_RECEIVED: 'Delivery received',
  CLAIM_CANCELLED_BY_REVISION: 'Claim released by revision',
  DELIVERY_STARTED: 'Delivery started',
  DELIVERY_COMPLETED: 'Delivery completed',
  DELIVERY_RECEIPT_CONFIRMED: 'Receipt confirmed',
  DELIVERY_NEEDS_REVIEW: 'Delivery flagged for review',
  DELIVERY_REVISION_APPROVED: 'Revision approved',
  REQUEST_CREATED: 'Request created',
  REQUEST_UPDATED: 'Request updated',
  REQUEST_FULFILLMENT_UPDATED: 'Request fulfilment updated',
  INVENTORY_CREATED: 'Inventory added',
  INVENTORY_UPDATED: 'Inventory updated',
  REVISION_STOCK_SHORTFALL: 'Revision stock shortfall',
  DONATION_OFFERED: 'Public donation offered',
  DONATION_COLLECTED: 'Donation collected',
  DONATION_RECEIVED: 'Donation received at point',
  USER_CREATED: 'Volunteer account created',
  USER_STATUS_CHANGED: 'Volunteer access updated',
};

export function itemLabel(type) {
  return ITEM_LABELS[type] || type || 'Item';
}

const ITEM_PLURALS = {
  BLANKET: 'Blankets',
  JACKET: 'Jackets',
  SLEEPING_BAG: 'Sleeping bags',
  GLOVES: 'Gloves',
  HAT: 'Hats',
  SOCKS: 'Socks',
  OTHER: 'Items',
};

/** "1 Blanket", "6 Blankets", "3 Items" — used anywhere a count is shown. */
export function quantityLabel(quantity, type) {
  const count = Number(quantity) || 0;
  const label = count === 1 ? itemLabel(type) : ITEM_PLURALS[type] || `${itemLabel(type)}s`;
  return `${count} ${label}`;
}

export function actionLabel(action) {
  return ACTION_LABELS[action] || String(action || '').replaceAll('_', ' ').toLowerCase();
}

export function roleLabel(role) {
  return ROLE_LABELS[role] || role;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

export function timeUntil(iso) {
  if (!iso) return '';
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return 'expired';
  const minutes = Math.round(diff / 60000);
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} h`;
}

export function percent(value, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(100, Math.round((value / total) * 100)));
}

export function shortId(id) {
  if (!id) return '—';
  return id.length > 18 ? `${id.slice(0, 10)}…${id.slice(-6)}` : id;
}
