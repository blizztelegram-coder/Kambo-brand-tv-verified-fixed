export interface PlaybackAccessInput {
  price?: number | string | null;
  premium?: boolean;
  role?: string | null;
  hasActiveSub?: boolean;
  isMovieBought?: boolean;
  previewSeconds?: number | string | null;
  defaultPreviewSeconds?: number | string | null;
}

export interface PlaybackAccess {
  vidPrice: number;
  isPaid: boolean;
  unlocked: boolean;
  previewSec: number;
  canDownload: boolean;
  showBuyButton: boolean;
}

function clampSeconds(raw: number | string | null | undefined, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(1, Math.min(3600, Math.round(num)));
}

export function computePlaybackAccess(input: PlaybackAccessInput): PlaybackAccess {
  const rawPrice = Number(input.price);
  const vidPrice =
    Number.isFinite(rawPrice) && rawPrice > 0
      ? Math.round(rawPrice)
      : input.price === undefined && input.premium
        ? 2000
        : 0;
  const isPaid = vidPrice > 0;
  const hasFullAccess = input.role === 'full_access' || input.role === 'admin';
  const unlocked = !isPaid || hasFullAccess || !!input.hasActiveSub || !!input.isMovieBought;
  const globalPreview = clampSeconds(input.defaultPreviewSeconds, 10);
  const previewSec = Number(input.previewSeconds) > 0 ? clampSeconds(input.previewSeconds, globalPreview) : globalPreview;

  return {
    vidPrice,
    isPaid,
    unlocked,
    previewSec,
    // Even if a user saves a paid item to their Library, downloading is blocked until paid/unlocked.
    canDownload: unlocked,
    showBuyButton: isPaid && !unlocked,
  };
}

/**
 * Returns the maximum playable duration visible on the progress bar / clock.
 * For unpaid previews, duration stops strictly at the admin-configured previewSec
 * (or the real video duration if shorter).
 */
export function getEffectiveDuration(realDuration: number, unlocked: boolean, previewSec: number): number {
  const safeReal = Number.isFinite(realDuration) && realDuration > 0 ? realDuration : 0;
  const safePreview = Math.max(1, Math.round(Number(previewSec) || 10));
  if (unlocked) return safeReal;
  return safeReal > 0 ? Math.min(safePreview, safeReal) : safePreview;
}

/**
 * Hard-clamps any seek target or currentTime so unpaid users can never skip
 * past the admin-configured preview duration.
 */
export function clampPreviewTime(targetSec: number, realDuration: number, unlocked: boolean, previewSec: number): number {
  const safeTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
  const limit = getEffectiveDuration(realDuration, unlocked, previewSec);
  if (limit <= 0) return unlocked ? safeTarget : Math.min(safeTarget, Math.max(1, previewSec));
  return Math.min(safeTarget, limit);
}

export function isPreviewExceeded(currentTime: number, unlocked: boolean, previewSec: number): boolean {
  if (unlocked) return false;
  const safeCurrent = Number.isFinite(currentTime) ? currentTime : 0;
  const safePreview = Math.max(1, Math.round(Number(previewSec) || 10));
  return safeCurrent >= safePreview - 0.05;
}

export interface DeviceVolumeInput {
  androidLevel?: number | string | null;
  castLevel?: number | string | null;
  castMuted?: boolean;
  videoVolume?: number | null;
  videoMuted?: boolean;
  fallback?: number;
}

/**
 * Normalizes a volume reading into an integer percentage (0..100).
 * Supports both 0..1 fractional ratios (HTML5 video / Cast / normalized Android)
 * and 0..100 integer percentages (Android AudioManager bridge).
 */
export function normalizeVolumeLevel(
  raw: number | string | null | undefined,
  options: { unit?: 'auto' | 'ratio' | 'percent'; muted?: boolean } = {},
): number | null {
  if (options.muted) return 0;
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const unit = options.unit || 'auto';
  const pct =
    unit === 'ratio'
      ? num * 100
      : unit === 'percent'
        ? num
        : num > 0 && num <= 1
          ? num * 100
          : num;
  return Math.round(Math.max(0, Math.min(100, pct)));
}

/**
 * Reads the real current volume level from the highest-priority active source:
 * 1. Android hardware/device media volume bridge (when present)
 * 2. Active Google Cast session volume
 * 3. Live HTML5 <video> volume/muted state
 * 4. Fallback level
 */
export function readCurrentDeviceVolume(input: DeviceVolumeInput): {
  level: number;
  source: 'android' | 'cast' | 'video' | 'fallback';
} {
  const android = normalizeVolumeLevel(input.androidLevel, { unit: 'auto' });
  if (android !== null) return { level: android, source: 'android' };

  if (input.castMuted) return { level: 0, source: 'cast' };
  const cast = normalizeVolumeLevel(input.castLevel, { unit: 'ratio' });
  if (cast !== null) return { level: cast, source: 'cast' };

  if (typeof input.videoMuted === 'boolean' && input.videoMuted) {
    return { level: 0, source: 'video' };
  }
  const vid = normalizeVolumeLevel(input.videoVolume, { unit: 'ratio' });
  if (vid !== null) return { level: vid, source: 'video' };

  const fb = normalizeVolumeLevel(input.fallback, { unit: 'percent' });
  return { level: fb !== null ? fb : 100, source: 'fallback' };
}

export interface DownloadProgressState {
  percent: number | null;
  label: string;
  indeterminate: boolean;
}

export function computeDownloadProgress(receivedBytes: number, totalBytes: number): DownloadProgressState {
  const safeReceived = Number.isFinite(receivedBytes) && receivedBytes > 0 ? receivedBytes : 0;
  const safeTotal = Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0;

  if (safeTotal > 0) {
    const pct = Math.max(0, Math.min(100, Math.round((safeReceived / safeTotal) * 100)));
    return {
      percent: pct,
      label: `${pct}%`,
      indeterminate: false,
    };
  }

  const mb = safeReceived / (1024 * 1024);
  const label = mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(safeReceived / 1024))} KB`;
  return {
    percent: null,
    label: safeReceived > 0 ? label : '0%',
    indeterminate: true,
  };
}

const SAFE_DOWNLOAD_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv']);

export function sanitizeDownloadFilename(title: string, srcUrl: string): string {
  const base = String(title || 'video')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'video';

  let ext = '.mp4';
  try {
    const cleanPath = String(srcUrl || '').split('?')[0].split('#')[0];
    const dot = cleanPath.lastIndexOf('.');
    if (dot >= 0) {
      const candidate = cleanPath.slice(dot).toLowerCase();
      if (SAFE_DOWNLOAD_EXTS.has(candidate)) ext = candidate;
    }
  } catch {
    ext = '.mp4';
  }

  return base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
}

