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
