'use strict';

/**
 * Runtime configuration.
 *
 * Locally we point the AWS SDK at DynamoDB Local. In Lambda no endpoint is set
 * and the SDK talks to the real service. Deployed environments must provide
 * AUTH_SECRET explicitly; the local fallback is only for development.
 */

const isLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
const isProduction = process.env.NODE_ENV === 'production' || isLambda;
const configuredSecret = process.env.AUTH_SECRET || '';
const localSecret = 'local-development-secret-change-me';

if (isProduction && configuredSecret.length < 32) {
  throw new Error('AUTH_SECRET must be set to at least 32 characters in production.');
}

const config = {
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.DYNAMODB_ENDPOINT || (isLambda ? undefined : 'http://localhost:8000'),
  tablePrefix: process.env.TABLE_PREFIX || 'BlanketRun',
  authSecret: configuredSecret || localSecret,
  tokenTtlSeconds: Number(process.env.AUTH_TOKEN_TTL_MINUTES || 12 * 60) * 60,
  claimTtlMinutes: Number(process.env.CLAIM_TTL_MINUTES || 60),
  port: Number(process.env.PORT || 3001),
  isLambda,
  isProduction,
};

module.exports = config;
