'use strict';

/**
 * Helpers for reading DynamoDB transaction failures.
 *
 * A TransactWriteItems call fails as a whole. CancellationReasons is an array
 * aligned with TransactItems, so the index tells us which condition failed.
 */

function isTransactionCanceled(error) {
  return (
    error?.name === 'TransactionCanceledException' ||
    String(error?.__type || '').includes('TransactionCanceled')
  );
}

function reasonCode(error, index) {
  return error?.CancellationReasons?.[index]?.Code || null;
}

module.exports = { isTransactionCanceled, reasonCode };
