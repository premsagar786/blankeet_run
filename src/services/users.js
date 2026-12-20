'use strict';

/**
 * Account directory and sign-in.
 *
 * Users are keyed by userId and indexed by lower-cased email (email-index).
 * Passwords are stored only as scrypt hashes and never leave the service.
 */

const { getItem, queryAll, scanAll, tables, transactWrite } = require('../db');
const { ApiError, requireRole, requireString, requireEnum } = require('../http');
const { ROLES } = require('../constants');
const { signToken } = require('../auth');
const { verifyPassword, burnPasswordCheck, hashPassword } = require('../passwords');
const { makeId } = require('../ids');
const { auditPut, nowIso } = require('../audit');
const { isTransactionCanceled } = require('../transactions');

const ACCOUNT_STATUS = { ACTIVE: 'ACTIVE', INACTIVE: 'INACTIVE' };
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_LABELS = {
  [ROLES.ADMIN]: 'Admin',
  [ROLES.COLLECTION_MANAGER]: 'Collection manager',
  [ROLES.SHELTER_MANAGER]: 'Shelter manager',
  [ROLES.VOLUNTEER]: 'Volunteer',
};

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function publicUser(user, affiliation = null) {
  return {
    userId: user.userId,
    fullName: user.fullName,
    email: user.email || null,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role] || user.role,
    pointId: user.pointId || null,
    shelterId: user.shelterId || null,
    affiliation,
  };
}

async function affiliationFor(user) {
  if (user.pointId) {
    const point = await getItem('CollectionPoints', { pointId: user.pointId });
    return point ? { type: 'point', id: point.pointId, name: point.name, address: point.address } : null;
  }
  if (user.shelterId) {
    const shelter = await getItem('Shelters', { shelterId: user.shelterId });
    return shelter ? { type: 'shelter', id: shelter.shelterId, name: shelter.name, address: shelter.address } : null;
  }
  return null;
}

/** Admin-only account view; never exposes the password hash. */
function adminUserView(user) {
  return {
    userId: user.userId,
    fullName: user.fullName,
    email: user.email || null,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role] || user.role,
    status: user.status || ACCOUNT_STATUS.ACTIVE,
    pointId: user.pointId || null,
    shelterId: user.shelterId || null,
    createdAt: user.createdAt || null,
  };
}

function validateEmail(value) {
  const email = normalizeEmail(value);
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Enter a valid email address.', { field: 'email' });
  }
  return email;
}

async function findByEmail(email) {
  const matches = await queryAll('Users', {
    IndexName: 'email-index',
    KeyConditionExpression: 'email = :email',
    ExpressionAttributeValues: { ':email': normalizeEmail(email) },
    Limit: 1,
  });
  return matches[0] || null;
}

async function login({ email, password } = {}) {
  const normalizedEmail = normalizeEmail(email);
  const passwordValid = typeof password === 'string' && password.length > 0 && password.length <= 200;
  if (!normalizedEmail || normalizedEmail.length > 254 || !passwordValid) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Enter your email address and password.', {
      field: !normalizedEmail || normalizedEmail.length > 254 ? 'email' : 'password',
    });
  }

  const user = await findByEmail(normalizedEmail);
  if (!user) {
    burnPasswordCheck(password);
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  if (!verifyPassword(password, user.passwordHash)) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  if (user.status !== 'ACTIVE') {
    throw new ApiError(403, 'ACCOUNT_INACTIVE', 'This account has been deactivated. Contact an administrator.');
  }

  return {
    token: signToken(user),
    user: publicUser(user, await affiliationFor(user)),
  };
}

/** Refresh /me from the database so deactivated users cannot keep using a token. */
async function me(authUser) {
  const user = await getItem('Users', { userId: authUser.userId });
  if (!user || user.status !== 'ACTIVE') {
    throw new ApiError(401, 'INVALID_USER', 'Your account is no longer active.');
  }
  return { user: publicUser(user, await affiliationFor(user)) };
}

/** List accounts for the admin dashboard, optionally filtered by role. */
async function listUsers(adminUser, { role } = {}) {
  requireRole(adminUser, [ROLES.ADMIN]);
  const filterRole = role ? requireEnum(role, 'role', Object.values(ROLES)) : null;
  const items = await scanAll('Users');
  return items
    .filter((user) => !filterRole || user.role === filterRole)
    .map(adminUserView)
    .sort((a, b) => {
      const aActive = a.status === ACCOUNT_STATUS.ACTIVE ? 0 : 1;
      const bActive = b.status === ACCOUNT_STATUS.ACTIVE ? 0 : 1;
      return aActive - bActive || String(a.fullName).localeCompare(String(b.fullName));
    });
}

/**
 * Admin-managed volunteer onboarding. Creates an ACTIVE VOLUNTEER account
 * with a scrypt password hash and writes the audit entry in the same transaction.
 */
async function createVolunteer(adminUser, body = {}) {
  requireRole(adminUser, [ROLES.ADMIN]);

  const fullName = requireString(body.fullName, 'fullName', { max: 120 });
  const email = validateEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 200) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Password must be between 8 and 200 characters.', {
      field: 'password',
    });
  }
  if (body.role && body.role !== ROLES.VOLUNTEER) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Only volunteer accounts can be created here.', {
      field: 'role',
    });
  }

  const existing = await findByEmail(email);
  if (existing) {
    throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists.', { field: 'email' });
  }

  const now = nowIso();
  const user = {
    userId: makeId('U'),
    fullName,
    email,
    role: ROLES.VOLUNTEER,
    status: ACCOUNT_STATUS.ACTIVE,
    passwordHash: hashPassword(password),
    createdAt: now,
    createdBy: adminUser.userId,
  };

  try {
    await transactWrite([
      {
        Put: {
          TableName: tables.Users,
          Item: user,
          ConditionExpression: 'attribute_not_exists(userId)',
        },
      },
      auditPut({
        entityType: 'User',
        entityId: user.userId,
        action: 'USER_CREATED',
        performedBy: adminUser.userId,
        oldValue: null,
        newValue: { fullName, email, role: user.role, status: user.status },
        timestamp: now,
      }),
    ]);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      throw new ApiError(409, 'EMAIL_IN_USE', 'An account with this email already exists.', { field: 'email' });
    }
    throw error;
  }

  return adminUserView(user);
}

/** Activate or deactivate a volunteer account. Admin accounts cannot be changed here. */
async function setUserStatus(adminUser, userId, body = {}) {
  requireRole(adminUser, [ROLES.ADMIN]);
  const status = requireEnum(body.status, 'status', Object.values(ACCOUNT_STATUS));

  const target = await getItem('Users', { userId });
  if (!target) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found.');
  }
  if (target.role !== ROLES.VOLUNTEER) {
    throw new ApiError(403, 'FORBIDDEN', 'Only volunteer accounts can be updated here.');
  }
  if ((target.status || ACCOUNT_STATUS.ACTIVE) === status) {
    return adminUserView(target);
  }

  const now = nowIso();
  await transactWrite([
    {
      Update: {
        TableName: tables.Users,
        Key: { userId },
        UpdateExpression: 'SET #status = :status, updatedAt = :updatedAt',
        ConditionExpression: 'attribute_exists(userId)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':status': status, ':updatedAt': now },
      },
    },
    auditPut({
      entityType: 'User',
      entityId: userId,
      action: 'USER_STATUS_CHANGED',
      performedBy: adminUser.userId,
      oldValue: { status: target.status || ACCOUNT_STATUS.ACTIVE },
      newValue: { status },
      timestamp: now,
    }),
  ]);

  return adminUserView({ ...target, status, updatedAt: now });
}

module.exports = {
  login,
  me,
  listUsers,
  createVolunteer,
  setUserStatus,
  publicUser,
  normalizeEmail,
  ACCOUNT_STATUS,
};
