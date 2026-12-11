import test from 'node:test';
import assert from 'node:assert/strict';
import { runStartupSequence } from '../../scripts/local/dev-local.mjs';

test('local startup completes migrations before starting the API', async () => {
  const calls = [];
  const exitCode = await runStartupSequence(async (name) => {
    calls.push(name);
    return 0;
  });
  assert.deepEqual(calls, ['db:migrate', 'dev:api']);
  assert.equal(exitCode, 0);
});

test('a migration failure prevents API startup', async () => {
  const calls = [];
  const exitCode = await runStartupSequence(async (name) => {
    calls.push(name);
    return 1;
  });
  assert.deepEqual(calls, ['db:migrate']);
  assert.equal(exitCode, 1);
});

test('each invocation runs migration exactly once before the API script', async () => {
  const calls = [];
  const fakeNpm = async (name) => {
    calls.push(name);
    return 0;
  };
  await runStartupSequence(fakeNpm);
  assert.equal(calls.filter((name) => name === 'db:migrate').length, 1);
  assert.deepEqual(calls, ['db:migrate', 'dev:api']);
});
