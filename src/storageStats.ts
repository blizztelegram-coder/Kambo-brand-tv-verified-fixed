export interface StorageSummaryInput {
  provider: 'r2' | 'local';
  bucket?: string;
  objectCount: number;
  usedBytes: number;
  quotaGB?: number | null;
  localCount?: number;
  localBytes?: number;
  error?: string;
}

export interface StorageSummary {
  provider: 'r2' | 'local';
  bucket: string;
  objectCount: number;
  usedBytes: number;
  usedMB: number;
  usedGB: number;
  usedLabel: string;
  quotaGB: number | null;
  quotaLabel: string;
  availableBytes: number | null;
  availableGB: number | null;
  availableLabel: string;
  usedPct: number | null;
  localCount: number;
  localMB: number;
  isReal: boolean;
  error: string;
}

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;

export function formatStorageSize(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe === 0) return '0 MB';
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 100) return `${+(safe / 1024).toFixed(1)} KB`;
  if (safe < GB) return `${+(safe / MB).toFixed(2)} MB`;
  return `${+(safe / GB).toFixed(2)} GB`;
}

export function buildStorageSummary(input: StorageSummaryInput): StorageSummary {
  const usedBytes = Math.max(0, Math.round(Number(input.usedBytes) || 0));
  const objectCount = Math.max(0, Math.round(Number(input.objectCount) || 0));
  const localBytes = Math.max(0, Math.round(Number(input.localBytes) || 0));
  const localCount = Math.max(0, Math.round(Number(input.localCount) || 0));
  const error = (input.error || '').trim();

  if (error) {
    return {
      provider: input.provider,
      bucket: input.bucket || '',
      objectCount: 0,
      usedBytes: 0,
      usedMB: 0,
      usedGB: 0,
      usedLabel: 'Unavailable',
      quotaGB: null,
      quotaLabel: '',
      availableBytes: null,
      availableGB: null,
      availableLabel: 'Unavailable',
      usedPct: null,
      localCount,
      localMB: +(localBytes / MB).toFixed(2),
      isReal: false,
      error,
    };
  }

  let quotaGB: number | null =
    typeof input.quotaGB === 'number' && Number.isFinite(input.quotaGB) && input.quotaGB > 0
      ? +input.quotaGB.toFixed(2)
      : null;

  // For R2 when no custom quota is configured and usage is within the 10 GB free tier,
  // expose the 10 GB Free Tier baseline; if usage exceeds 10 GB, R2 auto-scales.
  let quotaLabel = quotaGB ? `${quotaGB} GB` : '';
  if (input.provider === 'r2' && input.quotaGB === undefined) {
    if (usedBytes <= 10 * GB) {
      quotaGB = 10;
      quotaLabel = '10 GB Free Tier';
    } else {
      quotaGB = null;
      quotaLabel = 'Auto-scaling (R2)';
    }
  }

  const quotaBytes = quotaGB ? quotaGB * GB : null;
  const availableBytes = quotaBytes !== null ? Math.max(0, quotaBytes - usedBytes) : null;
  const usedPct =
    quotaBytes !== null && quotaBytes > 0
      ? Math.min(100, Math.max(0, +((usedBytes / quotaBytes) * 100).toFixed(1)))
      : null;

  return {
    provider: input.provider,
    bucket: input.bucket || '',
    objectCount,
    usedBytes,
    usedMB: +(usedBytes / MB).toFixed(2),
    usedGB: +(usedBytes / GB).toFixed(2),
    usedLabel: formatStorageSize(usedBytes),
    quotaGB,
    quotaLabel,
    availableBytes,
    availableGB: availableBytes !== null ? +(availableBytes / GB).toFixed(2) : null,
    availableLabel:
      availableBytes !== null
        ? formatStorageSize(availableBytes)
        : input.provider === 'r2'
          ? 'Auto-scaling'
          : 'Local Disk',
    usedPct,
    localCount,
    localMB: +(localBytes / MB).toFixed(2),
    isReal: true,
    error: '',
  };
}
