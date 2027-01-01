import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePlaybackAccess,
  getEffectiveDuration,
  clampPreviewTime,
  isPreviewExceeded,
  normalizeVolumeLevel,
  readCurrentDeviceVolume,
  computeDownloadProgress,
  sanitizeDownloadFilename,
} from '../src/playbackGuards.ts';

test('computePlaybackAccess blocks download and shows Buy Now for unpaid paid videos', () => {
  const access = computePlaybackAccess({
    price: 2000,
    role: 'user',
    hasActiveSub: false,
    isMovieBought: false,
    previewSeconds: 15,
    defaultPreviewSeconds: 10,
  });

  assert.equal(access.isPaid, true);
  assert.equal(access.unlocked, false);
  assert.equal(access.previewSec, 15);
  assert.equal(access.canDownload, false);
  assert.equal(access.showBuyButton, true);
});

test('computePlaybackAccess unlocks download and hides Buy Now when bought, subscribed, or free', () => {
  const bought = computePlaybackAccess({ price: 2000, isMovieBought: true });
  assert.equal(bought.unlocked, true);
  assert.equal(bought.canDownload, true);
  assert.equal(bought.showBuyButton, false);

  const sub = computePlaybackAccess({ price: 2000, hasActiveSub: true });
  assert.equal(sub.unlocked, true);
  assert.equal(sub.canDownload, true);
  assert.equal(sub.showBuyButton, false);

  const free = computePlaybackAccess({ price: 0, premium: false });
  assert.equal(free.isPaid, false);
  assert.equal(free.unlocked, true);
  assert.equal(free.canDownload, true);
  assert.equal(free.showBuyButton, false);
});

test('getEffectiveDuration displays previewSec instead of full video length when unpaid', () => {
  assert.equal(getEffectiveDuration(5400, false, 120), 120);
  assert.equal(getEffectiveDuration(30, false, 120), 30);
  assert.equal(getEffectiveDuration(0, false, 15), 15);
  assert.equal(getEffectiveDuration(5400, true, 120), 5400);
});

test('clampPreviewTime prevents unpaid users from skipping past admin preview duration', () => {
  assert.equal(clampPreviewTime(300, 5400, false, 45), 45);
  assert.equal(clampPreviewTime(20, 5400, false, 45), 20);
  assert.equal(clampPreviewTime(-5, 5400, false, 45), 0);
  assert.equal(clampPreviewTime(300, 5400, true, 45), 300);
  assert.equal(isPreviewExceeded(44.96, false, 45), true);
  assert.equal(isPreviewExceeded(40, false, 45), false);
  assert.equal(isPreviewExceeded(999, true, 45), false);
});

test('normalizeVolumeLevel and readCurrentDeviceVolume sync accurately with real device/player levels', () => {
  assert.equal(normalizeVolumeLevel(0.45, { unit: 'auto' }), 45);
  assert.equal(normalizeVolumeLevel(72, { unit: 'auto' }), 72);
  assert.equal(normalizeVolumeLevel(0.8, { unit: 'ratio', muted: true }), 0);
  assert.equal(normalizeVolumeLevel(150, { unit: 'percent' }), 100);
  assert.equal(normalizeVolumeLevel(-10, { unit: 'percent' }), 0);

  assert.deepEqual(
    readCurrentDeviceVolume({ androidLevel: 38, videoVolume: 0.9, videoMuted: false }),
    { level: 38, source: 'android' },
  );
  assert.deepEqual(
    readCurrentDeviceVolume({ androidLevel: 0.65, videoVolume: 1 }),
    { level: 65, source: 'android' },
  );
  assert.deepEqual(
    readCurrentDeviceVolume({ castLevel: 0.52, videoVolume: 1 }),
    { level: 52, source: 'cast' },
  );
  assert.deepEqual(
    readCurrentDeviceVolume({ videoVolume: 0.34, videoMuted: false }),
    { level: 34, source: 'video' },
  );
  assert.deepEqual(
    readCurrentDeviceVolume({ videoVolume: 0.8, videoMuted: true }),
    { level: 0, source: 'video' },
  );
});

test('computeDownloadProgress and sanitizeDownloadFilename handle known and unknown sizes safely', () => {
  assert.deepEqual(computeDownloadProgress(500, 1000), {
    percent: 50,
    label: '50%',
    indeterminate: false,
  });
  assert.deepEqual(computeDownloadProgress(1200, 1000), {
    percent: 100,
    label: '100%',
    indeterminate: false,
  });
  const unknown = computeDownloadProgress(2 * 1024 * 1024, 0);
  assert.equal(unknown.percent, null);
  assert.equal(unknown.indeterminate, true);
  assert.equal(unknown.label, '2.0 MB');

  assert.equal(
    sanitizeDownloadFilename('My Movie: 2027!', 'https://cdn.example.com/v/movie.webm?token=123'),
    'My-Movie-2027.webm',
  );
  assert.equal(
    sanitizeDownloadFilename('Hero Film', 'https://cdn.example.com/file.php?id=9'),
    'Hero-Film.mp4',
  );
});
