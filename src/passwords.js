'use strict';

/**
 * Password hashing for local accounts.
 *
 * scrypt is deliberately slow and memory-hard. Hashes are self-describing so
 * the cost parameters can be raised later without locking out existing users.
 * Format: scrypt$<N>$<r>$<p>$<salt>$<hash>
 */

const crypto = require('crypto');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function encode(buffer) {
  return buffer.toString('base64url');
}

function scrypt(password, salt, options) {
  return crypto.scryptSync(String(password), salt, KEY_LENGTH, {
    N: options.N,
    r: options.r,
    p: options.p,
    maxmem: 64 * 1024 * 1024,
  });
}

function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const salt = crypto.randomBytes(SALT_LENGTH);
  const options = { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P };
  const derived = scrypt(password, salt, options);
  return ['scrypt', options.N, options.r, options.p, encode(salt), encode(derived)].join('$');
}

function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

  const [, n, r, p, saltValue, hashValue] = parts;
  const options = { N: Number(n), r: Number(r), p: Number(p) };
  if (!Number.isInteger(options.N) || !Number.isInteger(options.r) || !Number.isInteger(options.p)) {
    return false;
  }

  let expected;
  try {
    expected = Buffer.from(hashValue, 'base64url');
    const actual = scrypt(password, Buffer.from(saltValue, 'base64url'), options);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Run a dummy derivation when the email is unknown so response timing does not
 * reveal whether an account exists.
 */
function burnPasswordCheck(password) {
  try {
    scrypt(password || 'invalid-password', Buffer.alloc(SALT_LENGTH), {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
  } catch {
    /* ignore */
  }
}

module.exports = { hashPassword, verifyPassword, burnPasswordCheck };
