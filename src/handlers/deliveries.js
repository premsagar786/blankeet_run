'use strict';

const { handle, json, getPathParams } = require('../http');
const { authenticate } = require('../auth');
const deliveries = require('../services/deliveries');

const list = handle(async (event) => {
  const user = authenticate(event);
  return json(200, { items: await deliveries.listDeliveries(user) });
});

const start = handle(async (event) => {
  const user = authenticate(event);
  const { deliveryId } = getPathParams(event);
  return json(200, await deliveries.startDelivery(user, deliveryId));
});

const complete = handle(async (event) => {
  const user = authenticate(event);
  const { deliveryId } = getPathParams(event);
  return json(200, await deliveries.completeDelivery(user, deliveryId));
});

const confirmReceipt = handle(async (event) => {
  const user = authenticate(event);
  const { deliveryId } = getPathParams(event);
  return json(200, await deliveries.confirmReceipt(user, deliveryId));
});

const approveRevision = handle(async (event) => {
  const user = authenticate(event);
  const { deliveryId } = getPathParams(event);
  return json(200, await deliveries.approveRevision(user, deliveryId));
});

module.exports = { list, start, complete, confirmReceipt, approveRevision };
