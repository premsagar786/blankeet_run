'use strict';

/**
 * Small HTTP helpers shared by every Lambda handler.
 *
 * Handlers are written for API Gateway HTTP API (payload v2) but also accept
 * the REST API (v1) shape and the local Express adapter's shape.
 */

const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';

const CORS_HEADERS = {
  'content-type': 'application/json',
  'access-control-allow-origin': ALLOWED_ORIGIN,
  'access-control-allow-headers': 'authorization,content-type,idempotency-key',
  'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
};

class ApiError extends Error {
  constructor(statusCode, code, message, details = {}) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

function errorResponse(error) {
  return json(error.statusCode, {
    error: {
      code: error.code,
      message: error.message,
      ...error.details,
    },
  });
}

/** Wrap a handler so thrown ApiErrors become clean JSON responses. */
function handle(fn) {
  return async (event = {}) => {
    try {
      return await fn(event);
    } catch (error) {
      if (error instanceof ApiError) {
        return errorResponse(error);
      }
      console.error('[unhandled]', error);
      return json(500, {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong. Check the API logs.',
        },
      });
    }
  };
}

function getMethod(event) {
  return String(
    event.requestContext?.http?.method || event.httpMethod || event.method || 'GET',
  ).toUpperCase();
}

function getHeaders(event) {
  const out = {};
  for (const [key, value] of Object.entries(event.headers || {})) {
    out[key.toLowerCase()] = value;
  }
  return out;
}

function getQuery(event) {
  return event.queryStringParameters || event.query || {};
}

function getPathParams(event) {
  return event.pathParameters || event.params || {};
}

function getBody(event) {
  const raw = event.body;
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw === 'object') return raw;
  try {
    const text = event.isBase64Encoded
      ? Buffer.from(raw, 'base64').toString('utf8')
      : raw;
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
}

function getIdempotencyKey(event) {
  return getHeaders(event)['idempotency-key'] || null;
}

function requireRole(user, roles) {
  if (!user || !roles.includes(user.role)) {
    throw new ApiError(403, 'FORBIDDEN', `This action requires one of: ${roles.join(', ')}.`);
  }
  return user;
}

// ---------------------------------------------------------------------------
// Validation helpers. They throw 400s with a machine-readable field name.
// ---------------------------------------------------------------------------

function requireString(value, field, { max = 500 } = {}) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} is required.`, { field });
  }
  if (value.length > max) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be at most ${max} characters.`, { field });
  }
  return value.trim();
}

function optionalString(value, field, { max = 500 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  return requireString(value, field, { max });
}

function requireInt(value, field, { min = 1, max = 100000 } = {}) {
  const parsed = typeof value === 'string' ? Number(value) : value;
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be a whole number between ${min} and ${max}.`, { field });
  }
  return parsed;
}

function optionalInt(value, field, options) {
  if (value === undefined || value === null || value === '') return null;
  return requireInt(value, field, options);
}

function requireEnum(value, field, allowed) {
  if (!allowed.includes(value)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${field} must be one of: ${allowed.join(', ')}.`, {
      field,
      allowed,
    });
  }
  return value;
}

module.exports = {
  ApiError,
  CORS_HEADERS,
  json,
  handle,
  getMethod,
  getHeaders,
  getQuery,
  getPathParams,
  getBody,
  getIdempotencyKey,
  requireRole,
  requireString,
  optionalString,
  requireInt,
  optionalInt,
  requireEnum,
};
