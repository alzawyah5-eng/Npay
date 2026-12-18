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

test('a healthy existing Npay API is reused after migrations without starting a duplicate', async () => {
  const calls = [];
  let reportedExisting = false;
  const exitCode = await runStartupSequence(async (name) => {
    calls.push(name);
    return 0;
  }, {
    apiAlreadyReady: async () => true,
    apiPortAvailable: async () => false,
    onAlreadyReady: () => { reportedExisting = true; },
  });
  assert.deepEqual(calls, ['db:migrate']);
  assert.equal(reportedExisting, true);
  assert.equal(exitCode, 0);
});

test('an occupied port owned by an unrecognized process is not stopped or overwritten', async () => {
  const calls = [];
  await assert.rejects(runStartupSequence(async (name) => {
    calls.push(name);
    return 0;
  }, {
    apiAlreadyReady: async () => false,
    apiPortAvailable: async () => false,
  }), /occupied by a process that did not identify as a ready Npay API/);
  assert.deepEqual(calls, ['db:migrate']);
});

test('a listener that becomes ready on the second probe is reused', async () => {
  const calls = [];
  let probes = 0;
  const code = await runStartupSequence(async name => {
    calls.push(name);
    return 0;
  }, {
    apiAlreadyReady: async () => ++probes === 2,
    apiPortAvailable: async () => false,
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, ['db:migrate']);
});
