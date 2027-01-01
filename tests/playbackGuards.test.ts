import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePlaybackAccess,
  getEffectiveDuration,
  clampPreviewTime,
  isPreviewExceeded,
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
