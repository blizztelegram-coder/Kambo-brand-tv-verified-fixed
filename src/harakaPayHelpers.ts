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

export type HarakaOrderStatus = 'pending' | 'completed' | 'failed';

export function normalizeHarakaOrderStatus(status: unknown): HarakaOrderStatus {
  if (isHarakaPaidStatus(status)) return 'completed';
  if (isHarakaFailedStatus(status)) return 'failed';
  return 'pending';
}

/**
 * Prevents late/duplicate failed or pending callbacks from downgrading
 * an already completed (paid) transaction.
 */
export function resolveNextTransactionStatus(
  currentStatus: HarakaOrderStatus,
  incomingRawStatus: unknown,
): HarakaOrderStatus {
  if (currentStatus === 'completed') return 'completed';
  if (isHarakaPaidStatus(incomingRawStatus)) return 'completed';
  if (isHarakaFailedStatus(incomingRawStatus)) return 'failed';
  return currentStatus;
}

/**
 * Verifies gateway-reported payment amount and currency when present.
 * Missing fields are tolerated (some gateways return status only),
 * while underpayments or currency mismatches are strictly rejected.
 */
export function verifyPaymentAmountMatch(
  expectedAmount: number,
  expectedCurrency: string,
  reportedAmount: unknown,
  reportedCurrency: unknown,
): { ok: boolean; reason?: string } {
  const cleanExpectedAmt = Number(expectedAmount);
  if (!Number.isFinite(cleanExpectedAmt) || cleanExpectedAmt <= 0) {
    return { ok: false, reason: 'Invalid expected order amount.' };
  }
  if (reportedAmount !== undefined && reportedAmount !== null && String(reportedAmount).trim() !== '') {
    const parsedPaid = Number(String(reportedAmount).replace(/,/g, '').trim());
    if (!Number.isFinite(parsedPaid) || parsedPaid < cleanExpectedAmt - 0.01) {
      return { ok: false, reason: `Paid amount mismatch (expected ${cleanExpectedAmt}, received ${String(reportedAmount)}).` };
    }
  }
  if (reportedCurrency !== undefined && reportedCurrency !== null && String(reportedCurrency).trim() !== '') {
    const expCur = String(expectedCurrency || 'TZS').trim().toUpperCase();
    const gotCur = String(reportedCurrency).trim().toUpperCase();
    if (gotCur !== expCur) {
      return { ok: false, reason: `Currency mismatch (expected ${expCur}, received ${gotCur}).` };
    }
  }
  return { ok: true };
}

export function extractHarakaGatewayPayload(body: Record<string, unknown> | null | undefined): {
  status: unknown;
  amount: unknown;
  currency: unknown;
  message: unknown;
} {
  const root = body && typeof body === 'object' ? body : {};
  const data = root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : {};
  return {
    status: root.status ?? root.payment_status ?? data.status ?? data.payment_status,
    amount: root.amount ?? root.paid_amount ?? root.paidAmount ?? data.amount ?? data.paid_amount ?? data.paidAmount,
    currency: root.currency ?? data.currency,
    message: root.message ?? root.error ?? data.message,
  };
}

