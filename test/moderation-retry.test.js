const test = require('node:test');
const assert = require('node:assert');
const { withConnectionRetry, isConnectionError, resetRetryPause } = require('../moderation.js');

function refused() {
  const error = new TypeError('fetch failed');
  error.cause = { code: 'ECONNREFUSED' };
  return error;
}

function timedOut() {
  const error = new Error('The operation was aborted due to timeout');
  error.name = 'TimeoutError';
  return error;
}

test('a refused connection counts as a connection error, a timeout does not', () => {
  assert.equal(isConnectionError(refused()), true);
  assert.equal(isConnectionError(timedOut()), false);
  assert.equal(isConnectionError(new Error('Moderation API returned 500')), false);
});

test('one refused connection is retried and the second try wins', async () => {
  resetRetryPause();
  let calls = 0;
  const result = await withConnectionRetry(async () => {
    calls++;
    if (calls === 1) throw refused();
    return 'ok';
  }, { delayMs: 1 });
  assert.equal(result, 'ok');
  assert.equal(calls, 2);
});

test('a timeout is not retried', async () => {
  resetRetryPause();
  let calls = 0;
  await assert.rejects(withConnectionRetry(async () => {
    calls++;
    throw timedOut();
  }, { delayMs: 1 }), { name: 'TimeoutError' });
  assert.equal(calls, 1);
});

test('after a failed retry, the next messages fail straight away for a while', async () => {
  resetRetryPause();
  let calls = 0;
  const down = async () => {
    calls++;
    throw refused();
  };
  await assert.rejects(withConnectionRetry(down, { delayMs: 1 }), /fetch failed/);
  assert.equal(calls, 2);

  await assert.rejects(withConnectionRetry(down, { delayMs: 1 }), /fetch failed/);
  assert.equal(calls, 3, 'no retry while the api is known to be down');

  resetRetryPause();
  await assert.rejects(withConnectionRetry(down, { delayMs: 1 }), /fetch failed/);
  assert.equal(calls, 5, 'retries come back once the pause is over');
});
