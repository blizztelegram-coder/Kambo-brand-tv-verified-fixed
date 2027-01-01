import path from 'path';

export interface SecurityHeaderOptions {
  isProd: boolean;
  isHttps: boolean;
  isAdminRoute: boolean;
  isApiRoute: boolean;
  isUploadRoute: boolean;
}

export function buildCspHeader(isProd: boolean): string {
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline' https://www.gstatic.com https://apis.google.com https://accounts.google.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.gstatic.com https://apis.google.com https://accounts.google.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net";

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
    "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' blob: https: http:",
    "connect-src 'self' https: wss: http://localhost:* ws://localhost:*",
    "frame-src 'self' https://accounts.google.com https://*.firebaseapp.com https://*.google.com",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join('; ');
}

export function buildSecurityHeaders(opts: SecurityHeaderOptions): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    'X-DNS-Prefetch-Control': 'off',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'X-Permitted-Cross-Domain-Policies': 'none',
  };

  if (opts.isHttps || opts.isProd) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  if (opts.isUploadRoute) {
    headers['Content-Security-Policy'] = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'none'; script-src 'none'";
  } else if (!opts.isApiRoute) {
    headers['Content-Security-Policy'] = buildCspHeader(opts.isProd);
  }

  if (opts.isAdminRoute || opts.isApiRoute) {
    headers['X-Robots-Tag'] = 'noindex, nofollow, noarchive';
  }

  if (opts.isApiRoute) {
    headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, private';
    headers['Pragma'] = 'no-cache';
    headers['Expires'] = '0';
  }

  return headers;
}

export function buildAllowedOrigins(env: Record<string, string | undefined>): Set<string> {
  const allowed = new Set<string>();
  const rawSources: string[] = [];

  for (const key of ['APP_URL', 'USER_APP_URL', 'ADMIN_APP_URL', 'RENDER_EXTERNAL_URL']) {
    const val = env[key];
    if (val && val.trim()) rawSources.push(val.trim());
  }

  const extra = env.ALLOWED_ORIGINS;
  if (extra && extra.trim()) {
    for (const part of extra.split(/[,;\s]+/)) {
      if (part.trim()) rawSources.push(part.trim());
    }
  }

  for (const raw of rawSources) {
    if (/^MY_APP_URL$/i.test(raw)) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        allowed.add(parsed.origin.toLowerCase());
      }
    } catch {
      // ignore invalid entries
    }
  }

  return allowed;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  allowedOrigins: Set<string>,
  requestHost: string | undefined,
): boolean {
  if (!originHeader) return true; // non-browser or same-origin navigation without Origin header
  let parsed: URL;
  try {
    parsed = new URL(originHeader.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

  const originLower = parsed.origin.toLowerCase();
  if (allowedOrigins.has(originLower)) return true;

  if (requestHost) {
    const cleanHost = requestHost.trim().toLowerCase();
    if (parsed.host.toLowerCase() === cleanHost) return true;
  }

  return false;
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === 'metadata.google.internal' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
    return true;
  }

  return false;
}

export function isValidPublicHttpUrl(raw: string, requireHttps: boolean = true): boolean {
  if (!raw || typeof raw !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return false;
  }
  if (requireHttps ? parsed.protocol !== 'https:' : (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')) {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (isPrivateOrLocalHost(parsed.hostname)) return false;
  return true;
}

export interface JwtClaimInput {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  iat?: unknown;
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
}

export interface VerifiedJwtClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export function verifyFirebaseTokenClaims(
  payload: JwtClaimInput,
  projectId: string,
  nowSec: number,
  options: { requireVerifiedEmail?: boolean } = {},
): VerifiedJwtClaims | null {
  if (!payload || typeof payload !== 'object' || !projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (payload.aud !== projectId) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) return null;
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + 300) return null;

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  if (options.requireVerifiedEmail && (!email || !emailVerified)) return null;

  const rawName = typeof payload.name === 'string' ? payload.name.trim() : '';
  const name = (rawName || (email ? email.split('@')[0] : '') || 'Viewer').slice(0, 80);
  return { uid: payload.sub, email, emailVerified, name };
}

export function createRateLimiter(options: { windowMs: number; max: number; maxKeys?: number }) {
  const { windowMs, max, maxKeys = 5000 } = options;
  const buckets = new Map<string, number[]>();

  function prune(now: number) {
    if (buckets.size < maxKeys) return;
    for (const [k, list] of buckets.entries()) {
      const alive = list.filter((t) => now - t < windowMs);
      if (alive.length === 0) {
        buckets.delete(k);
      } else {
        buckets.set(k, alive);
      }
    }
    if (buckets.size >= maxKeys) {
      const firstKey = buckets.keys().next().value;
      if (firstKey !== undefined) buckets.delete(firstKey);
    }
  }

  return {
    allow(key: string, now: number = Date.now()): boolean {
      const safeKey = String(key || 'unknown').slice(0, 200);
      prune(now);
      const list = (buckets.get(safeKey) || []).filter((t) => now - t < windowMs);
      if (list.length >= max) {
        buckets.set(safeKey, list);
        return false;
      }
      list.push(now);
      buckets.set(safeKey, list);
      return true;
    },
    sweep(now: number = Date.now()): void {
      for (const [k, list] of buckets.entries()) {
        const alive = list.filter((t) => now - t < windowMs);
        if (alive.length === 0) buckets.delete(k);
        else buckets.set(k, alive);
      }
    },
    size(): number {
      return buckets.size;
    },
  };
}

export function isSafeId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(raw) && !raw.includes('..');
}

export function sanitizeUploadExt(
  rawFilename: string,
  contentType: string,
  allowedExts: Set<string>,
): string {
  const baseName = path.basename(String(rawFilename || 'file').replace(/\\/g, '/'));
  let ext = path.extname(baseName).toLowerCase();
  if (!ext || !allowedExts.has(ext)) {
    const ct = String(contentType || '').toLowerCase();
    if (ct.includes('image/png')) ext = '.png';
    else if (ct.includes('image/webp')) ext = '.webp';
    else if (ct.includes('image/gif')) ext = '.gif';
    else if (ct.includes('image/avif')) ext = '.avif';
    else if (ct.includes('image/jpeg') || ct.includes('image/jpg')) ext = '.jpg';
    else if (ct.includes('video/webm')) ext = '.webm';
    else if (ct.includes('video/quicktime')) ext = '.mov';
    else if (ct.includes('video/x-matroska')) ext = '.mkv';
    else if (ct.includes('text/vtt')) ext = '.vtt';
    else if (ct.includes('video/mp4')) ext = '.mp4';
    else if (!allowedExts.has(ext)) ext = '';
  }
  return allowedExts.has(ext) ? ext : '';
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function hasDangerousKeys(input: unknown, depth: number = 0): boolean {
  if (depth > 8 || input === null || typeof input !== 'object') return false;
  if (Array.isArray(input)) {
    for (const item of input) {
      if (hasDangerousKeys(item, depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(input as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) return true;
    if (hasDangerousKeys((input as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

export function isSafePublicIpAddress(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return false;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    return !isPrivateOrLocalHost(mapped);
  }
  return !isPrivateOrLocalHost(ip);
}

const ALLOWED_DOWNLOAD_EXACT_MIMES = new Set([
  'application/octet-stream',
  'binary/octet-stream',
  'application/mp4',
  'application/x-matroska',
]);

export function isAllowedDownloadContentType(rawContentType: string): boolean {
  const base = String(rawContentType || '').split(';')[0].trim().toLowerCase();
  if (!base) return false;
  if (base.startsWith('video/') || base.startsWith('audio/')) return true;
  return ALLOWED_DOWNLOAD_EXACT_MIMES.has(base);
}

export function sanitizeContentDispositionFilename(raw: string): string {
  const cleaned = String(raw || 'video.mp4')
    .replace(/[\r\n"\\\/]+/g, ' ')
    .trim()
    .replace(/\.{2,}/g, '-')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  if (!cleaned) return 'video.mp4';
  if (!/\.(mp4|webm|mov|m4v|mkv)$/i.test(cleaned)) {
    return `${cleaned}.mp4`;
  }
  return cleaned;
}

