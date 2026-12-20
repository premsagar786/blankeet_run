'use strict';

const { handle, json, getBody, getPathParams } = require('../http');
const { authenticate } = require('../auth');
const inventory = require('../services/inventory');

const list = handle(async (event) => {
  const user = authenticate(event);
  return json(200, { items: await inventory.listInventory(user) });
});

const create = handle(async (event) => {
  const user = authenticate(event);
  const bundle = await inventory.createInventory(user, getBody(event));
  return json(201, { bundle });
});

const update = handle(async (event) => {
  const user = authenticate(event);
  const { bundleId } = getPathParams(event);
  const bundle = await inventory.updateInventory(user, bundleId, getBody(event));
  return json(200, { bundle });
});

module.exports = { list, create, update };
