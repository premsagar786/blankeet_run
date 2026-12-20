'use strict';

/**
 * Authentication.
 *
 * Accounts sign in with email and password. Passwords are verified against
 * scrypt hashes in DynamoDB, then the API issues a short-lived HS256 JWT.
 * Every role and ownership check is enforced server-side in the handlers.
 */

const crypto = require('crypto');

const config = require('./config');
const { ApiError } = require('./http');

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function hmac(data) {
  return crypto.createHmac('sha256', config.authSecret).update(data).digest('base64url');
}

function signToken(user, { expiresInSeconds = config.tokenTtlSeconds } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    sub: user.userId,
    role: user.role,
    fullName: user.fullName,
    pointId: user.pointId || null,
    shelterId: user.shelterId || null,
    iat: now,
    exp: now + expiresInSeconds,
    iss: 'blanket-run',
  };
  const head = base64url(JSON.stringify(header));
  const body = base64url(JSON.stringify(payload));
  const signature = hmac(`${head}.${body}`);
  return `${head}.${body}.${signature}`;
}

function verifyToken(token) {
  if (typeof token !== 'string' || token.split('.').length !== 3) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Malformed bearer token.');
  }

  const [head, body, signature] = token.split('.');
  let header;
  try {
    header = JSON.parse(Buffer.from(head, 'base64url').toString('utf8'));
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN', 'Token header is not valid JSON.');
  }
  if (header?.alg !== 'HS256' || header?.typ !== 'JWT') {
    throw new ApiError(401, 'INVALID_TOKEN', 'Unsupported token algorithm.');
  }

  const expected = hmac(`${head}.${body}`);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Token signature is invalid.');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN', 'Token payload is not valid JSON.');
  }

  if (payload.iss !== 'blanket-run') {
    throw new ApiError(401, 'INVALID_TOKEN', 'Token issuer is not recognised.');
  }
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new ApiError(401, 'TOKEN_EXPIRED', 'Session expired. Please sign in again.');
  }

  return {
    userId: payload.sub,
    role: payload.role,
    fullName: payload.fullName,
    pointId: payload.pointId || null,
    shelterId: payload.shelterId || null,
  };
}

function bearerToken(event) {
  const headers = event.headers || {};
  const raw = headers.authorization || headers.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match ? match[1] : null;
}

/** Resolve the caller from the Authorization header, or throw 401. */
function authenticate(event) {
  const token = bearerToken(event);
  if (!token) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Missing Authorization: Bearer <token> header.');
  }
  return verifyToken(token);
}

module.exports = { signToken, verifyToken, authenticate, bearerToken };
