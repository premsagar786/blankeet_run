'use strict';

/**
 * Local development server.
 *
 * AWS Lambda handlers are plain functions that take an API Gateway-style event.
 * This Express wrapper adapts HTTP requests to that shape so the exact same
 * handler code runs locally and in the cloud.
 */

const express = require('express');
const cors = require('cors');

const config = require('./config');
const authHandlers = require('./handlers/auth');
const inventoryHandlers = require('./handlers/inventory');
const requestHandlers = require('./handlers/requests');
const claimHandlers = require('./handlers/claims');
const deliveryHandlers = require('./handlers/deliveries');
const donationHandlers = require('./handlers/donations');
const dashboardHandlers = require('./handlers/dashboard');
const healthHandlers = require('./handlers/health');
const userHandlers = require('./handlers/users');

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '1mb' }));

function toEvent(req) {
  const hasBody = req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0;
  return {
    headers: req.headers,
    pathParameters: req.params,
    queryStringParameters: req.query,
    body: hasBody ? JSON.stringify(req.body) : '',
    isBase64Encoded: false,
    requestContext: { http: { method: req.method } },
  };
}

function mount(method, path, handler) {
  app[method](path, async (req, res) => {
    try {
      const result = await handler(toEvent(req));
      res.status(result.statusCode);
      for (const [key, value] of Object.entries(result.headers || {})) {
        res.setHeader(key, value);
      }
      res.send(result.body);
      console.log(`${req.method} ${req.originalUrl} -> ${result.statusCode}`);
    } catch (error) {
      console.error('[local]', error);
      res.status(500).json({ error: { code: 'LOCAL_ADAPTER_ERROR', message: error.message } });
    }
  });
}

// Auth
mount('post', '/auth/login', authHandlers.login);
mount('get', '/me', authHandlers.me);

// Volunteer onboarding (admin only)
mount('get', '/users', userHandlers.list);
mount('post', '/users', userHandlers.create);
mount('patch', '/users/:userId', userHandlers.update);

// Inventory
mount('get', '/inventory', inventoryHandlers.list);
mount('post', '/inventory', inventoryHandlers.create);
mount('patch', '/inventory/:bundleId', inventoryHandlers.update);

// Shelter requests
mount('get', '/requests', requestHandlers.list);
mount('post', '/requests', requestHandlers.create);
mount('patch', '/requests/:requestId', requestHandlers.update);

// Claims
mount('get', '/claims', claimHandlers.list);
mount('post', '/claims', claimHandlers.create);
mount('post', '/claims/:claimId/cancel', claimHandlers.cancel);
mount('post', '/claims/:claimId/pickup', claimHandlers.pickup);

// Deliveries
mount('get', '/deliveries', deliveryHandlers.list);
mount('post', '/deliveries/:deliveryId/start', deliveryHandlers.start);
mount('post', '/deliveries/:deliveryId/complete', deliveryHandlers.complete);
mount('post', '/deliveries/:deliveryId/confirm-receipt', deliveryHandlers.confirmReceipt);
mount('post', '/deliveries/:deliveryId/approve-revision', deliveryHandlers.approveRevision);

// Public donations
mount('post', '/public/donations', donationHandlers.createPublic);
mount('get', '/public/donations/summary', donationHandlers.publicSummary);

// Donation offers (authenticated detail, pickup, drop-off)
mount('get', '/donations', donationHandlers.list);
mount('post', '/donations/:donationId/collect', donationHandlers.collect);
mount('post', '/donations/:donationId/receive', donationHandlers.receive);

// Ops
mount('get', '/dashboard/admin', dashboardHandlers.admin);
mount('get', '/dashboard/donations', donationHandlers.overview);
mount('get', '/audit', dashboardHandlers.auditLog);
mount('get', '/health', healthHandlers.health);

app.post('/admin/expire-claims', async (req, res) => {
  const result = await claimHandlers.expire(toEvent(req));
  res.status(result.statusCode).send(result.body);
});

app.get('/', (req, res) => {
  res.json({
    service: 'Blanket Run API',
    tagline: 'Every Blanket Finds a Home.',
    docs: 'See README.md for endpoints and the local walkthrough.',
  });
});

// Make body-parser failures readable JSON.
app.use((error, req, res, next) => {
  if (error) {
    console.error('[local] request error:', error.message);
    return res.status(400).json({ error: { code: 'INVALID_REQUEST', message: 'Malformed JSON body.' } });
  }
  return next();
});

if (require.main === module) {
  app.listen(config.port, () => {
    console.log('');
    console.log(`  Blanket Run API  ->  http://localhost:${config.port}`);
    console.log('  Auth             ->  email + password');
    console.log(`  DynamoDB         ->  ${config.endpoint || 'AWS'}`);
    console.log(`  Table prefix     ->  ${config.tablePrefix}`);
    console.log('');
  });
}

module.exports = app;
