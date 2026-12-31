import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTzPhone,
  detectTzNetwork,
  isHarakaPaidStatus,
  isHarakaFailedStatus,
} from '../src/harakaPayHelpers.ts';

test('normalizeTzPhone handles local, 255, formatted, and 9-digit TZ numbers', () => {
  assert.equal(normalizeTzPhone('0754123456'), '255754123456');
  assert.equal(normalizeTzPhone('+255 712 345 678'), '255712345678');
  assert.equal(normalizeTzPhone('784112233'), '255784112233');
  assert.equal(normalizeTzPhone('0621998877'), '255621998877');
  assert.equal(normalizeTzPhone('12345'), '');
  assert.equal(normalizeTzPhone('0512345678'), '');
});

test('detectTzNetwork identifies Vodacom, Mixx/Tigo, Airtel, and HaloPesa prefixes', () => {
  assert.equal(detectTzNetwork('255754123456'), 'M-Pesa');
  assert.equal(detectTzNetwork('255712345678'), 'Mixx by Yas (Tigo)');
  assert.equal(detectTzNetwork('255655123456'), 'Mixx by Yas (Tigo)');
  assert.equal(detectTzNetwork('255784112233'), 'Airtel Money');
  assert.equal(detectTzNetwork('255621998877'), 'HaloPesa');
});

test('HarakaPay status helpers distinguish paid vs failed states', () => {
  assert.equal(isHarakaPaidStatus('COMPLETED'), true);
  assert.equal(isHarakaPaidStatus('paid'), true);
  assert.equal(isHarakaPaidStatus('pending'), false);
  assert.equal(isHarakaFailedStatus('failed'), true);
  assert.equal(isHarakaFailedStatus('CANCELLED'), true);
  assert.equal(isHarakaFailedStatus('completed'), false);
});
