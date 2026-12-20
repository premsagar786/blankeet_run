'use strict';

const { handle, json, getBody, getPathParams } = require('../http');
const { authenticate } = require('../auth');
const donations = require('../services/donations');

const createPublic = handle(async (event) =>
  json(201, await donations.createPublicDonation(getBody(event))),
);

const publicSummary = handle(async () => json(200, await donations.publicSummary()));

const list = handle(async (event) => {
  const user = authenticate(event);
  return json(200, { items: await donations.listDonations(user) });
});

const collect = handle(async (event) => {
  const user = authenticate(event);
  const { donationId } = getPathParams(event);
  return json(200, await donations.collectDonation(user, donationId));
});

const receive = handle(async (event) => {
  const user = authenticate(event);
  const { donationId } = getPathParams(event);
  return json(200, await donations.receiveDonation(user, donationId));
});

const overview = handle(async (event) => {
  const user = authenticate(event);
  return json(200, await donations.getDonationOverview(user));
});

module.exports = { createPublic, publicSummary, list, collect, receive, overview };
