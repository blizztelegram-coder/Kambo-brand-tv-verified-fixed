export const KEEP_ALIVE_INTERVAL_MS = 60 * 1000; // 1 minute
export const KEEP_ALIVE_MIN_COOLDOWN_MS = 30 * 1000; // avoid duplicate rapid pings across tabs/events
export const KEEP_ALIVE_REQUEST_TIMEOUT_MS = 10 * 1000;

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

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]'
  ) {
    return null;
  }

  const cleanPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/api\/health$/i, '');

  return `${parsed.origin}${cleanPath}/api/health`;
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
