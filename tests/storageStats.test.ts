import test from 'node:test';
import assert from 'node:assert/strict';
import { formatStorageSize, buildStorageSummary } from '../src/storageStats.ts';

test('formatStorageSize formats bytes into KB, MB, and GB accurately', () => {
  assert.equal(formatStorageSize(0), '0 MB');
  assert.equal(formatStorageSize(512), '512 B');
  assert.equal(formatStorageSize(50 * 1024), '50 KB');
  assert.equal(formatStorageSize(12.5 * 1024 * 1024), '12.5 MB');
  assert.equal(formatStorageSize(2.5 * 1024 * 1024 * 1024), '2.5 GB');
});

test('buildStorageSummary calculates real R2 usage against 10 GB free tier default', () => {
  const summary = buildStorageSummary({
    provider: 'r2',
    bucket: 'kambo-media',
    objectCount: 14,
    usedBytes: 2 * 1024 * 1024 * 1024,
  });
  assert.equal(summary.isReal, true);
  assert.equal(summary.provider, 'r2');
  assert.equal(summary.bucket, 'kambo-media');
  assert.equal(summary.usedGB, 2);
  assert.equal(summary.availableGB, 8);
  assert.equal(summary.usedPct, 20);
  assert.equal(summary.quotaLabel, '10 GB Free Tier');
});

test('buildStorageSummary handles R2 exceeding 10 GB without capping fake quota', () => {
  const summary = buildStorageSummary({
    provider: 'r2',
    bucket: 'kambo-media',
    objectCount: 120,
    usedBytes: 15 * 1024 * 1024 * 1024,
  });
  assert.equal(summary.isReal, true);
  assert.equal(summary.usedGB, 15);
  assert.equal(summary.quotaGB, null);
  assert.equal(summary.availableLabel, 'Auto-scaling');
});

test('buildStorageSummary reports real local uploads without fake host disk GB', () => {
  const summary = buildStorageSummary({
    provider: 'local',
    objectCount: 3,
    usedBytes: 5 * 1024 * 1024,
    localCount: 3,
    localBytes: 5 * 1024 * 1024,
  });
  assert.equal(summary.isReal, true);
  assert.equal(summary.usedMB, 5);
  assert.equal(summary.usedLabel, '5 MB');
  assert.equal(summary.quotaGB, null);
  assert.equal(summary.availableLabel, 'Local Disk');
});

test('buildStorageSummary marks failed R2 queries as unavailable instead of fake zeroes', () => {
  const summary = buildStorageSummary({
    provider: 'r2',
    bucket: 'kambo-media',
    objectCount: 0,
    usedBytes: 0,
    error: 'AccessDenied',
  });
  assert.equal(summary.isReal, false);
  assert.equal(summary.usedLabel, 'Unavailable');
  assert.equal(summary.error, 'AccessDenied');
});
