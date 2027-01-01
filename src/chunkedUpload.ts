export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB (>= S3/R2 5 MiB multipart minimum)
export const MIN_R2_MULTIPART_BYTES = 5 * 1024 * 1024;
export const MAX_CHUNKED_UPLOAD_R2_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB
export const MAX_CHUNKED_UPLOAD_LOCAL_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
export const UPLOAD_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export interface ChunkPlan {
  totalBytes: number;
  chunkSize: number;
  totalParts: number;
}

export interface ChunkByteRange {
  partNumber: number;
  start: number;
  end: number;
  expectedBytes: number;
  isLastPart: boolean;
}

export function planChunkedUpload(
  totalBytes: number,
  chunkSize: number = UPLOAD_CHUNK_BYTES,
): ChunkPlan | null {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0 || !Number.isInteger(totalBytes)) {
    return null;
  }
  const safeChunk = Math.max(MIN_R2_MULTIPART_BYTES, Math.round(chunkSize));
  const totalParts = Math.ceil(totalBytes / safeChunk);
  if (!Number.isFinite(totalParts) || totalParts < 1 || totalParts > 10000) {
    return null;
  }
  return {
    totalBytes,
    chunkSize: safeChunk,
    totalParts,
  };
}

export function getChunkByteRange(
  partNumber: number,
  totalBytes: number,
  chunkSize: number = UPLOAD_CHUNK_BYTES,
): ChunkByteRange | null {
  const plan = planChunkedUpload(totalBytes, chunkSize);
  if (!plan) return null;
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > plan.totalParts) {
    return null;
  }
  const start = (partNumber - 1) * plan.chunkSize;
  const end = Math.min(totalBytes, start + plan.chunkSize);
  return {
    partNumber,
    start,
    end,
    expectedBytes: end - start,
    isLastPart: partNumber === plan.totalParts,
  };
}

export function validateChunkPart(
  partNumber: number,
  totalBytes: number,
  actualBytes: number,
  chunkSize: number = UPLOAD_CHUNK_BYTES,
): { ok: true; range: ChunkByteRange } | { ok: false; error: string } {
  const range = getChunkByteRange(partNumber, totalBytes, chunkSize);
  if (!range) {
    return { ok: false, error: 'Invalid upload part number.' };
  }
  if (!Number.isInteger(actualBytes) || actualBytes <= 0) {
    return { ok: false, error: 'Empty upload chunk.' };
  }
  if (actualBytes !== range.expectedBytes) {
    return {
      ok: false,
      error: `Upload chunk ${partNumber} size mismatch (expected ${range.expectedBytes} bytes, got ${actualBytes}).`,
    };
  }
  return { ok: true, range };
}

export function sortCompletedMultipartParts(
  parts: Array<{ partNumber: number; eTag: string }>,
  totalParts: number,
): Array<{ PartNumber: number; ETag: string }> | null {
  if (!Number.isInteger(totalParts) || totalParts < 1) return null;
  const byNum = new Map<number, string>();
  for (const p of parts) {
    if (!Number.isInteger(p.partNumber) || p.partNumber < 1 || p.partNumber > totalParts) {
      return null;
    }
    const tag = String(p.eTag || '').trim();
    if (!tag) return null;
    byNum.set(p.partNumber, tag);
  }
  if (byNum.size !== totalParts) return null;
  const sorted: Array<{ PartNumber: number; ETag: string }> = [];
  for (let n = 1; n <= totalParts; n++) {
    const tag = byNum.get(n);
    if (!tag) return null;
    sorted.push({ PartNumber: n, ETag: tag });
  }
  return sorted;
}

export function formatBytesCompact(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024 * 1024) {
    return `${Math.max(1, Math.round(safe / 1024))} KB`;
  }
  const mb = safe / (1024 * 1024);
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatUploadProgress(uploadedBytes: number, totalBytes: number): {
  percent: number;
  uploadedLabel: string;
  totalLabel: string;
} {
  const safeTotal = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;
  const safeUploaded = Number.isFinite(uploadedBytes) && uploadedBytes > 0 ? Math.min(uploadedBytes, safeTotal || uploadedBytes) : 0;
  const percent = safeTotal > 0 ? Math.max(0, Math.min(100, Math.round((safeUploaded / safeTotal) * 100))) : 0;
  return {
    percent,
    uploadedLabel: formatBytesCompact(safeUploaded),
    totalLabel: formatBytesCompact(safeTotal),
  };
}
