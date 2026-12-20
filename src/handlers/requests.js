'use strict';

const { handle, json, getBody, getPathParams } = require('../http');
const { authenticate } = require('../auth');
const requests = require('../services/requests');

const list = handle(async (event) => {
  const user = authenticate(event);
  return json(200, { items: await requests.listRequests(user) });
});

const create = handle(async (event) => {
  const user = authenticate(event);
  const request = await requests.createRequest(user, getBody(event));
  return json(201, { request });
});

const update = handle(async (event) => {
  const user = authenticate(event);
  const { requestId } = getPathParams(event);
  const result = await requests.updateRequest(user, requestId, getBody(event));
  return json(200, result);
});

module.exports = { list, create, update };
