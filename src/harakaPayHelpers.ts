export type TzMobileNetwork = 'M-Pesa' | 'Mixx by Yas (Tigo)' | 'Airtel Money' | 'HaloPesa' | 'Mobile Money';

/**
 * Normalizes a Tanzanian mobile phone number to 255XXXXXXXXX (12 digits).
 * Returns empty string when invalid.
 */
export function normalizeTzPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  if (!digits) return '';
  let normalized = '';
  if (digits.startsWith('255') && digits.length === 12) {
    normalized = digits;
  } else if (digits.startsWith('0') && digits.length === 10) {
    normalized = '255' + digits.slice(1);
  } else if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) {
    normalized = '255' + digits;
  }
  if (!/^255[67]\d{8}$/.test(normalized)) return '';
  return normalized;
}

/**
 * Detects Tanzanian mobile money network name from normalized 255XXXXXXXXX phone.
 */
export function detectTzNetwork(phone255: string): TzMobileNetwork {
  const localPrefix = phone255.startsWith('255') ? phone255.slice(3, 5) : phone255.slice(1, 3);
  if (['74', '75', '76', '79'].includes(localPrefix)) return 'M-Pesa';
  if (['71', '65', '67', '77'].includes(localPrefix)) return 'Mixx by Yas (Tigo)';
  if (['78', '68', '69'].includes(localPrefix)) return 'Airtel Money';
  if (['61', '62'].includes(localPrefix)) return 'HaloPesa';
  return 'Mobile Money';
}

export function isHarakaPaidStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return ['completed', 'complete', 'paid', 'success', 'succeeded', 'settled'].includes(s);
}

export function isHarakaFailedStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return ['failed', 'fail', 'cancelled', 'canceled', 'expired', 'rejected', 'error'].includes(s);
}
