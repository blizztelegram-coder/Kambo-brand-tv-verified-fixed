import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEEP_ALIVE_INTERVAL_MS,
  buildHealthPingUrl,
  parseKeepAliveTargets,
  shouldTriggerPing,
} from '../src/keepAlive.ts';

test('KEEP_ALIVE_INTERVAL_MS is set to 1 minute (60000 ms)', () => {
  assert.equal(KEEP_ALIVE_INTERVAL_MS, 60_000);
});

test('buildHealthPingUrl normalizes valid remote URLs and rejects localhost/placeholders', () => {
  assert.equal(
    buildHealthPingUrl('https://kambo-tv.onrender.com/'),
    'https://kambo-tv.onrender.com/api/health',
  );
  assert.equal(
    buildHealthPingUrl('https://kambo-admin.onrender.com/api/health/'),
    'https://kambo-admin.onrender.com/api/health',
  );
  assert.equal(buildHealthPingUrl('http://localhost:3000'), null);
  assert.equal(buildHealthPingUrl('http://127.0.0.1:3000'), null);
  assert.equal(buildHealthPingUrl('MY_APP_URL'), null);
  assert.equal(buildHealthPingUrl('ftp://example.com'), null);
});

test('parseKeepAliveTargets deduplicates user, admin, Render, and extra comma-separated URLs', () => {
  const targets = parseKeepAliveTargets({
    RENDER_EXTERNAL_URL: 'https://kambo-tv.onrender.com',
    APP_URL: 'https://kambo-tv.onrender.com/',
    USER_APP_URL: 'https://user.kambobrand.tv',
    ADMIN_APP_URL: 'https://admin.kambobrand.tv/api/health',
    KEEP_ALIVE_URLS: 'https://admin.kambobrand.tv, https://backup.kambobrand.tv, http://localhost:3000',
  });

  assert.deepEqual(targets, [
    'https://kambo-tv.onrender.com/api/health',
    'https://user.kambobrand.tv/api/health',
    'https://admin.kambobrand.tv/api/health',
    'https://backup.kambobrand.tv/api/health',
  ]);
});

test('shouldTriggerPing enforces cooldown and handles initial state or clock skew', () => {
  assert.equal(shouldTriggerPing(0, 100_000), true);
  assert.equal(shouldTriggerPing(95_000, 100_000, 30_000), false);
  assert.equal(shouldTriggerPing(65_000, 100_000, 30_000), true);
  assert.equal(shouldTriggerPing(120_000, 100_000, 30_000), true);
});
