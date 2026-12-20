'use strict';

const { handle, json, getBody } = require('../http');
const { authenticate } = require('../auth');
const users = require('../services/users');

const login = handle(async (event) => {
  const body = getBody(event);
  const result = await users.login(body);
  return json(200, result);
});

const me = handle(async (event) => {
  const authUser = authenticate(event);
  return json(200, await users.me(authUser));
});

module.exports = { login, me };
