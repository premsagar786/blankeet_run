'use strict';

/**
 * Test environment must be set before src/config is loaded.
 * Tests use their own table prefix so dev seed data is untouched.
 */

process.env.AWS_REGION = process.env.AWS_REGION || 'us-east-1';
process.env.DYNAMODB_ENDPOINT = process.env.DYNAMODB_ENDPOINT || 'http://localhost:8000';
process.env.TABLE_PREFIX = process.env.TABLE_PREFIX || 'BlanketRunTest';
process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'test-only-secret';
process.env.CLAIM_TTL_MINUTES = process.env.CLAIM_TTL_MINUTES || '60';
