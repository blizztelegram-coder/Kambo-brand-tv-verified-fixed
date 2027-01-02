import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTzPhone,
  detectTzNetwork,
  isHarakaPaidStatus,
  isHarakaFailedStatus,
  normalizeHarakaOrderStatus,
  resolveNextTransactionStatus,
  verifyPaymentAmountMatch,
  extractHarakaGatewayPayload,
  extractHarakaGatewayRef,
  extractHarakaWebhookRefs,
} from '../src/harakaPayHelpers.ts';

test('normalizeTzPhone handles local, 255, formatted, and 9-digit TZ numbers', () => {
  assert.equal(normalizeTzPhone('0754123456'), '255754123456');
  assert.equal(normalizeTzPhone('+255 712 345 678'), '255712345678');
  assert.equal(normalizeTzPhone('784112233'), '255784112233');
  assert.equal(normalizeTzPhone('0611998877'), '255611998877');
  assert.equal(normalizeTzPhone('0621998877'), '255621998877');
  assert.equal(normalizeTzPhone('12345'), '');
  assert.equal(normalizeTzPhone('0512345678'), '');
});

test('detectTzNetwork identifies Vodacom, Mixx/Tigo, Airtel, and HaloPesa prefixes (including 061)', () => {
  assert.equal(detectTzNetwork('255754123456'), 'M-Pesa');
  assert.equal(detectTzNetwork('255712345678'), 'Mixx by Yas (Tigo)');
  assert.equal(detectTzNetwork('255655123456'), 'Mixx by Yas (Tigo)');
  assert.equal(detectTzNetwork('255784112233'), 'Airtel Money');
  assert.equal(detectTzNetwork('255611998877'), 'HaloPesa');
  assert.equal(detectTzNetwork('255621998877'), 'HaloPesa');
});

test('HarakaPay status helpers distinguish paid vs failed states', () => {
  assert.equal(isHarakaPaidStatus('COMPLETED'), true);
  assert.equal(isHarakaPaidStatus('paid'), true);
  assert.equal(isHarakaPaidStatus('pending'), false);
  assert.equal(isHarakaFailedStatus('failed'), true);
  assert.equal(isHarakaFailedStatus('CANCELLED'), true);
  assert.equal(isHarakaFailedStatus('completed'), false);
  assert.equal(normalizeHarakaOrderStatus('paid'), 'completed');
  assert.equal(normalizeHarakaOrderStatus('cancelled'), 'failed');
  assert.equal(normalizeHarakaOrderStatus('processing'), 'pending');
});

test('resolveNextTransactionStatus never downgrades a completed transaction', () => {
  assert.equal(resolveNextTransactionStatus('pending', 'paid'), 'completed');
  assert.equal(resolveNextTransactionStatus('pending', 'failed'), 'failed');
  assert.equal(resolveNextTransactionStatus('completed', 'failed'), 'completed');
  assert.equal(resolveNextTransactionStatus('completed', 'pending'), 'completed');
  assert.equal(resolveNextTransactionStatus('failed', 'completed'), 'completed');
});

test('verifyPaymentAmountMatch rejects underpayment and currency mismatch while tolerating omitted fields', () => {
  assert.deepEqual(verifyPaymentAmountMatch(5000, 'TZS', '5000', 'TZS'), { ok: true });
  assert.deepEqual(verifyPaymentAmountMatch(5000, 'TZS', 5000, 'tzs'), { ok: true });
  assert.deepEqual(verifyPaymentAmountMatch(5000, 'TZS', '5,500', 'TZS'), { ok: true });
  assert.deepEqual(verifyPaymentAmountMatch(5000, 'TZS', undefined, undefined), { ok: true });
  assert.equal(verifyPaymentAmountMatch(5000, 'TZS', '100', 'TZS').ok, false);
  assert.equal(verifyPaymentAmountMatch(5000, 'TZS', '5000', 'USD').ok, false);
  assert.equal(verifyPaymentAmountMatch(5000, 'TZS', 'abc', 'TZS').ok, false);
});

test('extractHarakaGatewayPayload reads nested data fields cleanly', () => {
  const parsed = extractHarakaGatewayPayload({
    data: { payment_status: 'paid', paid_amount: 15000, currency: 'TZS', message: 'Confirmed' },
  });
  assert.equal(parsed.status, 'paid');
  assert.equal(parsed.amount, 15000);
  assert.equal(parsed.currency, 'TZS');
  assert.equal(parsed.message, 'Confirmed');
});

test('extractHarakaGatewayRef and extractHarakaWebhookRefs capture HP reference IDs from nested payloads', () => {
  assert.equal(
    extractHarakaGatewayRef({ success: true, data: { order_id: 'HPAAA66224C5' } }, 'KMB-123'),
    'HPAAA66224C5',
  );
  assert.equal(
    extractHarakaGatewayRef({ orderId: 'KMB-123', transaction: { id: 'HP1F1E74EF93' } }, 'KMB-123'),
    'HP1F1E74EF93',
  );
  const refs = extractHarakaWebhookRefs({ data: { order_id: 'HPDB4F4366E6', reference: 'KMB-ABC' } });
  assert.ok(refs.includes('HPDB4F4366E6'));
  assert.ok(refs.includes('KMB-ABC'));
});


