'use strict';

const { handle, json } = require('../http');
const config = require('../config');

const health = handle(async () =>
  json(200, {
    ok: true,
    service: 'blanket-run-api',
    authMode: 'password',
    tablePrefix: config.tablePrefix,
    time: new Date().toISOString(),
  }),
);

module.exports = { health };
