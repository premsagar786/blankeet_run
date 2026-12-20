'use strict';

/**
 * Single Lambda entry point used by template.yaml.
 *
 * API Gateway sends every route to this router, which dispatches to the same
 * handler functions the local Express server uses. Keeping one cold-start
 * surface is simpler to deploy and keeps local and cloud behaviour identical.
 */

const auth = require('./auth');
const inventory = require('./inventory');
const requests = require('./requests');
const claims = require('./claims');
const deliveries = require('./deliveries');
const donations = require('./donations');
const dashboard = require('./dashboard');
const health = require('./health');
const accounts = require('./users');

/** Compile "/claims/{claimId}/cancel" into a regex with named parameters. */
function compile(path) {
  const names = [];
  const pattern = path
    .split('/')
    .map((segment) => {
      if (segment.startsWith('{') && segment.endsWith('}')) {
        const name = segment.slice(1, -1);
        names.push(name);
        return `(?<${name}>[^/]+)`;
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${pattern}/?$`), names };
}

const ROUTES = [
  ['POST', '/auth/login', auth.login],
  ['GET', '/me', auth.me],

  ['GET', '/users', accounts.list],
  ['POST', '/users', accounts.create],
  ['PATCH', '/users/{userId}', accounts.update],

  ['GET', '/inventory', inventory.list],
  ['POST', '/inventory', inventory.create],
  ['PATCH', '/inventory/{bundleId}', inventory.update],

  ['GET', '/requests', requests.list],
  ['POST', '/requests', requests.create],
  ['PATCH', '/requests/{requestId}', requests.update],

  ['GET', '/claims', claims.list],
  ['POST', '/claims', claims.create],
  ['POST', '/claims/{claimId}/cancel', claims.cancel],
  ['POST', '/claims/{claimId}/pickup', claims.pickup],

  ['GET', '/deliveries', deliveries.list],
  ['POST', '/deliveries/{deliveryId}/start', deliveries.start],
  ['POST', '/deliveries/{deliveryId}/complete', deliveries.complete],
  ['POST', '/deliveries/{deliveryId}/confirm-receipt', deliveries.confirmReceipt],
  ['POST', '/deliveries/{deliveryId}/approve-revision', deliveries.approveRevision],

  ['POST', '/public/donations', donations.createPublic],
  ['GET', '/public/donations/summary', donations.publicSummary],
  ['GET', '/donations', donations.list],
  ['POST', '/donations/{donationId}/collect', donations.collect],
  ['POST', '/donations/{donationId}/receive', donations.receive],

  ['GET', '/dashboard/admin', dashboard.admin],
  ['GET', '/dashboard/donations', donations.overview],
  ['GET', '/audit', dashboard.auditLog],

  ['GET', '/health', health.health],
].map(([method, path, handler]) => ({ method, path, handler, ...compile(path) }));

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

const CORS_HEADERS = {
  'access-control-allow-origin': ALLOWED_ORIGIN,
  'access-control-allow-headers': 'authorization,content-type,idempotency-key',
  'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
};

async function route(event) {
  const method = String(event.requestContext?.http?.method || event.httpMethod || 'GET').toUpperCase();
  const path = event.path || event.rawPath || '/';

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  for (const candidate of ROUTES) {
    if (candidate.method !== method) continue;
    const match = candidate.regex.exec(path);
    if (!match) continue;
    const pathParameters = { ...(event.pathParameters || {}) };
    for (const name of candidate.names) pathParameters[name] = decodeURIComponent(match.groups[name]);
    const response = await candidate.handler({ ...event, pathParameters });
    return { ...response, headers: { ...CORS_HEADERS, ...(response.headers || {}) } };
  }

  return {
    statusCode: 404,
    headers: CORS_HEADERS,
    body: JSON.stringify({
      error: { code: 'NOT_FOUND', message: `No route for ${method} ${path}.` },
    }),
  };
}

exports.handler = route;
