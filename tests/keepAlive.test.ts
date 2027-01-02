import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEEP_ALIVE_INTERVAL_MS,
  buildCronJobPayload,
  buildCronJobSchedule,
  buildHealthPingUrl,
  formatCronJobStatus,
  getCronJobRequestMethod,
  getOriginKey,
  isBlockedKeepAliveHost,
  isPrivateIpAddress,
  parseKeepAliveTargets,
  parseKeepAliveUrlList,
  shouldTriggerPing,
} from '../src/keepAlive.ts';

test('KEEP_ALIVE_INTERVAL_MS is set to 1 minute (60000 ms)', () => {
  assert.equal(KEEP_ALIVE_INTERVAL_MS, 60_000);
});

test('buildHealthPingUrl normalizes valid remote URLs and rejects localhost/private/placeholders', () => {
  assert.equal(
    buildHealthPingUrl('https://kambo-tv.onrender.com/'),
    'https://kambo-tv.onrender.com/api/health',
  );
  assert.equal(
    buildHealthPingUrl('https://kambo-admin.onrender.com/api/health/'),
    'https://kambo-admin.onrender.com/api/health',
  );
  assert.equal(
    buildHealthPingUrl('https://kambo-brand-tv-bhcq.onrender.com/ping'),
    'https://kambo-brand-tv-bhcq.onrender.com/api/health',
  );
  assert.equal(buildHealthPingUrl('http://localhost:3000'), null);
  assert.equal(buildHealthPingUrl('http://127.0.0.1:3000'), null);
  assert.equal(buildHealthPingUrl('http://169.254.169.254/latest/meta-data'), null);
  assert.equal(buildHealthPingUrl('http://10.0.0.5'), null);
  assert.equal(buildHealthPingUrl('http://192.168.1.10'), null);
  assert.equal(buildHealthPingUrl('http://172.16.0.1'), null);
  assert.equal(buildHealthPingUrl('http://metadata.google.internal'), null);
  assert.equal(buildHealthPingUrl('https://user:pass@example.com'), null);
  assert.equal(buildHealthPingUrl('MY_APP_URL'), null);
  assert.equal(buildHealthPingUrl('ftp://example.com'), null);
});

test('isPrivateIpAddress and isBlockedKeepAliveHost block SSRF targets', () => {
  assert.equal(isPrivateIpAddress('127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIpAddress('::1'), true);
  assert.equal(isPrivateIpAddress('fc00::1'), true);
  assert.equal(isPrivateIpAddress('fe80::1'), true);
  assert.equal(isPrivateIpAddress('10.1.2.3'), true);
  assert.equal(isPrivateIpAddress('169.254.169.254'), true);
  assert.equal(isPrivateIpAddress('172.20.0.1'), true);
  assert.equal(isPrivateIpAddress('192.168.0.1'), true);
  assert.equal(isPrivateIpAddress('100.64.0.1'), true);
  assert.equal(isPrivateIpAddress('216.24.57.1'), false);
  assert.equal(isPrivateIpAddress('1.1.1.1'), false);

  assert.equal(isBlockedKeepAliveHost('foo.internal'), true);
  assert.equal(isBlockedKeepAliveHost('printer.local'), true);
  assert.equal(isBlockedKeepAliveHost('2130706433'), true);
  assert.equal(isBlockedKeepAliveHost('0x7f000001'), true);
  assert.equal(isBlockedKeepAliveHost('kambo-brand-tv-bhcq.onrender.com'), false);
});

test('parseKeepAliveUrlList normalizes pasted multiline URLs, deduplicates, and reports rejects', () => {
  const res = parseKeepAliveUrlList(`
    https://kambo-brand-tv-bhcq.onrender.com
    https://kambo-brand-tv-bhcq.onrender.com/api/health
    https://other-app.onrender.com/
    http://127.0.0.1:3000
    not-a-url
  `);
  assert.deepEqual(res.urls, [
    'https://kambo-brand-tv-bhcq.onrender.com/api/health',
    'https://other-app.onrender.com/api/health',
  ]);
  assert.deepEqual(res.rejected, ['http://127.0.0.1:3000', 'not-a-url']);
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

test('cron-job.org payload builders use correct method enums and compact schedules', () => {
  assert.equal(getCronJobRequestMethod('GET'), 0);
  assert.equal(getCronJobRequestMethod('HEAD'), 3);

  assert.deepEqual(buildCronJobSchedule(1).minutes, [-1]);
  assert.deepEqual(buildCronJobSchedule(5).minutes, [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  assert.deepEqual(buildCronJobSchedule(15).minutes, [0, 15, 30, 45]);

  const payload = buildCronJobPayload('https://kambo-brand-tv-bhcq.onrender.com/api/health', {
    intervalMinutes: 5,
    method: 'HEAD',
    timezone: 'Africa/Dar_es_Salaam',
  });
  assert.equal(payload.url, 'https://kambo-brand-tv-bhcq.onrender.com/api/health');
  assert.equal(payload.enabled, true);
  assert.equal(payload.saveResponses, false);
  assert.equal(payload.requestMethod, 3);
  assert.equal(payload.schedule.timezone, 'Africa/Dar_es_Salaam');

  assert.equal(formatCronJobStatus(1), 'OK');
  assert.equal(formatCronJobStatus(6), 'Response Too Big');
  assert.equal(getOriginKey('https://kambo-brand-tv-bhcq.onrender.com/api/health'), 'https://kambo-brand-tv-bhcq.onrender.com');
  assert.equal(getOriginKey('https://kambo-brand-tv-bhcq.onrender.com/'), 'https://kambo-brand-tv-bhcq.onrender.com');
});

test('shouldTriggerPing enforces cooldown and handles initial state or clock skew', () => {
  assert.equal(shouldTriggerPing(0, 100_000), true);
  assert.equal(shouldTriggerPing(95_000, 100_000, 30_000), false);
  assert.equal(shouldTriggerPing(65_000, 100_000, 30_000), true);
  assert.equal(shouldTriggerPing(120_000, 100_000, 30_000), true);
});
