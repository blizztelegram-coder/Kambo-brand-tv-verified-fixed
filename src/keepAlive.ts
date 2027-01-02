export const KEEP_ALIVE_INTERVAL_MS = 60 * 1000; // 1 minute
export const KEEP_ALIVE_MIN_COOLDOWN_MS = 30 * 1000; // avoid duplicate rapid pings across tabs/events
export const KEEP_ALIVE_REQUEST_TIMEOUT_MS = 10 * 1000;
export const KEEP_ALIVE_MAX_URLS = 20;
export const KEEP_ALIVE_MAX_RESPONSE_BYTES = 8 * 1024; // cap reads to protect memory
export const CRONJOB_SAFE_MAX_BYTES = 60 * 1024; // cron-job.org rejects oversized HTML bodies
export const DEFAULT_KEEP_ALIVE_INTERVAL_MINUTES = 5;

export type KeepAliveMethod = 'HEAD' | 'GET';

export interface KeepAliveConfig {
  urls: string[];
  intervalMinutes: number;
  method: KeepAliveMethod;
  updatedAt: string;
  cronJobsByUrl: Record<string, number>;
}

export interface CronJobSchedule {
  timezone: string;
  expiresAt: number;
  hours: number[];
  mdays: number[];
  minutes: number[];
  months: number[];
  wdays: number[];
}

export function isPrivateIpAddress(ip: string): boolean {
  const raw = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const mappedV4 = raw.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  const candidate = mappedV4 ? mappedV4[1] : raw;

  const v4 = candidate.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = v4.slice(1).map((n) => Number(n));
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && octets[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  // IPv6 checks
  if (candidate.includes(':')) {
    if (candidate === '::' || candidate === '::1') return true;
    if (candidate.startsWith('fc') || candidate.startsWith('fd')) return true; // ULA fc00::/7
    if (
      candidate.startsWith('fe8') ||
      candidate.startsWith('fe9') ||
      candidate.startsWith('fea') ||
      candidate.startsWith('feb')
    ) {
      return true; // link-local fe80::/10
    }
    if (candidate.startsWith('ff')) return true; // multicast
    if (candidate.startsWith('::ffff:')) return true; // non-standard mapped form
    return false;
  }

  return false;
}

export function isBlockedKeepAliveHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // Block integer/hex/octal single-token IP obfuscations like 2130706433 or 0x7f000001
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;

  if (isPrivateIpAddress(host)) return true;

  return false;
}

export function buildHealthPingUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || /^MY_APP_URL$/i.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (isBlockedKeepAliveHost(parsed.hostname)) {
    return null;
  }

  const cleanPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/(?:api\/health|ping)$/i, '');

  return `${parsed.origin}${cleanPath}/api/health`;
}

export function normalizeKeepAliveIntervalMinutes(raw: unknown): number {
  const allowed = [1, 5, 10, 12, 15, 30];
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_KEEP_ALIVE_INTERVAL_MINUTES;
  const rounded = Math.round(n);
  if (allowed.includes(rounded)) return rounded;
  if (rounded <= 1) return 1;
  if (rounded >= 30) return 30;
  // Pick nearest allowed interval
  return allowed.reduce((best, cur) => (Math.abs(cur - rounded) < Math.abs(best - rounded) ? cur : best), DEFAULT_KEEP_ALIVE_INTERVAL_MINUTES);
}

export function normalizeKeepAliveMethod(raw: unknown): KeepAliveMethod {
  return String(raw || '').trim().toUpperCase() === 'GET' ? 'GET' : 'HEAD';
}

export function parseKeepAliveUrlList(input: string | string[]): {
  urls: string[];
  rejected: string[];
} {
  const parts = Array.isArray(input)
    ? input.flatMap((line) => String(line || '').split(/[\r\n,;\s]+/))
    : String(input || '').split(/[\r\n,;\s]+/);

  const seen = new Set<string>();
  const urls: string[] = [];
  const rejected: string[] = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const normalized = buildHealthPingUrl(trimmed);
    if (!normalized) {
      rejected.push(trimmed.slice(0, 120));
      continue;
    }
    if (!seen.has(normalized)) {
      if (urls.length >= KEEP_ALIVE_MAX_URLS) {
        rejected.push(trimmed.slice(0, 120));
        continue;
      }
      seen.add(normalized);
      urls.push(normalized);
    }
  }

  return { urls, rejected };
}

export function parseKeepAliveTargets(env: Record<string, string | undefined>): string[] {
  const rawList: string[] = [];

  for (const key of ['RENDER_EXTERNAL_URL', 'APP_URL', 'USER_APP_URL', 'ADMIN_APP_URL']) {
    const val = env[key];
    if (val && val.trim()) {
      rawList.push(val.trim());
    }
  }

  const extra = env.KEEP_ALIVE_URLS;
  if (extra && extra.trim()) {
    for (const part of extra.split(/[,;\s]+/)) {
      if (part.trim()) rawList.push(part.trim());
    }
  }

  const seen = new Set<string>();
  const targets: string[] = [];

  for (const raw of rawList) {
    const url = buildHealthPingUrl(raw);
    if (url && !seen.has(url)) {
      seen.add(url);
      targets.push(url);
    }
  }

  return targets;
}

export function shouldTriggerPing(
  lastPingAtMs: number,
  nowMs: number,
  minCooldownMs: number = KEEP_ALIVE_MIN_COOLDOWN_MS,
): boolean {
  if (!Number.isFinite(lastPingAtMs) || lastPingAtMs <= 0) return true;
  if (nowMs < lastPingAtMs) return true; // clock skew guard
  return nowMs - lastPingAtMs >= minCooldownMs;
}

export function getCronJobRequestMethod(method: KeepAliveMethod): number {
  // cron-job.org RequestMethod enum: 0 = GET, 3 = HEAD
  return method === 'GET' ? 0 : 3;
}

export function buildCronJobSchedule(
  intervalMinutes: number,
  timezone: string = 'UTC',
): CronJobSchedule {
  const safeInterval = normalizeKeepAliveIntervalMinutes(intervalMinutes);
  let minutes: number[];
  if (safeInterval === 1) {
    minutes = [-1];
  } else {
    minutes = [];
    for (let m = 0; m < 60; m += safeInterval) {
      minutes.push(m);
    }
  }

  return {
    timezone,
    expiresAt: 0,
    hours: [-1],
    mdays: [-1],
    minutes,
    months: [-1],
    wdays: [-1],
  };
}

export function buildCronJobPayload(
  url: string,
  opts?: {
    title?: string;
    intervalMinutes?: number;
    method?: KeepAliveMethod;
    timezone?: string;
  },
): {
  title: string;
  url: string;
  enabled: boolean;
  saveResponses: boolean;
  requestMethod: number;
  requestTimeout: number;
  redirectSuccess: boolean;
  schedule: CronJobSchedule;
} {
  const parsed = new URL(url);
  const title = (opts?.title || `Kambo Wake: ${parsed.hostname}`).slice(0, 120);
  const method = normalizeKeepAliveMethod(opts?.method);
  const intervalMinutes = normalizeKeepAliveIntervalMinutes(opts?.intervalMinutes);
  return {
    title,
    url,
    enabled: true,
    saveResponses: false,
    requestMethod: getCronJobRequestMethod(method),
    requestTimeout: 15,
    redirectSuccess: true,
    schedule: buildCronJobSchedule(intervalMinutes, opts?.timezone || 'UTC'),
  };
}

export function formatCronJobStatus(statusCode: number): string {
  switch (statusCode) {
    case 0:
      return 'Pending';
    case 1:
      return 'OK';
    case 2:
      return 'DNS Error';
    case 3:
      return 'Connect Error';
    case 4:
      return 'HTTP Error';
    case 5:
      return 'Timeout';
    case 6:
      return 'Response Too Big';
    case 7:
      return 'Invalid URL';
    case 8:
      return 'Internal Error';
    default:
      return 'Failed';
  }
}

export function getOriginKey(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const cleanPath = parsed.pathname
      .replace(/\/+$/, '')
      .replace(/\/(?:api\/health|ping)$/i, '');
    return `${parsed.origin}${cleanPath}`.toLowerCase();
  } catch {
    return null;
  }
}
