'use strict';

const { handle, json, getBody, getPathParams, getQuery } = require('../http');
const { authenticate } = require('../auth');
const users = require('../services/users');

const list = handle(async (event) => {
  const admin = authenticate(event);
  const { role } = getQuery(event);
  return json(200, { items: await users.listUsers(admin, { role }) });
});

const create = handle(async (event) => {
  const admin = authenticate(event);
  const user = await users.createVolunteer(admin, getBody(event));
  return json(201, { user });
});

const update = handle(async (event) => {
  const admin = authenticate(event);
  const { userId } = getPathParams(event);
  const user = await users.setUserStatus(admin, userId, getBody(event));
  return json(200, { user });
});

module.exports = { list, create, update };
