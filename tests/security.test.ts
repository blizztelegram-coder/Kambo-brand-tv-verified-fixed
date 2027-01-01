import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAllowedOrigins,
  buildSecurityHeaders,
  createRateLimiter,
  hasDangerousKeys,
  isAllowedDownloadContentType,
  isAllowedRequestOrigin,
  isSafeId,
  isSafePublicIpAddress,
  isValidPublicHttpUrl,
  sanitizeContentDispositionFilename,
  sanitizeUploadExt,
  verifyFirebaseTokenClaims,
} from '../src/security.ts';

test('buildSecurityHeaders applies strict headers and sandbox CSP for uploads', () => {
  const apiHeaders = buildSecurityHeaders({
    isProd: true,
    isHttps: true,
    isAdminRoute: true,
    isApiRoute: true,
    isUploadRoute: false,
  });
  assert.equal(apiHeaders['X-Content-Type-Options'], 'nosniff');
  assert.equal(apiHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(apiHeaders['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
  assert.match(apiHeaders['Strict-Transport-Security'], /max-age=31536000/);
  assert.equal(apiHeaders['X-Robots-Tag'], 'noindex, nofollow, noarchive');
  assert.match(apiHeaders['Cache-Control'], /no-store/);
  assert.equal(apiHeaders['X-Frame-Options'], undefined);

  const uploadHeaders = buildSecurityHeaders({
    isProd: true,
    isHttps: true,
    isAdminRoute: false,
    isApiRoute: false,
    isUploadRoute: true,
  });
  assert.match(uploadHeaders['Content-Security-Policy'], /sandbox/);
  assert.match(uploadHeaders['Content-Security-Policy'], /script-src 'none'/);
});

test('buildAllowedOrigins and isAllowedRequestOrigin reject untrusted cross-origin callers', () => {
  const allowed = buildAllowedOrigins({
    APP_URL: 'https://kambo-brand-tv.onrender.com',
    ADMIN_APP_URL: 'https://kambo-brand-admin.onrender.com',
    ALLOWED_ORIGINS: 'https://app.kambobrand.tv, invalid-url',
  });
  assert.equal(isAllowedRequestOrigin('https://kambo-brand-tv.onrender.com', allowed, 'other.host'), true);
  assert.equal(isAllowedRequestOrigin('https://kambo-brand-admin.onrender.com', allowed, 'other.host'), true);
  assert.equal(isAllowedRequestOrigin('https://same.example.com', allowed, 'same.example.com'), true);
  assert.equal(isAllowedRequestOrigin('https://evil.attacker.com', allowed, 'kambo-brand-tv.onrender.com'), false);
  assert.equal(isAllowedRequestOrigin('javascript:alert(1)', allowed, 'kambo-brand-tv.onrender.com'), false);
});

test('isValidPublicHttpUrl blocks localhost, private IPs, metadata endpoints, and credentials', () => {
  assert.equal(isValidPublicHttpUrl('https://harakapay.net/api/v1/collect', true), true);
  assert.equal(isValidPublicHttpUrl('http://harakapay.net/api/v1/collect', true), false);
  assert.equal(isValidPublicHttpUrl('https://169.254.169.254/latest/meta-data/', true), false);
  assert.equal(isValidPublicHttpUrl('https://127.0.0.1:8080/internal', true), false);
  assert.equal(isValidPublicHttpUrl('https://10.0.0.5/secret', true), false);
  assert.equal(isValidPublicHttpUrl('https://192.168.1.1/admin', true), false);
  assert.equal(isValidPublicHttpUrl('https://user:pass@example.com/api', true), false);
  assert.equal(isValidPublicHttpUrl('https://localhost/api', true), false);
});

test('verifyFirebaseTokenClaims enforces iss, aud, exp, iat, and email_verified for admin', () => {
  const now = 1_700_000_000;
  const validPayload = {
    iss: 'https://securetoken.google.com/my-proj',
    aud: 'my-proj',
    sub: 'uid-123',
    iat: now - 60,
    exp: now + 3600,
    email: 'kambobrandtv@gmail.com',
    email_verified: true,
    name: 'Kambo Admin',
  };

  const ok = verifyFirebaseTokenClaims(validPayload, 'my-proj', now, { requireVerifiedEmail: true });
  assert.equal(ok?.email, 'kambobrandtv@gmail.com');
  assert.equal(ok?.emailVerified, true);

  assert.equal(
    verifyFirebaseTokenClaims({ ...validPayload, email_verified: false }, 'my-proj', now, { requireVerifiedEmail: true }),
    null,
  );
  assert.equal(
    verifyFirebaseTokenClaims({ ...validPayload, aud: 'other-proj' }, 'my-proj', now, { requireVerifiedEmail: true }),
    null,
  );
  assert.equal(
    verifyFirebaseTokenClaims({ ...validPayload, exp: now - 1 }, 'my-proj', now, { requireVerifiedEmail: true }),
    null,
  );
  assert.equal(
    verifyFirebaseTokenClaims({ ...validPayload, iss: 'https://evil.example.com/my-proj' }, 'my-proj', now, { requireVerifiedEmail: true }),
    null,
  );
});

test('createRateLimiter enforces max requests per window and resets after expiry', () => {
  const limiter = createRateLimiter({ windowMs: 1000, max: 2, maxKeys: 10 });
  assert.equal(limiter.allow('ip-1', 100), true);
  assert.equal(limiter.allow('ip-1', 200), true);
  assert.equal(limiter.allow('ip-1', 300), false);
  assert.equal(limiter.allow('ip-2', 300), true);
  assert.equal(limiter.allow('ip-1', 1200), true);
});

test('sanitizeUploadExt blocks traversal and disallowed script extensions', () => {
  const allowed = new Set(['.mp4', '.png', '.jpg', '.vtt']);
  assert.equal(sanitizeUploadExt('../../evil/movie.mp4', 'application/octet-stream', allowed), '.mp4');
  assert.equal(sanitizeUploadExt('shell.html', 'text/html', allowed), '');
  assert.equal(sanitizeUploadExt('xss.svg', 'image/svg+xml', allowed), '');
  assert.equal(sanitizeUploadExt('poster', 'image/png', allowed), '.png');
});

test('isSafeId and hasDangerousKeys reject traversal and prototype pollution payloads', () => {
  assert.equal(isSafeId('v-1a2b3c4d'), true);
  assert.equal(isSafeId('../secret'), false);
  assert.equal(isSafeId('id/with/slash'), false);
  assert.equal(hasDangerousKeys(JSON.parse('{"__proto__":{"admin":true}}')), true);
  assert.equal(hasDangerousKeys({ safe: { nested: 'ok' } }), false);
});

test('download safety helpers validate public IPs, media MIME types, and safe attachment filenames', () => {
  assert.equal(isSafePublicIpAddress('104.18.21.10'), true);
  assert.equal(isSafePublicIpAddress('127.0.0.1'), false);
  assert.equal(isSafePublicIpAddress('::ffff:127.0.0.1'), false);
  assert.equal(isSafePublicIpAddress('::ffff:169.254.169.254'), false);
  assert.equal(isSafePublicIpAddress('10.20.30.40'), false);

  assert.equal(isAllowedDownloadContentType('video/mp4; codecs="avc1"'), true);
  assert.equal(isAllowedDownloadContentType('application/octet-stream'), true);
  assert.equal(isAllowedDownloadContentType('text/html; charset=utf-8'), false);
  assert.equal(isAllowedDownloadContentType('application/json'), false);
  assert.equal(isAllowedDownloadContentType('image/svg+xml'), false);

  assert.equal(sanitizeContentDispositionFilename('Avengers Dooms Day'), 'Avengers-Dooms-Day.mp4');
  assert.equal(sanitizeContentDispositionFilename('bad\r\n"name/../../clip.webm'), 'bad-name-clip.webm');
  assert.equal(sanitizeContentDispositionFilename(''), 'video.mp4');
});
