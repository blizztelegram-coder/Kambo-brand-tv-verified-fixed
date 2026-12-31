import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { buildPencilBubblePaths } from './pencilBubble.ts';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  testConnection();
}

const OWNER_ADMIN_EMAIL = 'kambobrandtv@gmail.com';

function toIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof (val as { toDate?: () => Date })?.toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return null;
}

function cleanId(raw: string, prefix = 'id'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 120);
  if (cleaned) return cleaned;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function str(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function mapContentDoc(raw: Record<string, unknown>) {
  const quality = str(raw.rating, 12) || 'HD';
  return {
    id: String(raw.id || ''),
    title: String(raw.title || ''),
    type: String(raw.type || 'movie'),
    category: String(raw.category || 'Films'),
    genre: String(raw.category || ''),
    year: String(raw.year || '2026'),
    quality,
    duration: String(raw.duration || ''),
    rating: String(raw.rating || ''),
    description: String(raw.description || ''),
    thumbnail: String(raw.thumbnail || ''),
    videoUrl: String(raw.videoUrl || ''),
    subtitleUrl: String(raw.subtitleUrl || ''),
    price: Number(raw.price) > 0 ? Math.round(Number(raw.price)) : 0,
    previewSeconds: Number(raw.previewSeconds) > 0 ? Math.min(3600, Math.round(Number(raw.previewSeconds))) : 0,
    premium: Number(raw.price) > 0,
    currency: 'TZS',
    adult: Boolean(raw.adult),
    featured: Boolean(raw.featured),
    views: Number(raw.views) || 0,
    createdAt: toIso(raw.createdAt) || new Date().toISOString(),
    updatedAt: toIso(raw.updatedAt) || new Date().toISOString(),
  };
}

function mapPlanDoc(raw: Record<string, unknown>) {
  const feats = Array.isArray(raw.features) ? raw.features.map(String) : [];
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    days: Number(raw.days) || 30,
    price: Number(raw.price) || 0,
    currency: feats[0] || 'TZS',
    quality: feats[1] || '4K',
    devices: Number(feats[2]) || 2,
    badge: feats[3] || (raw.popular ? 'Popular' : ''),
    description: feats[4] || '',
    features: feats,
    popular: Boolean(raw.popular),
    active: raw.active !== false,
    updatedAt: toIso(raw.updatedAt) || new Date().toISOString(),
  };
}

function mapUserDoc(raw: Record<string, unknown>) {
  return {
    id: String(raw.uid || ''),
    uid: String(raw.uid || ''),
    name: String(raw.name || 'Viewer'),
    email: String(raw.email || ''),
    role: String(raw.role || 'user'),
    status: String(raw.status || 'active'),
    planName: String(raw.planName || ''),
    subscriptionEndsAt: raw.subscriptionEndsAt ? String(raw.subscriptionEndsAt) : null,
    subTotalDays: Number(raw.subTotalDays) || 30,
    expiredPlanName: String(raw.expiredPlanName || ''),
    lastExpiredAt: raw.lastExpiredAt ? String(raw.lastExpiredAt) : null,
    createdAt: toIso(raw.createdAt) || new Date().toISOString(),
    updatedAt: toIso(raw.updatedAt) || new Date().toISOString(),
  };
}

export async function isFirebaseAdmin(fbUser: FirebaseUser | null): Promise<boolean> {
  if (!fbUser) return false;
  const email = (fbUser.email || '').toLowerCase();
  if (email === OWNER_ADMIN_EMAIL || email === 'kambobrandtv@gmail.com') return true;
  try {
    const snap = await getDoc(doc(db, 'admins', fbUser.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(fbUser: FirebaseUser) {
  const path = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapUserDoc(snap.data() as Record<string, unknown>);
    }
    const displayName = str(fbUser.displayName || fbUser.email?.split('@')[0] || 'Viewer', 80) || 'Viewer';
    const email = str((fbUser.email || '').toLowerCase(), 160);
    const payload = {
      uid: fbUser.uid,
      name: displayName,
      email,
      role: 'user',
      status: 'active',
      planName: '',
      subscriptionEndsAt: null,
      subTotalDays: 30,
      expiredPlanName: '',
      lastExpiredAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const fresh = await getDoc(ref);
    return mapUserDoc((fresh.data() || payload) as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchPublicState() {
  try {
    const [settingsSnap, catsSnap, contentSnap, plansSnap, adsSnap, notesSnap, socialSnap] = await Promise.all([
      getDoc(doc(db, 'settings', 'platform')),
      getDocs(query(collection(db, 'categories'), limit(50))),
      getDocs(query(collection(db, 'content'), limit(120))),
      getDocs(query(collection(db, 'plans'), limit(30))),
      getDocs(query(collection(db, 'ads'), limit(40))),
      getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(40))),
      getDocs(query(collection(db, 'social_links'), limit(30))),
    ]);

    const rawSettings = settingsSnap.exists() ? settingsSnap.data() : null;
    const settings = rawSettings
      ? {
          appName: String(rawSettings.appName || 'Kambo Brand Tv'),
          tagline: String(rawSettings.tagline || 'Movies, series, interviews and music in one place.'),
          maintenance: Boolean(rawSettings.maintenance),
          allowRegistration: rawSettings.allowRegistration !== false,
          castingEnabled: rawSettings.castingEnabled !== false,
          adsEnabled: rawSettings.adsEnabled !== false,
          requireAuthForCatalog: Boolean(rawSettings.requireAuthForCatalog),
          defaultPlanDays: Number(rawSettings.defaultPlanDays) || 30,
          defaultPreviewSeconds: Number(rawSettings.defaultPreviewSeconds) > 0 ? Math.min(3600, Math.round(Number(rawSettings.defaultPreviewSeconds))) : 10,
          adminDp: String(rawSettings.adminDp || ''),
          appIcon: String(rawSettings.appIcon || ''),
          lipaNumber: String(rawSettings.lipaNumber || ''),
          paymentInfo: String(rawSettings.paymentInfo || ''),
          harakaPayEnabled: rawSettings.harakaPayEnabled !== false,
          harakaPayMerchantName: String(rawSettings.harakaPayMerchantName || ''),
          whatsapp: String(rawSettings.whatsapp || ''),
          instagram: String(rawSettings.instagram || ''),
          tiktok: String(rawSettings.tiktok || ''),
          announcement: String(rawSettings.announcement || ''),
          supportEmail: String(rawSettings.supportEmail || ''),
          supportPhone: String(rawSettings.supportPhone || ''),
          supportHours: String(rawSettings.supportHours || ''),
          supportAddress: String(rawSettings.supportAddress || ''),
          supportNote: String(rawSettings.supportNote || ''),
          privacyText: String(rawSettings.privacyText || ''),
          termsText: String(rawSettings.termsText || ''),
          termsOfUseText: String(rawSettings.termsOfUseText || ''),
        }
      : null;

    const categoryObjects = catsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        visible: data.visible !== false,
        isAdult: Boolean(data.isAdult),
      };
    });

    const items = contentSnap.docs.map((d) => mapContentDoc({ id: d.id, ...d.data() }));
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const plans = plansSnap.docs.map((d) => mapPlanDoc({ id: d.id, ...d.data() }));
    const ads = adsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || ''),
        sponsor: String(data.sponsor || ''),
        imageUrl: String(data.imageUrl || ''),
        targetUrl: String(data.linkUrl || ''),
        placement: String(data.placement || 'home_banner'),
        active: data.active !== false,
        impressions: 0,
        clicks: 0,
      };
    });

    const notifications = notesSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || ''),
        message: String(data.message || ''),
        audience: String(data.audience || 'all'),
        type: String(data.type || 'release'),
        createdAt: toIso(data.createdAt) || new Date().toISOString(),
      };
    });

    const socialLinks = socialSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        url: String(data.url || ''),
        iconUrl: String(data.iconUrl || ''),
        handle: String(data.handle || ''),
        sortOrder: Number(data.sortOrder) || 0,
        active: data.active !== false,
        updatedAt: toIso(data.updatedAt) || new Date().toISOString(),
      };
    });
    socialLinks.sort((a, b) => (a.sortOrder - b.sortOrder) || a.name.localeCompare(b.name));

    return { settings, categoryObjects, items, plans, ads, notifications, socialLinks };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'public_state');
  }
}

export async function fetchAdminUsers() {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(150)));
    return snap.docs.map((d) => mapUserDoc({ uid: d.id, ...d.data() }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function saveContentFirestore(input: Record<string, unknown>, existingId?: string) {
  const id = cleanId(existingId || String(input.id || ''), 'v');
  const path = `content/${id}`;
  const ref = doc(db, 'content', id);
  const cat = str(input.category || 'Films', 60) || 'Films';
  const genre = str(input.genre || '', 60);
  const low = `${cat} ${genre}`.toLowerCase();
  const type = /series/.test(low)
    ? 'series'
    : /music|audio/.test(low)
      ? 'audio'
      : /interview/.test(low)
        ? 'video'
        : 'movie';
  const priceNum = Number(input.price) > 0 ? Math.min(10000000, Math.round(Number(input.price))) : 0;
  const previewSec = Number(input.previewSeconds) > 0 ? Math.min(3600, Math.round(Number(input.previewSeconds))) : 0;

  try {
    const existingSnap = existingId ? await getDoc(ref) : null;
    if (existingSnap && existingSnap.exists()) {
      const prev = existingSnap.data();
      await updateDoc(ref, {
        title: str(input.title, 120),
        type,
        category: cat,
        year: str(input.year || '2026', 12),
        duration: str(input.duration || '', 24),
        rating: str(input.rating || input.quality || (input.adult ? '18+' : 'HD'), 12),
        description: str(input.description || '', 2000),
        thumbnail: str(input.thumbnail || '', 1024),
        videoUrl: str(input.videoUrl || '', 1024),
        subtitleUrl: str(input.subtitleUrl || '', 1024),
        price: priceNum,
        previewSeconds: previewSec,
        adult: Boolean(input.adult),
        featured: Boolean(input.featured),
        views: Number(prev.views) || 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id,
        title: str(input.title, 120),
        type,
        category: cat,
        year: str(input.year || '2026', 12),
        duration: str(input.duration || '', 24),
        rating: str(input.rating || input.quality || (input.adult ? '18+' : 'HD'), 12),
        description: str(input.description || '', 2000),
        thumbnail: str(input.thumbnail || '', 1024),
        videoUrl: str(input.videoUrl || '', 1024),
        subtitleUrl: str(input.subtitleUrl || '', 1024),
        price: priceNum,
        previewSeconds: previewSec,
        adult: Boolean(input.adult),
        featured: Boolean(input.featured),
        views: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteContentFirestore(id: string) {
  const path = `content/${id}`;
  try {
    await deleteDoc(doc(db, 'content', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCategoryFirestore(id: string, data: { name: string; visible: boolean; isAdult?: boolean }) {
  const clean = cleanId(id, 'cat');
  const path = `categories/${clean}`;
  try {
    await setDoc(doc(db, 'categories', clean), {
      id: clean,
      name: str(data.name, 60),
      visible: data.visible !== false,
      isAdult: Boolean(data.isAdult),
      updatedAt: serverTimestamp(),
    });
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryFirestore(id: string) {
  const path = `categories/${id}`;
  try {
    await deleteDoc(doc(db, 'categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function savePlanFirestore(input: Record<string, unknown>, existingId?: string) {
  const id = cleanId(existingId || String(input.id || ''), 'plan');
  const path = `plans/${id}`;
  const features = [
    str(input.currency || 'TZS', 12),
    str(input.quality || '4K', 24),
    String(Math.max(1, Number(input.devices) || 1)),
    str(input.badge || '', 60),
    str(input.description || '', 120),
  ];
  try {
    await setDoc(doc(db, 'plans', id), {
      id,
      name: str(input.name, 60),
      days: Math.max(1, Math.min(3650, Math.round(Number(input.days) || 30))),
      price: Math.max(0, Math.min(10000000, Math.round(Number(input.price) || 0))),
      features,
      popular: Boolean(input.badge),
      active: input.active !== false,
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlanFirestore(id: string) {
  const path = `plans/${id}`;
  try {
    await deleteDoc(doc(db, 'plans', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAdFirestore(input: Record<string, unknown>, existingId?: string) {
  const id = cleanId(existingId || String(input.id || ''), 'ad');
  const path = `ads/${id}`;
  const validPlacements = new Set(['home_banner', 'pre_roll', 'between_rows', 'adult_18', 'player_banner', 'popup']);
  const placement = validPlacements.has(String(input.placement)) ? String(input.placement) : 'home_banner';
  try {
    await setDoc(doc(db, 'ads', id), {
      id,
      title: str(input.title, 100),
      sponsor: str(input.sponsor || '', 80),
      imageUrl: str(input.imageUrl || '', 1024),
      linkUrl: str(input.targetUrl || input.linkUrl || '', 1024),
      placement,
      active: input.active !== false,
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAdFirestore(id: string) {
  const path = `ads/${id}`;
  try {
    await deleteDoc(doc(db, 'ads', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendNotificationFirestore(input: Record<string, unknown>) {
  const id = cleanId('', 'note');
  const path = `notifications/${id}`;
  const validTypes = new Set(['release', 'promo', 'info', 'alert', 'system']);
  const validAud = new Set(['all', 'subscribers', 'expired', 'adult', 'vip', 'free']);
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      title: str(input.title, 100),
      message: str(input.message, 400),
      audience: validAud.has(String(input.audience)) ? String(input.audience) : 'all',
      type: validTypes.has(String(input.type)) ? String(input.type) : 'release',
      createdBy: auth.currentUser?.uid || 'admin',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteNotificationFirestore(id: string) {
  const path = `notifications/${id}`;
  try {
    await deleteDoc(doc(db, 'notifications', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSocialLinkFirestore(input: Record<string, unknown>, existingId?: string) {
  const id = cleanId(existingId || String(input.id || ''), 'soc');
  const path = `social_links/${id}`;
  try {
    await setDoc(doc(db, 'social_links', id), {
      id,
      name: str(input.name, 60) || 'Social',
      url: str(input.url, 1024) || 'https://',
      iconUrl: str(input.iconUrl || '', 1024),
      handle: str(input.handle || '', 100),
      sortOrder: Math.max(0, Math.min(1000, Math.round(Number(input.sortOrder) || 0))),
      active: input.active !== false,
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSocialLinkFirestore(id: string) {
  const path = `social_links/${id}`;
  try {
    await deleteDoc(doc(db, 'social_links', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSettingsFirestore(input: Record<string, unknown>) {
  const path = 'settings/platform';
  try {
    const ref = doc(db, 'settings', 'platform');
    const prevSnap = await getDoc(ref);
    const prev = prevSnap.exists() ? prevSnap.data() : {};
    const merged = {
      appName: str(input.appName ?? prev.appName ?? 'Kambo Brand Tv', 60) || 'Kambo Brand Tv',
      tagline: str(input.tagline ?? prev.tagline ?? 'Movies, series, interviews and music in one place.', 160),
      maintenance: input.maintenance !== undefined ? Boolean(input.maintenance) : Boolean(prev.maintenance),
      allowRegistration: input.allowRegistration !== undefined ? Boolean(input.allowRegistration) : prev.allowRegistration !== false,
      castingEnabled: input.castingEnabled !== undefined ? Boolean(input.castingEnabled) : prev.castingEnabled !== false,
      adsEnabled: input.adsEnabled !== undefined ? Boolean(input.adsEnabled) : prev.adsEnabled !== false,
      requireAuthForCatalog: input.requireAuthForCatalog !== undefined ? Boolean(input.requireAuthForCatalog) : Boolean(prev.requireAuthForCatalog),
      defaultPlanDays: Math.max(1, Math.min(3650, Number(input.defaultPlanDays ?? prev.defaultPlanDays ?? 30) || 30)),
      defaultPreviewSeconds: Math.max(1, Math.min(3600, Math.round(Number(input.defaultPreviewSeconds ?? prev.defaultPreviewSeconds ?? 10) || 10))),
      adminDp: str(input.adminDp ?? prev.adminDp ?? '', 1024),
      appIcon: str(input.appIcon ?? prev.appIcon ?? '', 1024),
      lipaNumber: str(input.lipaNumber ?? prev.lipaNumber ?? '', 60),
      paymentInfo: str(input.paymentInfo ?? prev.paymentInfo ?? '', 200),
      harakaPayEnabled: input.harakaPayEnabled !== undefined ? Boolean(input.harakaPayEnabled) : prev.harakaPayEnabled !== false,
      harakaPayMerchantName: str(input.harakaPayMerchantName ?? prev.harakaPayMerchantName ?? '', 80),
      whatsapp: str(input.whatsapp ?? prev.whatsapp ?? '', 300),
      instagram: str(input.instagram ?? prev.instagram ?? '', 300),
      tiktok: str(input.tiktok ?? prev.tiktok ?? '', 300),
      announcement: str(input.announcement ?? prev.announcement ?? '', 400),
      supportEmail: str(input.supportEmail ?? prev.supportEmail ?? '', 160),
      supportPhone: str(input.supportPhone ?? prev.supportPhone ?? '', 60),
      supportHours: str(input.supportHours ?? prev.supportHours ?? '', 120),
      supportAddress: str(input.supportAddress ?? prev.supportAddress ?? '', 200),
      supportNote: str(input.supportNote ?? prev.supportNote ?? '', 600),
      privacyText: str(input.privacyText ?? prev.privacyText ?? '', 8000),
      termsText: str(input.termsText ?? prev.termsText ?? '', 8000),
      termsOfUseText: str(input.termsOfUseText ?? prev.termsOfUseText ?? '', 8000),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, merged);
    return merged;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserAdminFirestore(userId: string, patch: Record<string, unknown>) {
  const path = `users/${userId}`;
  try {
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('User not found in Firestore.');
    const cur = snap.data();
    const next: Record<string, unknown> = {
      name: str(patch.name ?? cur.name ?? 'Viewer', 80),
      role: ['user', 'full_access', 'admin'].includes(String(patch.role)) ? String(patch.role) : (cur.role || 'user'),
      status: ['active', 'suspended'].includes(String(patch.status)) ? String(patch.status) : (cur.status || 'active'),
      planName: str(patch.planName ?? cur.planName ?? '', 60),
      subscriptionEndsAt: patch.subscriptionEndsAt !== undefined ? (patch.subscriptionEndsAt ? str(patch.subscriptionEndsAt, 64) : null) : (cur.subscriptionEndsAt || null),
      subTotalDays: Math.max(0, Math.min(3650, Number(patch.subTotalDays ?? cur.subTotalDays ?? 30) || 0)),
      expiredPlanName: str(patch.expiredPlanName ?? cur.expiredPlanName ?? '', 60),
      lastExpiredAt: patch.lastExpiredAt !== undefined ? (patch.lastExpiredAt ? str(patch.lastExpiredAt, 64) : null) : (cur.lastExpiredAt || null),
      updatedAt: serverTimestamp(),
    };
    await updateDoc(ref, next);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserAdminFirestore(userId: string) {
  const path = `users/${userId}`;
  try {
    await deleteDoc(doc(db, 'users', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadUserLibraryFirestore(uid: string) {
  const path = `users/${uid}/watchlist`;
  try {
    const [wlSnap, histSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'watchlist'), limit(100))),
      getDocs(query(collection(db, 'users', uid, 'history'), limit(100))),
    ]);
    return {
      watchlist: wlSnap.docs.map((d) => String(d.data().itemId || d.id)),
      history: histSnap.docs.map((d) => ({
        id: String(d.data().itemId || d.id),
        progress: Number(d.data().progress) || 0,
      })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function setWatchlistFirestore(uid: string, rawItemId: string, saved: boolean) {
  const itemId = cleanId(rawItemId, 'item');
  const path = `users/${uid}/watchlist/${itemId}`;
  const ref = doc(db, 'users', uid, 'watchlist', itemId);
  try {
    if (saved) {
      await setDoc(ref, { itemId, userId: uid, createdAt: serverTimestamp() });
    } else {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, saved ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function saveHistoryFirestore(uid: string, rawItemId: string, progress: number) {
  const itemId = cleanId(rawItemId, 'item');
  const path = `users/${uid}/history/${itemId}`;
  const ref = doc(db, 'users', uid, 'history', itemId);
  const clamped = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, { progress: clamped, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, { itemId, userId: uid, progress: clamped, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedInitialFirestoreData() {
  const defaultsCats = [
    ['cat-films', 'Films'],
    ['cat-bongo', 'Bongo Movies'],
    ['cat-romantic', 'Romantic Movies'],
    ['cat-action', 'Action Movies'],
    ['cat-series', 'Series'],
    ['cat-interviews', 'Interviews'],
    ['cat-music', 'Music'],
  ];
  await saveSettingsFirestore({});
  await Promise.all(
    defaultsCats.map(([id, name]) =>
      saveCategoryFirestore(id, { name, visible: true, isAdult: false })
    )
  );
  await Promise.all([
    savePlanFirestore({ name: 'Weekly Pass', days: 7, price: 5000, currency: 'TZS', quality: 'HD', devices: 1, badge: 'Starter', description: 'Access all movies & series for 7 days', active: true }, 'plan-weekly'),
    savePlanFirestore({ name: 'Monthly VIP', days: 30, price: 15000, currency: 'TZS', quality: '4K', devices: 2, badge: 'Popular', description: 'Full 4K streaming + 18+ page + 2 devices', active: true }, 'plan-monthly'),
  ]);
}

const bridge = {
  db,
  auth,
  googleProvider,
  ownerAdminEmail: OWNER_ADMIN_EMAIL,
  onAuth: (cb: (u: FirebaseUser | null) => void) => onAuthStateChanged(auth, cb),
  signInGoogle: () => signInWithPopup(auth, googleProvider),
  signOutGoogle: () => signOut(auth),
  getIdToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : ''),
  isFirebaseAdmin,
  ensureUserProfile,
  fetchPublicState,
  fetchAdminUsers,
  saveContentFirestore,
  deleteContentFirestore,
  saveCategoryFirestore,
  deleteCategoryFirestore,
  savePlanFirestore,
  deletePlanFirestore,
  saveAdFirestore,
  deleteAdFirestore,
  sendNotificationFirestore,
  deleteNotificationFirestore,
  saveSocialLinkFirestore,
  deleteSocialLinkFirestore,
  saveSettingsFirestore,
  updateUserAdminFirestore,
  deleteUserAdminFirestore,
  loadUserLibraryFirestore,
  setWatchlistFirestore,
  saveHistoryFirestore,
  seedInitialFirestoreData,
};

declare global {
  interface Window {
    KamboFirebase?: typeof bridge;
    KamboPencilBubble?: { buildPencilBubblePaths: typeof buildPencilBubblePaths };
  }
}

if (typeof window !== 'undefined') {
  window.KamboFirebase = bridge;
  window.KamboPencilBubble = { buildPencilBubblePaths };
  window.dispatchEvent(new CustomEvent('kambo-firebase-ready'));
}
