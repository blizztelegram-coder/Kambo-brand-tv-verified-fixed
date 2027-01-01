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

export interface R2NodeConfig {
  id: string;
  index: number;
  label: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
  quotaGB: number;
}

export interface R2NodeUsageInput {
  id: string;
  index: number;
  label: string;
  bucket: string;
  objectCount: number;
  usedBytes: number;
  quotaGB: number;
  error?: string;
}

export interface R2NodeSummary {
  id: string;
  index: number;
  label: string;
  bucket: string;
  status: 'online' | 'error';
  objectCount: number;
  usedBytes: number;
  usedMB: number;
  usedGB: number;
  usedLabel: string;
  quotaGB: number;
  quotaLabel: string;
  availableBytes: number | null;
  availableGB: number | null;
  availableLabel: string;
  usedPct: number | null;
  error: string;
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
  nodeCount?: number;
  onlineNodeCount?: number;
  nodes?: R2NodeSummary[];
}

const MB = 1024 * 1024;
const GB = 1024 * 1024 * 1024;
const DEFAULT_R2_NODE_QUOTA_GB = 10;

export function formatStorageSize(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe === 0) return '0 MB';
  if (safe < 1024) return `${Math.round(safe)} B`;
  if (safe < 1024 * 100) return `${+(safe / 1024).toFixed(1)} KB`;
  if (safe < GB) return `${+(safe / MB).toFixed(2)} MB`;
  return `${+(safe / GB).toFixed(2)} GB`;
}

function parsePositiveGB(raw: string | undefined, fallback: number): number {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return +num.toFixed(2);
}

/**
 * Dynamically discovers all configured Cloudflare R2 storage nodes from env vars.
 * - NODE_1 reads `R2_NODE_1_*` with fallback to legacy `R2_*`.
 * - NODE_2, NODE_3, ... NODE_N read `R2_NODE_<N>_*` automatically.
 */
export function discoverR2Nodes(env: Record<string, string | undefined>): R2NodeConfig[] {
  const indices = new Set<number>();
  const nodeKeyRe = /^R2_NODE_(\d+)_(ACCOUNT_ID|ENDPOINT|ACCESS_KEY_ID|SECRET_ACCESS_KEY|BUCKET_NAME|BUCKET|PUBLIC_URL|QUOTA_GB|LIMIT_GB)$/;

  for (const key of Object.keys(env)) {
    const match = nodeKeyRe.exec(key);
    if (match) {
      const idx = Number(match[1]);
      if (Number.isInteger(idx) && idx >= 1) indices.add(idx);
    }
  }

  // Always check slot 1 for standard R2_* variables.
  indices.add(1);

  const defaultQuotaGB = parsePositiveGB(env.R2_QUOTA_GB || env.R2_LIMIT_GB, DEFAULT_R2_NODE_QUOTA_GB);
  const sortedIndices = Array.from(indices).sort((a, b) => a - b);
  const nodes: R2NodeConfig[] = [];

  for (const index of sortedIndices) {
    const prefix = `R2_NODE_${index}_`;
    const isFirst = index === 1;
    const read = (field: string, legacy?: string): string => {
      const v = (env[prefix + field] || '').trim();
      if (v) return v;
      if (isFirst && legacy) return (env[legacy] || '').trim();
      return '';
    };

    const accountId = read('ACCOUNT_ID', 'R2_ACCOUNT_ID');
    const explicitEndpoint = read('ENDPOINT', 'R2_ENDPOINT');
    const endpoint = explicitEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
    const accessKeyId = read('ACCESS_KEY_ID', 'R2_ACCESS_KEY_ID');
    const secretAccessKey = read('SECRET_ACCESS_KEY', 'R2_SECRET_ACCESS_KEY');
    const bucket = read('BUCKET_NAME', 'R2_BUCKET_NAME') || read('BUCKET', 'R2_BUCKET');
    const publicUrl = read('PUBLIC_URL', 'R2_PUBLIC_URL').replace(/\/+$/, '');
    const rawQuota = read('QUOTA_GB') || read('LIMIT_GB');
    const quotaGB = rawQuota ? parsePositiveGB(rawQuota, defaultQuotaGB) : defaultQuotaGB;

    if (!endpoint || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) continue;

    nodes.push({
      id: `node_${index}`,
      index,
      label: `NODE_${index}`,
      endpoint,
      accessKeyId,
      secretAccessKey,
      bucket,
      publicUrl,
      quotaGB,
    });
  }

  return nodes;
}

/**
 * Selects the best R2 node for a new upload.
 * Fills nodes sequentially (NODE_1 -> NODE_2 -> NODE_3...) and automatically
 * skips unhealthy nodes or nodes that have reached >= 98% of their quota.
 */
export function selectBestR2Node(
  nodes: R2NodeConfig[],
  usageById: Record<string, { usedBytes: number; error?: string } | undefined>,
): R2NodeConfig | null {
  if (!nodes.length) return null;
  if (nodes.length === 1) return nodes[0];

  const healthy: Array<{ node: R2NodeConfig; usedBytes: number; freeBytes: number }> = [];
  for (const node of nodes) {
    const usage = usageById[node.id];
    if (usage?.error) continue;
    const usedBytes = Math.max(0, Number(usage?.usedBytes || 0));
    const quotaBytes = Math.max(1, node.quotaGB * GB);
    const freeBytes = quotaBytes - usedBytes;
    healthy.push({ node, usedBytes, freeBytes });
    if (usedBytes / quotaBytes < 0.98) {
      return node;
    }
  }

  if (healthy.length > 0) {
    healthy.sort((a, b) => b.freeBytes - a.freeBytes);
    return healthy[0].node;
  }

  return nodes[0];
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

/**
 * Aggregates real usage and automatically scales net capacity across all R2 nodes.
 * Adding NODE_2 (10 GB) -> 20 GB net; adding NODE_3 (10 GB) -> 30 GB net, etc.
 */
export function buildNetR2StorageSummary(
  nodeUsages: R2NodeUsageInput[],
  localStats: { localCount?: number; localBytes?: number } = {},
): StorageSummary {
  const localBytes = Math.max(0, Math.round(Number(localStats.localBytes) || 0));
  const localCount = Math.max(0, Math.round(Number(localStats.localCount) || 0));

  const sorted = [...nodeUsages].sort((a, b) => a.index - b.index);
  const nodes: R2NodeSummary[] = sorted.map((n) => {
    const quotaGB = Number.isFinite(n.quotaGB) && n.quotaGB > 0 ? +n.quotaGB.toFixed(2) : DEFAULT_R2_NODE_QUOTA_GB;
    const err = (n.error || '').trim();
    if (err) {
      return {
        id: n.id,
        index: n.index,
        label: n.label,
        bucket: n.bucket,
        status: 'error',
        objectCount: 0,
        usedBytes: 0,
        usedMB: 0,
        usedGB: 0,
        usedLabel: 'Unavailable',
        quotaGB,
        quotaLabel: `${quotaGB} GB`,
        availableBytes: null,
        availableGB: null,
        availableLabel: 'Unavailable',
        usedPct: null,
        error: err,
      };
    }

    const usedBytes = Math.max(0, Math.round(Number(n.usedBytes) || 0));
    const objectCount = Math.max(0, Math.round(Number(n.objectCount) || 0));
    const quotaBytes = quotaGB * GB;
    const availableBytes = Math.max(0, quotaBytes - usedBytes);
    const usedPct = Math.min(100, Math.max(0, +((usedBytes / quotaBytes) * 100).toFixed(1)));

    return {
      id: n.id,
      index: n.index,
      label: n.label,
      bucket: n.bucket,
      status: 'online',
      objectCount,
      usedBytes,
      usedMB: +(usedBytes / MB).toFixed(2),
      usedGB: +(usedBytes / GB).toFixed(2),
      usedLabel: formatStorageSize(usedBytes),
      quotaGB,
      quotaLabel: `${quotaGB} GB`,
      availableBytes,
      availableGB: +(availableBytes / GB).toFixed(2),
      availableLabel: formatStorageSize(availableBytes),
      usedPct,
      error: '',
    };
  });

  const onlineNodes = nodes.filter((n) => n.status === 'online');
  const nodeCount = nodes.length;
  const onlineNodeCount = onlineNodes.length;
  const bucketSummary =
    nodeCount === 1
      ? sorted[0].bucket
      : `${nodeCount} Nodes (${sorted.map((n) => n.label).join(' + ')})`;

  if (onlineNodeCount === 0) {
    const firstError = nodes.find((n) => n.error)?.error || 'All R2 nodes unavailable';
    return {
      provider: 'r2',
      bucket: bucketSummary,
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
      error: firstError,
      nodeCount,
      onlineNodeCount: 0,
      nodes,
    };
  }

  const totalUsedBytes = onlineNodes.reduce((sum, n) => sum + n.usedBytes, 0);
  const totalObjects = onlineNodes.reduce((sum, n) => sum + n.objectCount, 0);
  const totalQuotaGB = +onlineNodes.reduce((sum, n) => sum + n.quotaGB, 0).toFixed(2);
  const totalQuotaBytes = totalQuotaGB * GB;
  const availableBytes = Math.max(0, totalQuotaBytes - totalUsedBytes);
  const usedPct =
    totalQuotaBytes > 0
      ? Math.min(100, Math.max(0, +((totalUsedBytes / totalQuotaBytes) * 100).toFixed(1)))
      : null;

  const quotaLabel =
    onlineNodeCount === 1
      ? `${totalQuotaGB} GB Net`
      : `${totalQuotaGB} GB Net (${onlineNodeCount} Nodes)`;

  return {
    provider: 'r2',
    bucket: bucketSummary,
    objectCount: totalObjects,
    usedBytes: totalUsedBytes,
    usedMB: +(totalUsedBytes / MB).toFixed(2),
    usedGB: +(totalUsedBytes / GB).toFixed(2),
    usedLabel: formatStorageSize(totalUsedBytes),
    quotaGB: totalQuotaGB,
    quotaLabel,
    availableBytes,
    availableGB: +(availableBytes / GB).toFixed(2),
    availableLabel: formatStorageSize(availableBytes),
    usedPct,
    localCount,
    localMB: +(localBytes / MB).toFixed(2),
    isReal: true,
    error: onlineNodeCount < nodeCount ? `${nodeCount - onlineNodeCount} node(s) offline` : '',
    nodeCount,
    onlineNodeCount,
    nodes,
  };
}
