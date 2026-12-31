/**
 * Firestore Security Rules TDD Specification (Dirty Dozen Verification Matrix)
 * Run with Firebase Emulator (@firebase/rules-unit-testing) when emulator is active.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Shadow Role Escalation on Create',
    path: 'users/user123',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'user123', name: 'Attacker', email: 'a@b.com', role: 'admin', status: 'active', planName: '', subTotalDays: 0 },
  },
  {
    id: 2,
    name: 'Shadow Plan Injection on Create',
    path: 'users/user123',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'user123', name: 'Attacker', email: 'a@b.com', role: 'user', status: 'active', planName: 'VIP', subscriptionEndsAt: '2099-01-01T00:00:00.000Z', subTotalDays: 365 },
  },
  {
    id: 3,
    name: 'Ghost Field Injection on User Create',
    path: 'users/user123',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'user123', name: 'Attacker', email: 'a@b.com', role: 'user', status: 'active', planName: '', subTotalDays: 0, isSuperAdmin: true },
  },
  {
    id: 4,
    name: 'Owner Update-Gap Role Escalation',
    path: 'users/user123',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'full_access', planName: 'VIP' },
  },
  {
    id: 5,
    name: 'PII List Scrape on /users',
    path: 'users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Cross-User PII Read on /users/otherUser',
    path: 'users/otherUser',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Unverified Email Admin Spoof',
    path: 'settings/platform',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { appName: 'Hacked TV' },
  },
  {
    id: 8,
    name: 'Fake Client Timestamp on Create',
    path: 'users/user123',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'user123', name: 'User', email: 'u@b.com', role: 'user', status: 'active', planName: '', subTotalDays: 0, createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 9,
    name: 'Invalid Document ID Path Poisoning',
    path: 'content/' + 'a'.repeat(160),
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Viewer Catalog Write Tampering',
    path: 'content/m999',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'm999', title: 'Unauthorized Movie' },
  },
  {
    id: 11,
    name: 'Cross-User Watchlist Hijack',
    path: 'users/victimUser/watchlist/m1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { itemId: 'm1', userId: 'victimUser' },
  },
  {
    id: 12,
    name: 'Invalid History Progress Out of Range',
    path: 'users/user123/history/m1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { progress: 999 },
  },
];
