import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UPLOAD_CHUNK_BYTES,
  planChunkedUpload,
  getChunkByteRange,
  validateChunkPart,
  sortCompletedMultipartParts,
  formatUploadProgress,
} from '../src/chunkedUpload.ts';

test('planChunkedUpload and getChunkByteRange compute exact multi-GB byte offsets', () => {
  const totalBytes = 25 * 1024 * 1024 + 1234; // 25 MiB + 1234 B
  const plan = planChunkedUpload(totalBytes);
  assert.ok(plan);
  assert.equal(plan.chunkSize, UPLOAD_CHUNK_BYTES);
  assert.equal(plan.totalParts, 4); // 8 + 8 + 8 + (1 MiB + 1234 B)

  const p1 = getChunkByteRange(1, totalBytes);
  assert.deepEqual(p1, {
    partNumber: 1,
    start: 0,
    end: UPLOAD_CHUNK_BYTES,
    expectedBytes: UPLOAD_CHUNK_BYTES,
    isLastPart: false,
  });

  const p4 = getChunkByteRange(4, totalBytes);
  assert.deepEqual(p4, {
    partNumber: 4,
    start: 3 * UPLOAD_CHUNK_BYTES,
    end: totalBytes,
    expectedBytes: 1 * 1024 * 1024 + 1234,
    isLastPart: true,
  });

  assert.equal(getChunkByteRange(5, totalBytes), null);
  assert.equal(planChunkedUpload(0), null);
  assert.equal(planChunkedUpload(-100), null);
});

test('validateChunkPart enforces exact part sizes and rejects truncated or out-of-range chunks', () => {
  const totalBytes = 10 * 1024 * 1024; // 10 MiB (8 MiB + 2 MiB)
  const ok1 = validateChunkPart(1, totalBytes, 8 * 1024 * 1024);
  assert.equal(ok1.ok, true);

  const ok2 = validateChunkPart(2, totalBytes, 2 * 1024 * 1024);
  assert.equal(ok2.ok, true);

  const badTrunc = validateChunkPart(1, totalBytes, 4 * 1024 * 1024);
  assert.equal(badTrunc.ok, false);

  const badOutOfRange = validateChunkPart(3, totalBytes, 100);
  assert.equal(badOutOfRange.ok, false);
});

test('sortCompletedMultipartParts sorts out-of-order ETags and rejects missing parts', () => {
  const sorted = sortCompletedMultipartParts(
    [
      { partNumber: 3, eTag: '"tag3"' },
      { partNumber: 1, eTag: '"tag1"' },
      { partNumber: 2, eTag: '"tag2"' },
    ],
    3,
  );
  assert.deepEqual(sorted, [
    { PartNumber: 1, ETag: '"tag1"' },
    { PartNumber: 2, ETag: '"tag2"' },
    { PartNumber: 3, ETag: '"tag3"' },
  ]);

  assert.equal(
    sortCompletedMultipartParts(
      [
        { partNumber: 1, eTag: '"tag1"' },
        { partNumber: 3, eTag: '"tag3"' },
      ],
      3,
    ),
    null,
  );
});

test('formatUploadProgress formats percentage and human-readable MB/GB counters', () => {
  assert.deepEqual(formatUploadProgress(512 * 1024 * 1024, 2 * 1024 * 1024 * 1024), {
    percent: 25,
    uploadedLabel: '512.0 MB',
    totalLabel: '2.00 GB',
  });
  assert.deepEqual(formatUploadProgress(3 * 1024 * 1024 * 1024, 2 * 1024 * 1024 * 1024), {
    percent: 100,
    uploadedLabel: '2.00 GB',
    totalLabel: '2.00 GB',
  });
});
