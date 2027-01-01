import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatStorageSize,
  buildStorageSummary,
  discoverR2Nodes,
  selectBestR2Node,
  buildNetR2StorageSummary,
} from '../src/storageStats.ts';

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

test('discoverR2Nodes discovers NODE_1 legacy vars plus NODE_2, NODE_3 dynamically in numeric order', () => {
  const nodes = discoverR2Nodes({
    R2_ACCOUNT_ID: 'acc1',
    R2_ACCESS_KEY_ID: 'key1',
    R2_SECRET_ACCESS_KEY: 'sec1',
    R2_BUCKET_NAME: 'bucket-1',
    R2_PUBLIC_URL: 'https://cdn1.example.com/',

    R2_NODE_3_ACCOUNT_ID: 'acc3',
    R2_NODE_3_ACCESS_KEY_ID: 'key3',
    R2_NODE_3_SECRET_ACCESS_KEY: 'sec3',
    R2_NODE_3_BUCKET_NAME: 'bucket-3',
    R2_NODE_3_PUBLIC_URL: 'https://cdn3.example.com',
    R2_NODE_3_QUOTA_GB: '15',

    R2_NODE_2_ACCOUNT_ID: 'acc2',
    R2_NODE_2_ACCESS_KEY_ID: 'key2',
    R2_NODE_2_SECRET_ACCESS_KEY: 'sec2',
    R2_NODE_2_BUCKET_NAME: 'bucket-2',
    R2_NODE_2_PUBLIC_URL: 'https://cdn2.example.com/',

    // Incomplete NODE_4 should be ignored cleanly
    R2_NODE_4_ACCOUNT_ID: 'acc4',
  });

  assert.equal(nodes.length, 3);
  assert.deepEqual(
    nodes.map((n) => [n.label, n.bucket, n.quotaGB, n.publicUrl]),
    [
      ['NODE_1', 'bucket-1', 10, 'https://cdn1.example.com'],
      ['NODE_2', 'bucket-2', 10, 'https://cdn2.example.com'],
      ['NODE_3', 'bucket-3', 15, 'https://cdn3.example.com'],
    ],
  );
});

test('selectBestR2Node rolls over from full or offline NODE_1 to NODE_2 automatically', () => {
  const GB = 1024 * 1024 * 1024;
  const nodes = discoverR2Nodes({
    R2_ACCOUNT_ID: 'acc1',
    R2_ACCESS_KEY_ID: 'k1',
    R2_SECRET_ACCESS_KEY: 's1',
    R2_BUCKET_NAME: 'b1',
    R2_PUBLIC_URL: 'https://b1.example.com',
    R2_NODE_2_ACCOUNT_ID: 'acc2',
    R2_NODE_2_ACCESS_KEY_ID: 'k2',
    R2_NODE_2_SECRET_ACCESS_KEY: 's2',
    R2_NODE_2_BUCKET_NAME: 'b2',
    R2_NODE_2_PUBLIC_URL: 'https://b2.example.com',
    R2_NODE_3_ACCOUNT_ID: 'acc3',
    R2_NODE_3_ACCESS_KEY_ID: 'k3',
    R2_NODE_3_SECRET_ACCESS_KEY: 's3',
    R2_NODE_3_BUCKET_NAME: 'b3',
    R2_NODE_3_PUBLIC_URL: 'https://b3.example.com',
  });

  assert.equal(selectBestR2Node(nodes, { node_1: { usedBytes: 2 * GB } })?.label, 'NODE_1');
  assert.equal(selectBestR2Node(nodes, { node_1: { usedBytes: 9.9 * GB }, node_2: { usedBytes: 1 * GB } })?.label, 'NODE_2');
  assert.equal(selectBestR2Node(nodes, { node_1: { usedBytes: 0, error: 'timeout' }, node_2: { usedBytes: 9.85 * GB }, node_3: { usedBytes: 0 } })?.label, 'NODE_3');
});

test('buildNetR2StorageSummary aggregates net capacity and usage across multiple nodes', () => {
  const GB = 1024 * 1024 * 1024;
  const summary = buildNetR2StorageSummary(
    [
      { id: 'node_1', index: 1, label: 'NODE_1', bucket: 'kambo-1', objectCount: 10, usedBytes: 6 * GB, quotaGB: 10 },
      { id: 'node_2', index: 2, label: 'NODE_2', bucket: 'kambo-2', objectCount: 5, usedBytes: 4 * GB, quotaGB: 10 },
      { id: 'node_3', index: 3, label: 'NODE_3', bucket: 'kambo-3', objectCount: 2, usedBytes: 2 * GB, quotaGB: 10 },
    ],
    { localCount: 1, localBytes: 2 * 1024 * 1024 },
  );

  assert.equal(summary.isReal, true);
  assert.equal(summary.nodeCount, 3);
  assert.equal(summary.onlineNodeCount, 3);
  assert.equal(summary.objectCount, 17);
  assert.equal(summary.usedGB, 12);
  assert.equal(summary.quotaGB, 30);
  assert.equal(summary.availableGB, 18);
  assert.equal(summary.usedPct, 40);
  assert.equal(summary.quotaLabel, '30 GB Net (3 Nodes)');
  assert.equal(summary.nodes?.length, 3);
});
