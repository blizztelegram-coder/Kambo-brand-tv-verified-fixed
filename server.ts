import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import http from 'http';
import https from 'https';
import { GoogleGenAI } from '@google/genai';
import { S3Client, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';
import {
  normalizeTzPhone,
  detectTzNetwork,
  isHarakaPaidStatus,
  isHarakaFailedStatus,
} from './src/harakaPayHelpers.ts';
import { buildStorageSummary } from './src/storageStats.ts';

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

const PORT = process.env.PORT || 3000;

function getSecretAdminPath(): string {
  const raw = (process.env.ADMIN_PATH || '').trim().replace(/^\/+|\/+$/g, '');
  const reserved = new Set(['api', 'viewer', 'uploads', 'assets', 'src', 'admin.html', 'index.html', 'admin']);
  if (raw && /^[a-zA-Z0-9_-]{4,80}$/.test(raw) && !reserved.has(raw.toLowerCase())) {
    return raw;
  }
  return 'k9x7m2p4zb';
}
const SECRET_ADMIN_PATH = getSecretAdminPath();
const APP_MODE = (process.env.APP_MODE || '').trim().toLowerCase(); // 'admin' | 'viewer' | ''

// Initialize Google GenAI if API key is present
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

// In-memory store for users, sessions, and demo data
type UserRole = 'user' | 'full_access' | 'admin';
interface StoredUser {
  id: string;
  name: string;
  email: string;
  salt: string;
  hash: string;
  createdAt: string;
  role?: UserRole;
  status?: 'active' | 'suspended';
  planName?: string;
  subscriptionEndsAt?: string | null;
  subTotalDays?: number;
  expiredPlanName?: string;
  lastExpiredAt?: string | null;
}
const usersByEmail = new Map<string, StoredUser>();
const sessions = new Map<string, { userId: string; email: string; expiresAt: number }>();
const adminSessions = new Map<string, { email: string; name: string; expiresAt: number }>();
let claimedAdmin: { email: string; name: string; salt: string; hash: string } | null = null;
const authAttempts = new Map<string, number[]>();
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 20;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function hashPassword(password: string, salt?: string) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(password, s, 64).toString('hex');
  return { salt: s, hash: h };
}

function verifyPassword(password: string, salt: string, expectedHex: string) {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function createSession(user: StoredUser) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId: user.id, email: user.email, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 32 ? token : null;
}

function getSessionUser(req: express.Request): StoredUser | null {
  const token = getBearerToken(req);
  if (!token) return null;
  const sess = sessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  const user = usersByEmail.get(sess.email);
  return user || null;
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const list = (authAttempts.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_MAX) {
    authAttempts.set(ip, list);
    return false;
  }
  list.push(now);
  authAttempts.set(ip, list);
  return true;
}

function enforceSubscriptionExpiry(u: StoredUser): boolean {
  if (!u.subscriptionEndsAt) return false;
  const endMs = new Date(u.subscriptionEndsAt).getTime();
  if (Number.isNaN(endMs) || endMs <= Date.now()) {
    u.expiredPlanName = u.planName || u.expiredPlanName || 'Premium';
    u.lastExpiredAt = u.subscriptionEndsAt;
    u.planName = '';
    u.subscriptionEndsAt = null;
    return true;
  }
  return false;
}

function sweepExpiredSubscriptions(): number {
  let ended = 0;
  for (const u of usersByEmail.values()) {
    if (enforceSubscriptionExpiry(u)) ended++;
  }
  return ended;
}

setInterval(sweepExpiredSubscriptions, 15000).unref();

function publicUser(u: StoredUser) {
  enforceSubscriptionExpiry(u);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role || 'user',
    createdAt: u.createdAt,
    status: u.status || 'active',
    planName: u.planName || '',
    subscriptionEndsAt: u.subscriptionEndsAt || null,
    subTotalDays: u.subTotalDays || 30,
    expiredPlanName: u.expiredPlanName || '',
    lastExpiredAt: u.lastExpiredAt || null,
  };
}

function getEnvAdmin() {
  const pass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!pass) return null;
  const email = (process.env.ADMIN_EMAIL || 'kambobrandtv@gmail.com').trim().toLowerCase();
  const name = (process.env.ADMIN_NAME || 'Admin').trim();
  return { email, name, password: pass };
}

function createAdminSession(email: string, name: string) {
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { email, name, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getAdminSession(req: express.Request) {
  const token = getBearerToken(req);
  if (!token) return null;
  const sess = adminSessions.get(token);
  if (!sess) return null;
  if (sess.expiresAt < Date.now()) {
    adminSessions.delete(token);
    return null;
  }
  return sess;
}

function isAdminOpenPreview() {
  return !getEnvAdmin() && !claimedAdmin;
}

let FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || '').trim();
if (!FIREBASE_PROJECT_ID) {
  try {
    const fbCfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8'));
    if (fbCfg && typeof fbCfg.projectId === 'string') FIREBASE_PROJECT_ID = fbCfg.projectId.trim();
  } catch {
    FIREBASE_PROJECT_ID = 'gen-lang-client-0459820458';
  }
}
const FIREBASE_ADMIN_EMAILS = new Set(['kambobrandtv@gmail.com']);
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let googleCertCache: { certs: Record<string, string>; expiresAt: number } = { certs: {}, expiresAt: 0 };

function decodeBase64Url(input: string): Buffer {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 ? '='.repeat(4 - (norm.length % 4)) : '';
  return Buffer.from(norm + pad, 'base64');
}

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (googleCertCache.expiresAt > now && Object.keys(googleCertCache.certs).length > 0) {
    return googleCertCache.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) throw new Error('Failed to fetch Google certs');
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const m = cc.match(/max-age=(\d+)/i);
  const maxAgeMs = m ? Math.min(Number(m[1]), 21600) * 1000 : 3600 * 1000;
  googleCertCache = { certs, expiresAt: now + Math.max(60_000, maxAgeMs) };
  return certs;
}

let FIREBASE_DATABASE_ID = (process.env.FIREBASE_DATABASE_ID || '').trim();
if (!FIREBASE_DATABASE_ID) {
  try {
    const fbCfg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8'));
    if (fbCfg && typeof fbCfg.firestoreDatabaseId === 'string') FIREBASE_DATABASE_ID = fbCfg.firestoreDatabaseId.trim();
  } catch {
    FIREBASE_DATABASE_ID = '(default)';
  }
}

async function verifyFirebaseUserToken(token: string): Promise<{ uid: string; email: string; name: string } | null> {
  if (!token || !FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;
    let certs = await getGoogleCerts();
    let pem = certs[header.kid];
    if (!pem) {
      googleCertCache.expiresAt = 0;
      certs = await getGoogleCerts();
      pem = certs[header.kid];
    }
    if (!pem) return null;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sig = decodeBase64Url(parts[2]);
    if (!verifier.verify(pem, sig)) return null;

    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) return null;
    const email = (payload.email || '').trim().toLowerCase();
    return { uid: payload.sub, email, name: (payload.name || email.split('@')[0] || 'Viewer').trim() };
  } catch {
    return null;
  }
}

async function verifyFirebaseAdminToken(token: string): Promise<{ email: string; name: string } | null> {
  if (!token || !FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;
    let certs = await getGoogleCerts();
    let pem = certs[header.kid];
    if (!pem) {
      googleCertCache.expiresAt = 0;
      certs = await getGoogleCerts();
      pem = certs[header.kid];
    }
    if (!pem) return null;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sig = decodeBase64Url(parts[2]);
    if (!verifier.verify(pem, sig)) return null;

    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat === 'number' && payload.iat > nowSec + 300) return null;
    const email = (payload.email || '').trim().toLowerCase();
    if (!email || payload.email_verified !== true || !FIREBASE_ADMIN_EMAILS.has(email)) return null;
    return { email, name: (payload.name || 'Admin').trim() };
  } catch {
    return null;
  }
}

async function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const admin = getAdminSession(req);
  if (admin) {
    (req as express.Request & { admin?: { email: string; name: string } }).admin = admin;
    return next();
  }
  const bearer = getBearerToken(req);
  if (bearer && bearer.split('.').length === 3) {
    const fbAdmin = await verifyFirebaseAdminToken(bearer);
    if (fbAdmin) {
      (req as express.Request & { admin?: { email: string; name: string } }).admin = fbAdmin;
      return next();
    }
  }
  if (isAdminOpenPreview()) {
    (req as express.Request & { admin?: { email: string; name: string } }).admin = {
      email: 'admin@preview.local',
      name: 'Admin (Preview)',
    };
    return next();
  }
  return res.status(401).json({ error: 'Admin authentication required.' });
}

function safeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

const UPLOAD_DIR = path.resolve(process.cwd(), 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const ALLOWED_UPLOAD_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.vtt']);

function getR2Config() {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const endpoint = (process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '')).trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (process.env.R2_BUCKET_NAME || '').trim();
  const publicUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) return null;
  return { endpoint, accessKeyId, secretAccessKey, bucket, publicUrl };
}

let r2UsageCache: { key: string; expiresAt: number; objectCount: number; usedBytes: number; error: string } | null = null;

async function measureR2BucketUsage(r2: NonNullable<ReturnType<typeof getR2Config>>) {
  const cacheKey = `${r2.endpoint}|${r2.bucket}`;
  const now = Date.now();
  if (r2UsageCache && r2UsageCache.key === cacheKey && r2UsageCache.expiresAt > now) {
    return { objectCount: r2UsageCache.objectCount, usedBytes: r2UsageCache.usedBytes, error: r2UsageCache.error };
  }
  try {
    const client = new S3Client({
      region: 'auto',
      endpoint: r2.endpoint,
      credentials: { accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey },
    });
    let objectCount = 0;
    let usedBytes = 0;
    let continuationToken: string | undefined;
    for (let page = 0; page < 15; page++) {
      const resp = await client.send(
        new ListObjectsV2Command({
          Bucket: r2.bucket,
          ContinuationToken: continuationToken,
          MaxKeys: 1000,
        }),
        { abortSignal: AbortSignal.timeout(6000) }
      );
      const contents = resp.Contents || [];
      for (const obj of contents) {
        objectCount += 1;
        usedBytes += Number(obj.Size || 0);
      }
      if (!resp.IsTruncated || !resp.NextContinuationToken) break;
      continuationToken = resp.NextContinuationToken;
    }
    r2UsageCache = { key: cacheKey, expiresAt: now + 20_000, objectCount, usedBytes, error: '' };
    return { objectCount, usedBytes, error: '' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to read R2 bucket';
    r2UsageCache = { key: cacheKey, expiresAt: now + 5_000, objectCount: 0, usedBytes: 0, error: msg };
    return { objectCount: 0, usedBytes: 0, error: msg };
  }
}

function extToMime(ext: string): string {
  const map: Record<string, string> = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.vtt': 'text/vtt; charset=utf-8',
  };
  return map[ext] || 'application/octet-stream';
}

function safeMediaUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/')) {
    const file = trimmed.slice('/uploads/'.length);
    if (/^[a-zA-Z0-9._-]+$/.test(file) && !file.includes('..')) return '/uploads/' + file;
    return '';
  }
  return safeHttpUrl(trimmed);
}

function safeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function timingSafeStrEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// No demo user seeded — real accounts register via Firebase/Google or Auth API.
let watchlist: string[] = [];
let watchHistory: { id: string; progress: number; updatedAt: string }[] = [];

interface CategoryItem {
  id: string;
  name: string;
  visible: boolean;
  isAdult?: boolean;
}

let categories: CategoryItem[] = [
  { id: 'cat-films', name: 'Films', visible: true },
  { id: 'cat-bongo', name: 'Bongo Movies', visible: true },
  { id: 'cat-romantic', name: 'Romantic Movies', visible: true },
  { id: 'cat-action', name: 'Action Movies', visible: true },
  { id: 'cat-series', name: 'Series', visible: true },
  { id: 'cat-interviews', name: 'Interviews', visible: true },
  { id: 'cat-music', name: 'Music', visible: true },
];

interface PricePlan {
  id: string;
  name: string;
  days: number;
  price: number;
  currency: string;
  quality: string;
  devices: number;
  badge: string;
  description: string;
  active: boolean;
}

const pricePlans: PricePlan[] = [
  { id: 'p-day', name: 'Siku 1 (Day Pass)', days: 1, price: 1500, currency: 'TZS', quality: 'HD', devices: 1, badge: 'Nafuu', description: 'Saa 24 za filamu, series na muziki bila kikomo.', active: true },
  { id: 'p-week', name: 'Wiki 1 (Weekly)', days: 7, price: 5000, currency: 'TZS', quality: '4K', devices: 2, badge: 'Maarufu', description: 'Siku 7 · HD & 4K · TV Casting', active: true },
  { id: 'p-month', name: 'Mwezi 1 (Monthly)', days: 30, price: 15000, currency: 'TZS', quality: '4K', devices: 3, badge: 'Bora Zaidi', description: 'Siku 30 · Bila kikomo + 4K + TV Casting', active: true },
  { id: 'p-quarter', name: 'Miezi 3 (Quarterly)', days: 90, price: 39000, currency: 'TZS', quality: '4K', devices: 4, badge: 'Okoa 13%', description: 'Siku 90 · Familia nzima · Vifaa 4', active: true },
];

interface AdItem {
  id: string;
  title: string;
  sponsor: string;
  placement: 'home_banner' | 'pre_roll' | 'between_rows' | 'adult_18';
  imageUrl: string;
  targetUrl: string;
  active: boolean;
  impressions: number;
  clicks: number;
  createdAt: string;
}

const adsList: AdItem[] = [];

interface AdminNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'promo' | 'release' | 'alert' | 'system';
  audience: 'all' | 'subscribers' | 'expired' | 'adult';
  createdAt: string;
}

const notificationsList: AdminNotification[] = [];

interface SocialLinkItem {
  id: string;
  name: string;
  url: string;
  iconUrl: string;
  handle: string;
  sortOrder: number;
  active: boolean;
  updatedAt: string;
}

const socialLinksList: SocialLinkItem[] = [];

let appSettings = {
  appName: 'Kambo Brand Tv',
  tagline: 'Movies, series, interviews and music in one place.',
  adminDp: '',
  appIcon: '',
  announcement: '',
  maintenance: false,
  allowRegistration: true,
  familyDefault: false,
  castingEnabled: true,
  adsEnabled: true,
  defaultPreviewSeconds: 10,
  paymentInfo: 'HarakaPay Mobile Money (M-Pesa / Mixx / Airtel Money / HaloPesa) & Lipa Namba',
  lipaNumber: '',
  harakaPayEnabled: true,
  harakaPayMerchantName: 'Kambo Brand Tv',
  whatsapp: 'https://www.whatsapp.com/',
  instagram: 'https://www.instagram.com/',
  tiktok: 'https://www.tiktok.com/',
  supportEmail: 'support@kambobrandtv.com',
  supportPhone: '',
  supportHours: 'Mon–Sun · 08:00 – 22:00 EAT',
  supportAddress: 'Dar es Salaam, Tanzania',
  supportNote: 'Wasiliana nasi muda wowote kwa msaada wa akaunti, malipo au maoni.',
  privacyText: '',
  termsText: '',
  termsOfUseText: '',
  brandUpdatedAt: '',
};

interface CatalogItem {
  id: string;
  title: string;
  category: string;
  genre: string;
  year: number;
  rating: string;
  quality: string;
  duration?: string;
  seasons?: string;
  match?: string;
  description: string;
  thumbnail: string;
  videoUrl: string;
  subtitleUrl?: string;
  subtitleLang?: string;
  featured: boolean;
  premium: boolean;
  price?: number;
  previewSeconds?: number;
  currency?: string;
  adult?: boolean;
  createdAt?: string;
}

const catalog: CatalogItem[] = [];

// Auth API Routes
app.post('/api/auth/register', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  }
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';

  if (rawName.length < 2 || rawName.length > 60) {
    return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
  }
  if (!EMAIL_RE.test(rawEmail) || rawEmail.length > 120) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (rawPass.length < 6 || rawPass.length > 128) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }
  if (!appSettings.allowRegistration) {
    return res.status(403).json({ error: 'New registrations are temporarily paused by Admin.' });
  }
  if (usersByEmail.has(rawEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }

  const { salt, hash } = hashPassword(rawPass);
  const user: StoredUser = {
    id: crypto.randomUUID(),
    name: rawName,
    email: rawEmail,
    salt,
    hash,
    createdAt: new Date().toISOString(),
    status: 'active',
  };
  usersByEmail.set(rawEmail, user);
  const token = createSession(user);
  return res.status(201).json({ user: publicUser(user), token });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  }
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const rawPass = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!EMAIL_RE.test(rawEmail) || rawPass.length < 1 || rawPass.length > 128) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const user = usersByEmail.get(rawEmail);
  if (!user || !verifyPassword(rawPass, user.salt, user.hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Account suspended. Contact support.' });
  }
  const token = createSession(user);
  return res.json({ user: publicUser(user), token });
});

app.post('/api/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) sessions.delete(token);
  return res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated.' });
  return res.json({ user: publicUser(user) });
});

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  (req as express.Request & { user?: StoredUser }).user = user;
  next();
}

// API Routes
app.get('/api/catalog', requireAuth, (req, res) => {
  const { category, search } = req.query;
  let items = catalog;
  if (category && category !== 'all') {
    items = items.filter(item => item.category === category);
  }
  if (search && typeof search === 'string') {
    const q = search.toLowerCase();
    items = items.filter(item => 
      item.title.toLowerCase().includes(q) || 
      item.genre.toLowerCase().includes(q) ||
      (item.description && item.description.toLowerCase().includes(q))
    );
  }
  res.json(items);
});

app.get('/api/watchlist', requireAuth, (req, res) => {
  const items = catalog.filter(item => watchlist.includes(item.id));
  res.json(items);
});

app.post('/api/watchlist', requireAuth, (req, res) => {
  const { id } = req.body;
  if (!id) return res.status(400).json({ error: 'Missing item id' });
  if (watchlist.includes(id)) {
    watchlist = watchlist.filter(itemId => itemId !== id);
  } else {
    watchlist.push(id);
  }
  res.json({ success: true, watchlist });
});

app.get('/api/history', requireAuth, (req, res) => {
  const historyWithDetails = watchHistory.map(h => ({
    ...h,
    item: catalog.find(c => c.id === h.id)
  })).filter(h => h.item);
  res.json(historyWithDetails);
});

app.post('/api/history', requireAuth, (req, res) => {
  const { id, progress } = req.body;
  if (!id) return res.status(400).json({ error: 'Missing item id' });
  const existing = watchHistory.find(h => h.id === id);
  if (existing) {
    existing.progress = progress || existing.progress;
    existing.updatedAt = new Date().toISOString();
  } else {
    watchHistory.unshift({ id, progress: progress || 0, updatedAt: new Date().toISOString() });
  }
  res.json({ success: true, watchHistory });
});

// ==================== HARAKAPAY PAYMENT GATEWAY ====================
interface HarakaPaymentTx {
  orderId: string;
  gatewayRef: string;
  userId: string;
  userEmail: string;
  userName: string;
  kind: 'plan' | 'movie';
  targetId: string;
  targetName: string;
  days: number;
  amount: number;
  currency: string;
  phone: string;
  network: string;
  status: 'pending' | 'completed' | 'failed';
  checkoutUrl: string;
  message: string;
  fulfilled: boolean;
  createdAt: string;
  updatedAt: string;
}

const harakaTransactions = new Map<string, HarakaPaymentTx>();
const unlockedMoviesByUser = new Map<string, Set<string>>();

async function resolveViewerIdentity(req: express.Request): Promise<{ userId: string; email: string; name: string; expressUser?: StoredUser } | null> {
  const sessUser = getSessionUser(req);
  if (sessUser) {
    return { userId: sessUser.id, email: sessUser.email, name: sessUser.name, expressUser: sessUser };
  }
  const bearer = getBearerToken(req);
  if (bearer && bearer.split('.').length === 3) {
    const fbUser = await verifyFirebaseUserToken(bearer);
    if (fbUser) {
      return { userId: fbUser.uid, email: fbUser.email || fbUser.uid, name: fbUser.name };
    }
  }
  return null;
}

async function fetchPublicFirestoreDoc(collectionName: string, docId: string): Promise<Record<string, unknown> | null> {
  if (!FIREBASE_PROJECT_ID || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
  const dbId = FIREBASE_DATABASE_ID || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(FIREBASE_PROJECT_ID)}/databases/${encodeURIComponent(dbId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const raw = (await r.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!raw.fields) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw.fields)) {
      if ('stringValue' in v) out[k] = v.stringValue;
      else if ('integerValue' in v) out[k] = Number(v.integerValue);
      else if ('doubleValue' in v) out[k] = Number(v.doubleValue);
      else if ('booleanValue' in v) out[k] = Boolean(v.booleanValue);
      else if ('arrayValue' in v) {
        const vals = (v.arrayValue as { values?: Array<Record<string, unknown>> })?.values || [];
        out[k] = vals.map(x => ('stringValue' in x ? x.stringValue : ''));
      }
    }
    return out;
  } catch {
    return null;
  }
}

function fulfillHarakaTransaction(tx: HarakaPaymentTx) {
  if (tx.fulfilled) return;
  tx.fulfilled = true;
  if (tx.kind === 'movie') {
    const key = tx.userEmail || tx.userId;
    if (key) {
      let set = unlockedMoviesByUser.get(key);
      if (!set) { set = new Set(); unlockedMoviesByUser.set(key, set); }
      set.add(String(tx.targetId));
    }
  } else if (tx.kind === 'plan' && tx.days > 0) {
    const targetUser = (tx.userEmail && usersByEmail.get(tx.userEmail.toLowerCase())) ||
      Array.from(usersByEmail.values()).find(u => u.id === tx.userId);
    if (targetUser) {
      const now = Date.now();
      const base = targetUser.subscriptionEndsAt && new Date(targetUser.subscriptionEndsAt).getTime() > now
        ? new Date(targetUser.subscriptionEndsAt).getTime()
        : now;
      const end = new Date(base + tx.days * 86400000);
      targetUser.subscriptionEndsAt = end.toISOString();
      targetUser.planName = tx.targetName || targetUser.planName || 'Premium';
      targetUser.subTotalDays = Math.max(tx.days, Math.ceil((end.getTime() - now) / 86400000));
      targetUser.expiredPlanName = '';
      targetUser.lastExpiredAt = null;
    }
  }
}

app.get('/api/payments/unlocked', async (req, res) => {
  const viewer = await resolveViewerIdentity(req);
  if (!viewer) return res.status(401).json({ error: 'Authentication required.' });
  const key = viewer.email || viewer.userId;
  const movieIds = Array.from(unlockedMoviesByUser.get(key) || []);
  return res.json({ unlockedMovies: movieIds, user: viewer.expressUser ? publicUser(viewer.expressUser) : null });
});

app.post('/api/payments/harapay/initiate', async (req, res) => {
  const viewer = await resolveViewerIdentity(req);
  if (!viewer) return res.status(401).json({ error: 'Sign in first to continue with payment.' });
  if (appSettings.harakaPayEnabled === false) {
    return res.status(403).json({ error: 'HarakaPay payments are currently paused by Admin.' });
  }

  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many payment requests. Please wait a moment.' });
  }

  const kind = req.body?.kind === 'movie' ? 'movie' : 'plan';
  const targetId = safeText(req.body?.targetId, 128);
  const phone255 = normalizeTzPhone(req.body?.phone);
  if (!targetId) return res.status(400).json({ error: 'Missing plan or movie selection.' });
  if (!phone255) {
    return res.status(400).json({ error: 'Enter a valid Tanzanian mobile money number (e.g. 0712345678 or 255712345678).' });
  }

  let targetName = '';
  let amount = 0;
  let currency = 'TZS';
  let days = 0;

  if (kind === 'plan') {
    const memPlan = pricePlans.find(p => p.id === targetId && p.active);
    if (memPlan) {
      targetName = memPlan.name;
      amount = Math.round(Number(memPlan.price) || 0);
      currency = memPlan.currency || 'TZS';
      days = memPlan.days;
    } else {
      const fbPlan = await fetchPublicFirestoreDoc('plans', targetId);
      if (fbPlan && fbPlan.active !== false) {
        targetName = safeText(fbPlan.name, 60) || 'Subscription';
        amount = Math.round(Number(fbPlan.price) || 0);
        const feats = Array.isArray(fbPlan.features) ? fbPlan.features : [];
        currency = String(feats[0] || 'TZS');
        days = Math.max(1, Math.round(Number(fbPlan.days) || 30));
      }
    }
    if (!targetName || amount <= 0) {
      return res.status(404).json({ error: 'Selected subscription plan not found or inactive.' });
    }
  } else {
    const memMovie = catalog.find(c => String(c.id) === targetId);
    if (memMovie) {
      targetName = memMovie.title;
      amount = Math.round(Number(memMovie.price) > 0 ? Number(memMovie.price) : (memMovie.premium ? 2000 : 0));
      currency = memMovie.currency || 'TZS';
    } else {
      const fbMovie = await fetchPublicFirestoreDoc('content', targetId);
      if (fbMovie) {
        targetName = safeText(fbMovie.title, 120) || 'Movie';
        amount = Math.round(Number(fbMovie.price) || 0);
        currency = 'TZS';
      }
    }
    if (!targetName || amount <= 0) {
      return res.status(404).json({ error: 'Paid movie not found or does not require purchase.' });
    }
  }

  const apiKey = (process.env.HARAKAPAY_API_KEY || '').trim();
  const appId = (process.env.HARAKAPAY_APP_ID || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      code: 'HARAKAPAY_NOT_CONFIGURED',
      error: 'HarakaPay API key haijawekwa kwenye Server Secrets (weka HARAKAPAY_API_KEY). Tumia Lipa Namba au wasiliana na Admin.',
    });
  }

  const orderId = `KMB-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const network = detectTzNetwork(phone255);
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.get('host') || 'localhost:3000';
  const origin = (process.env.APP_URL || `${proto}://${host}`).replace(/\/+$/, '');
  const endpoint = (process.env.HARAKAPAY_API_URL || 'https://harakapay.net/api/v1/collect').trim();

  try {
    const payload = {
      ...(appId ? { appId } : {}),
      orderId,
      reference: orderId,
      amount: String(amount),
      currency,
      phone: phone255,
      network,
      payer_name: viewer.name,
      payer_email: viewer.email,
      description: `${appSettings.harakaPayMerchantName || appSettings.appName}: ${targetName}`,
      callBackUrl: `${origin}/#/subscription`,
      notifyUrl: `${origin}/api/payments/harapay/webhook`,
    };
    const gwRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'X-API-Key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const gwData = (await gwRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!gwRes.ok) {
      return res.status(502).json({
        error: safeText(gwData.message || gwData.error || 'HarakaPay gateway rejected the payment request.', 240),
      });
    }

    const gatewayRef = safeText(gwData.transactionId || gwData.transaction_id || gwData.reference || gwData.id || orderId, 120);
    const checkoutUrl = safeHttpUrl(gwData.checkoutUrl || gwData.checkout_url || gwData.payment_url || gwData.url);
    const completed = isHarakaPaidStatus(gwData.status || gwData.payment_status);
    const nowIso = new Date().toISOString();
    const tx: HarakaPaymentTx = {
      orderId,
      gatewayRef,
      userId: viewer.userId,
      userEmail: viewer.email,
      userName: viewer.name,
      kind,
      targetId,
      targetName,
      days,
      amount,
      currency,
      phone: phone255,
      network,
      status: completed ? 'completed' : 'pending',
      checkoutUrl,
      message: safeText(gwData.message, 200) || `USSD push imetumwa kwenda ${phone255} (${network}). Weka PIN kuthibitisha malipo.`,
      fulfilled: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (tx.status === 'completed') fulfillHarakaTransaction(tx);
    harakaTransactions.set(orderId, tx);

    return res.status(201).json({
      ok: true,
      orderId: tx.orderId,
      gatewayRef: tx.gatewayRef,
      status: tx.status,
      checkoutUrl: tx.checkoutUrl,
      network: tx.network,
      phone: tx.phone,
      amount: tx.amount,
      currency: tx.currency,
      targetName: tx.targetName,
      message: tx.message,
      user: viewer.expressUser ? publicUser(viewer.expressUser) : null,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error reaching HarakaPay.';
    return res.status(502).json({ error: `HarakaPay connection failed: ${safeText(msg, 180)}` });
  }
});

app.get('/api/payments/harapay/status/:orderId', async (req, res) => {
  const viewer = await resolveViewerIdentity(req);
  if (!viewer) return res.status(401).json({ error: 'Authentication required.' });
  const tx = harakaTransactions.get(String(req.params.orderId || '').trim());
  if (!tx) return res.status(404).json({ error: 'Payment order not found.' });
  if (tx.userId !== viewer.userId && tx.userEmail !== viewer.email) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const apiKey = (process.env.HARAKAPAY_API_KEY || '').trim();
  const statusBase = (process.env.HARAKAPAY_STATUS_URL || 'https://harakapay.net/api/v1/status').trim().replace(/\/+$/, '');
  if (tx.status === 'pending' && apiKey) {
    try {
      const checkRes = await fetch(`${statusBase}/${encodeURIComponent(tx.gatewayRef || tx.orderId)}`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}`, 'X-API-Key': apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (checkRes.ok) {
        const body = (await checkRes.json().catch(() => ({}))) as Record<string, unknown>;
        const stRaw = body.status ?? body.payment_status ?? (body.data as Record<string, unknown> | undefined)?.status;
        if (isHarakaPaidStatus(stRaw)) {
          tx.status = 'completed';
          tx.updatedAt = new Date().toISOString();
          fulfillHarakaTransaction(tx);
        } else if (isHarakaFailedStatus(stRaw)) {
          tx.status = 'failed';
          tx.message = safeText(body.message, 200) || 'Payment failed or was cancelled.';
          tx.updatedAt = new Date().toISOString();
        }
      }
    } catch {}
  }

  return res.json({
    orderId: tx.orderId,
    status: tx.status,
    kind: tx.kind,
    targetId: tx.targetId,
    targetName: tx.targetName,
    amount: tx.amount,
    currency: tx.currency,
    network: tx.network,
    days: tx.days,
    message: tx.message,
    unlockedMovies: Array.from(unlockedMoviesByUser.get(viewer.email || viewer.userId) || []),
    user: viewer.expressUser ? publicUser(viewer.expressUser) : null,
  });
});

app.post('/api/payments/harapay/webhook', (req, res) => {
  const secret = (process.env.HARAKAPAY_WEBHOOK_SECRET || '').trim();
  if (secret) {
    const provided = String(
      req.headers['x-harapay-signature'] ||
      req.headers['x-webhook-secret'] ||
      req.headers.authorization?.replace(/^Bearer\s+/i, '') ||
      ''
    ).trim();
    if (!provided || !timingSafeStrEqual(provided, secret)) {
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }
  }
  const orderId = safeText(req.body?.orderId || req.body?.reference || req.body?.order_id, 128);
  const rawStatus = req.body?.status ?? req.body?.payment_status;
  if (!orderId) return res.status(400).json({ error: 'Missing orderId.' });
  const tx = harakaTransactions.get(orderId);
  if (!tx) return res.status(404).json({ error: 'Order not found.' });
  if (isHarakaPaidStatus(rawStatus)) {
    tx.status = 'completed';
    tx.updatedAt = new Date().toISOString();
    fulfillHarakaTransaction(tx);
  } else if (isHarakaFailedStatus(rawStatus)) {
    tx.status = 'failed';
    tx.updatedAt = new Date().toISOString();
  }
  return res.json({ ok: true, orderId: tx.orderId, status: tx.status });
});

// AI Guide Bot endpoint using Gemini SDK
app.post('/api/ai/chat', requireAuth, async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

    if (!process.env.GEMINI_API_KEY) {
      return res.json({
        reply: "Hello! I am your Kambo Brand Tv Guide. It looks like the GEMINI_API_KEY is not configured yet, but I recommend checking out 'The Kambo Chronicles' or 'Swahili Empire'!"
      });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `You are Bot, the friendly, knowledgeable AI streaming guide for Kambo Brand Tv. Kambo Brand Tv features movies, series, Bongo movies (Swahili dramas), music videos, and live TV. Help the user discover shows, recommend what to watch based on their mood, or explain plots. User query: ${prompt}`
            }
          ]
        }
      ]
    });

    res.json({ reply: response.text || "Enjoy streaming on Kambo Brand Tv!" });
  } catch (error: any) {
    console.error('AI Chat Error:', error);
    res.status(500).json({ error: error.message || 'AI service error' });
  }
});

// Viewer bootstrap endpoint (reflects live Admin uploads, 18+ items, categories, price plans, ads & notifications)
app.get('/api/viewer/config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    settings: appSettings,
    categories: categories.filter(c => c.visible).map(c => c.name),
    plans: pricePlans.filter(p => p.active),
    ads: appSettings.adsEnabled ? adsList.filter(a => a.active) : [],
    notifications: notificationsList,
    socialLinks: socialLinksList.filter(s => s.active).sort((a, b) => a.sortOrder - b.sortOrder),
    customCatalog: catalog.filter(c => c.id.startsWith('v-') || !!c.adult),
  });
});

// Serve uploaded media safely with nosniff
app.use('/uploads', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(UPLOAD_DIR));

// ==================== ADMIN AUTH & API ROUTES ====================
app.get('/api/admin/auth/status', (_req, res) => {
  const envAdmin = getEnvAdmin();
  res.json({
    needsSetup: !envAdmin && !claimedAdmin,
    envConfigured: !!envAdmin,
    openPreview: isAdminOpenPreview(),
  });
});

app.post('/api/admin/auth/setup', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  }
  if (getEnvAdmin() || claimedAdmin) {
    return res.status(409).json({ error: 'Admin account is already configured.' });
  }
  const email = safeText(req.body?.email, 120).toLowerCase();
  if (email !== 'kambobrandtv@gmail.com') {
    return res.status(401).json({ error: 'Only kambobrandtv@gmail.com is authorized as admin.' });
  }
  const name = safeText(req.body?.name, 60) || 'Admin';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid admin email.' });
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
  }
  const { salt, hash } = hashPassword(password);
  claimedAdmin = { email, name, salt, hash };
  const token = createAdminSession(email, name);
  return res.status(201).json({ admin: { email, name }, token });
});

app.post('/api/admin/auth/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  }
  const email = safeText(req.body?.email, 120).toLowerCase();
  if (email !== 'kambobrandtv@gmail.com') {
    return res.status(401).json({ error: 'Only kambobrandtv@gmail.com is authorized as admin.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!EMAIL_RE.test(email) || password.length < 1 || password.length > 128) {
    return res.status(401).json({ error: 'Invalid admin credentials.' });
  }

  const envAdmin = getEnvAdmin();
  if (envAdmin) {
    const emailOk = timingSafeStrEqual(email, envAdmin.email);
    const passOk = timingSafeStrEqual(password, envAdmin.password);
    if (!emailOk || !passOk) return res.status(401).json({ error: 'Invalid admin credentials.' });
    const token = createAdminSession(envAdmin.email, envAdmin.name);
    return res.json({ admin: { email: envAdmin.email, name: envAdmin.name }, token });
  }

  if (!claimedAdmin) {
    return res.status(409).json({ error: 'Admin account not set up yet. Complete first-run setup.' });
  }
  const emailOk = timingSafeStrEqual(email, claimedAdmin.email);
  const passOk = verifyPassword(password, claimedAdmin.salt, claimedAdmin.hash);
  if (!emailOk || !passOk) return res.status(401).json({ error: 'Invalid admin credentials.' });
  const token = createAdminSession(claimedAdmin.email, claimedAdmin.name);
  return res.json({ admin: { email: claimedAdmin.email, name: claimedAdmin.name }, token });
});

app.post('/api/admin/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) adminSessions.delete(token);
  res.json({ ok: true });
});

app.get('/api/admin/auth/me', requireAdmin, (req, res) => {
  const admin = (req as express.Request & { admin?: { email: string; name: string } }).admin!;
  res.json({ admin: { email: admin.email, name: admin.name } });
});

// Dashboard stats
app.get('/api/admin/stats', requireAdmin, (_req, res) => {
  sweepExpiredSubscriptions();
  const now = Date.now();
  const users = Array.from(usersByEmail.values());
  const activeSubs = users.filter(u => u.role === 'full_access' || (u.subscriptionEndsAt && new Date(u.subscriptionEndsAt).getTime() > now)).length;
  const fullAccessUsers = users.filter(u => u.role === 'full_access').length;
  const activeSessions = Array.from(sessions.values()).filter(s => s.expiresAt > now).length;
  const withVideo = catalog.filter(c => !!c.videoUrl).length;
  const adultCount = catalog.filter(c => !!c.adult || c.category === '18+').length;
  const categoryBreakdown = [
    ...categories.map(c => ({ name: c.name, count: catalog.filter(i => !i.adult && i.category === c.name).length })),
    { name: '18+ Page', count: adultCount },
  ];
  res.json({
    totalUsers: users.length,
    activeSubscriptions: activeSubs,
    fullAccessUsers,
    autoEnderActive: true,
    activeSessions,
    totalContent: catalog.length,
    videosConnected: withVideo,
    adultCount,
    premiumContent: catalog.filter(c => c.premium).length,
    totalCategories: categories.length,
    activePlans: pricePlans.filter(p => p.active).length,
    activeAds: adsList.filter(a => a.active).length,
    totalNotifications: notificationsList.length,
    categoryBreakdown,
    recentUsers: users
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5)
      .map(publicUser),
  });
});

// Upload Center: binary file upload to Cloudflare R2 (when configured) or local /uploads fallback
app.post(
  '/api/admin/upload',
  requireAdmin,
  express.raw({ type: ['video/*', 'image/*', 'text/vtt', 'application/octet-stream'], limit: '150mb' }),
  async (req, res) => {
    const rawName = typeof req.query?.filename === 'string' ? req.query.filename : 'file';
    let ext = path.extname(rawName).toLowerCase();
    if (!ext) {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (ct.includes('png')) ext = '.png';
      else if (ct.includes('webp')) ext = '.webp';
      else if (ct.includes('gif')) ext = '.gif';
      else if (ct.includes('avif')) ext = '.avif';
      else if (ct.includes('jpeg') || ct.includes('jpg')) ext = '.jpg';
      else if (ct.includes('webm')) ext = '.webm';
      else if (ct.includes('quicktime')) ext = '.mov';
      else if (ct.includes('vtt')) ext = '.vtt';
      else if (ct.includes('video')) ext = '.mp4';
    }
    if (!ALLOWED_UPLOAD_EXT.has(ext)) {
      return res.status(400).json({ error: 'Unsupported file type. Allowed: mp4, webm, mov, m4v, mkv, jpg, png, webp, gif, vtt.' });
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) return res.status(400).json({ error: 'Empty file upload.' });
    const safeFile = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;

    const r2 = getR2Config();
    if (r2) {
      try {
        const client = new S3Client({
          region: 'auto',
          endpoint: r2.endpoint,
          credentials: {
            accessKeyId: r2.accessKeyId,
            secretAccessKey: r2.secretAccessKey,
          },
        });
        const key = `kambo-uploads/${safeFile}`;
        await client.send(new PutObjectCommand({
          Bucket: r2.bucket,
          Key: key,
          Body: buf,
          ContentType: extToMime(ext),
        }));
        r2UsageCache = null;
        return res.status(201).json({
          url: `${r2.publicUrl}/${key}`,
          size: buf.length,
          ext,
          storage: 'r2',
        });
      } catch (err) {
        console.error('R2 upload error:', err);
        return res.status(502).json({ error: 'Cloudflare R2 upload failed. Check R2 credentials and bucket CORS.' });
      }
    }

    const dest = path.resolve(UPLOAD_DIR, safeFile);
    if (!dest.startsWith(UPLOAD_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload path.' });
    }
    fs.writeFileSync(dest, buf);
    return res.status(201).json({
      url: '/uploads/' + safeFile,
      size: buf.length,
      ext,
      storage: 'local',
    });
  }
);

app.get('/api/admin/content', requireAdmin, (_req, res) => {
  res.json({ items: catalog, categories: categories.map(c => c.name) });
});

app.post('/api/admin/content', requireAdmin, (req, res) => {
  const title = safeText(req.body?.title, 120);
  const rawCategory = safeText(req.body?.category, 60);
  const isAdult = !!req.body?.adult || rawCategory === '18+';
  const category = isAdult ? (rawCategory && rawCategory !== '18+' ? rawCategory : '18+ Adult') : rawCategory;

  if (title.length < 2) return res.status(400).json({ error: 'Title must be at least 2 characters.' });
  if (!category) return res.status(400).json({ error: 'Category is required.' });
  if (!isAdult && !categories.some(c => c.name.toLowerCase() === category.toLowerCase())) {
    categories.push({ id: 'cat-' + crypto.randomBytes(3).toString('hex'), name: category, visible: true });
  }

  const videoUrl = safeMediaUrl(req.body?.videoUrl);
  const thumbnail = safeMediaUrl(req.body?.thumbnail);
  const subtitleUrl = safeMediaUrl(req.body?.subtitleUrl);
  if (req.body?.videoUrl && !videoUrl) return res.status(400).json({ error: 'Video URL must be https://, http://, or an uploaded file.' });
  if (req.body?.thumbnail && !thumbnail) return res.status(400).json({ error: 'Poster URL must be https://, http://, or an uploaded image.' });
  if (req.body?.subtitleUrl && !subtitleUrl) return res.status(400).json({ error: 'Subtitle URL must be https://, http://, or an uploaded .vtt file.' });

  const yearNum = Number(req.body?.year);
  const rawPrice = req.body?.price;
  const priceNum = rawPrice === '' || rawPrice === null || rawPrice === undefined ? 0 : Number(rawPrice);
  const price = Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum) : 0;
  const currency = ['TZS', 'KES', 'USD'].includes(req.body?.currency) ? req.body.currency : 'TZS';
  const rawPrev = req.body?.previewSeconds;
  const prevNum = rawPrev === '' || rawPrev === null || rawPrev === undefined ? 0 : Number(rawPrev);
  const previewSeconds = Number.isFinite(prevNum) && prevNum > 0 ? Math.min(3600, Math.round(prevNum)) : 0;
  const item: CatalogItem = {
    id: 'v-' + crypto.randomBytes(4).toString('hex'),
    title,
    category,
    genre: safeText(req.body?.genre, 80) || (isAdult ? '18+ Thriller / Drama' : 'General'),
    year: Number.isFinite(yearNum) && yearNum >= 1950 && yearNum <= 2100 ? Math.round(yearNum) : new Date().getFullYear(),
    rating: isAdult ? '18+' : (safeText(req.body?.rating, 16) || 'PG-13'),
    quality: ['360p', '480p', '720p', 'HD', '1080p', '4K'].includes(req.body?.quality) ? req.body.quality : 'HD',
    duration: safeText(req.body?.duration, 32) || '',
    description: safeText(req.body?.description, 1000) || '',
    thumbnail,
    videoUrl,
    subtitleUrl,
    subtitleLang: safeText(req.body?.subtitleLang, 10) || 'sw',
    featured: !!req.body?.featured,
    premium: price > 0,
    price,
    previewSeconds,
    currency,
    adult: isAdult,
    createdAt: new Date().toISOString(),
  };
  catalog.unshift(item);
  return res.status(201).json({ item });
});

app.put('/api/admin/content/:id', requireAdmin, (req, res) => {
  const idx = catalog.findIndex(c => c.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Content item not found.' });
  const existing = catalog[idx];

  const nextVideo = req.body?.videoUrl !== undefined ? safeMediaUrl(req.body.videoUrl) : existing.videoUrl;
  const nextThumb = req.body?.thumbnail !== undefined ? safeMediaUrl(req.body.thumbnail) : existing.thumbnail;
  const nextSub = req.body?.subtitleUrl !== undefined ? safeMediaUrl(req.body.subtitleUrl) : (existing.subtitleUrl || '');
  if (req.body?.videoUrl && !nextVideo) return res.status(400).json({ error: 'Video URL must be https://, http://, or an uploaded file.' });
  if (req.body?.thumbnail && !nextThumb) return res.status(400).json({ error: 'Poster URL must be https://, http://, or an uploaded image.' });
  if (req.body?.subtitleUrl && !nextSub) return res.status(400).json({ error: 'Subtitle URL must be https://, http://, or an uploaded .vtt file.' });

  const nextAdult = req.body?.adult !== undefined ? !!req.body.adult : !!existing.adult;
  const rawCat = req.body?.category !== undefined ? safeText(req.body.category, 60) : existing.category;
  const nextCat = nextAdult ? (rawCat === '18+' ? '18+ Adult' : rawCat || '18+ Adult') : (rawCat || existing.category);
  if (!nextAdult && nextCat && !categories.some(c => c.name.toLowerCase() === nextCat.toLowerCase())) {
    categories.push({ id: 'cat-' + crypto.randomBytes(3).toString('hex'), name: nextCat, visible: true });
  }
  const yearNum = req.body?.year !== undefined ? Number(req.body.year) : existing.year;
  let nextPrice = existing.price ?? (existing.premium ? 2000 : 0);
  if (req.body?.price !== undefined) {
    const rawP = req.body.price;
    const numP = rawP === '' || rawP === null ? 0 : Number(rawP);
    nextPrice = Number.isFinite(numP) && numP > 0 ? Math.round(numP) : 0;
  }
  const nextCurrency = req.body?.currency && ['TZS', 'KES', 'USD'].includes(req.body.currency) ? req.body.currency : (existing.currency || 'TZS');
  let nextPreviewSeconds = existing.previewSeconds ?? 0;
  if (req.body?.previewSeconds !== undefined) {
    const rawPrev = req.body.previewSeconds;
    const prevNum = rawPrev === '' || rawPrev === null ? 0 : Number(rawPrev);
    nextPreviewSeconds = Number.isFinite(prevNum) && prevNum > 0 ? Math.min(3600, Math.round(prevNum)) : 0;
  }

  const updated: CatalogItem = {
    ...existing,
    title: req.body?.title !== undefined ? safeText(req.body.title, 120) || existing.title : existing.title,
    category: nextCat,
    genre: req.body?.genre !== undefined ? safeText(req.body.genre, 80) : existing.genre,
    year: Number.isFinite(yearNum) && yearNum >= 1950 && yearNum <= 2100 ? Math.round(yearNum) : existing.year,
    rating: nextAdult ? '18+' : (req.body?.rating !== undefined ? safeText(req.body.rating, 16) : existing.rating),
    quality: req.body?.quality && ['360p', '480p', '720p', 'HD', '1080p', '4K'].includes(req.body.quality) ? req.body.quality : existing.quality,
    duration: req.body?.duration !== undefined ? safeText(req.body.duration, 32) : existing.duration,
    description: req.body?.description !== undefined ? safeText(req.body.description, 1000) : existing.description,
    thumbnail: nextThumb,
    videoUrl: nextVideo,
    subtitleUrl: nextSub,
    subtitleLang: req.body?.subtitleLang !== undefined ? safeText(req.body.subtitleLang, 10) : existing.subtitleLang,
    featured: req.body?.featured !== undefined ? !!req.body.featured : existing.featured,
    premium: nextPrice > 0,
    price: nextPrice,
    previewSeconds: nextPreviewSeconds,
    currency: nextCurrency,
    adult: nextAdult,
  };
  catalog[idx] = updated;
  return res.json({ item: updated });
});

app.delete('/api/admin/content/:id', requireAdmin, (req, res) => {
  const idx = catalog.findIndex(c => c.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Content item not found.' });
  catalog.splice(idx, 1);
  return res.json({ ok: true });
});

// Platform Center: Categories (Create, Edit/Rename, Reorder, Toggle, Delete)
app.get('/api/admin/categories', requireAdmin, (_req, res) => {
  res.json({
    categories: categories.map(c => ({
      ...c,
      count: catalog.filter(item => !item.adult && item.category === c.name).length,
    })),
  });
});

app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const name = safeText(req.body?.name, 48);
  if (name.length < 2) return res.status(400).json({ error: 'Category name must be at least 2 characters.' });
  if (categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
    return res.status(409).json({ error: 'Category already exists.' });
  }
  const cat: CategoryItem = { id: 'cat-' + crypto.randomBytes(3).toString('hex'), name, visible: true };
  categories.push(cat);
  return res.status(201).json({ category: cat });
});

app.put('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const cat = categories.find(c => c.id === req.params.id || c.name === decodeURIComponent(req.params.id));
  if (!cat) return res.status(404).json({ error: 'Category not found.' });
  const oldName = cat.name;
  if (req.body?.name !== undefined) {
    const nextName = safeText(req.body.name, 48);
    if (nextName.length < 2) return res.status(400).json({ error: 'Category name must be at least 2 characters.' });
    if (categories.some(c => c.id !== cat.id && c.name.toLowerCase() === nextName.toLowerCase())) {
      return res.status(409).json({ error: 'Another category already uses this name.' });
    }
    cat.name = nextName;
    catalog.forEach(item => {
      if (!item.adult && item.category === oldName) item.category = nextName;
    });
  }
  if (req.body?.visible !== undefined) cat.visible = !!req.body.visible;
  if (req.body?.move === 'up' || req.body?.move === 'down') {
    const idx = categories.indexOf(cat);
    const swap = req.body.move === 'up' ? idx - 1 : idx + 1;
    if (swap >= 0 && swap < categories.length) {
      [categories[idx], categories[swap]] = [categories[swap], categories[idx]];
    }
  }
  return res.json({ category: cat });
});

app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const target = decodeURIComponent(req.params.id);
  const idx = categories.findIndex(c => c.id === target || c.name === target);
  if (idx < 0) return res.status(404).json({ error: 'Category not found.' });
  const name = categories[idx].name;
  if (catalog.some(c => !c.adult && c.category === name)) {
    return res.status(409).json({ error: 'Move or delete videos inside this category first.' });
  }
  categories.splice(idx, 1);
  return res.json({ ok: true });
});

// Users Page
app.get('/api/admin/users', requireAdmin, (_req, res) => {
  sweepExpiredSubscriptions();
  const list = Array.from(usersByEmail.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(publicUser);
  res.json({ users: list });
});

app.post('/api/admin/users', requireAdmin, (req, res) => {
  const name = safeText(req.body?.name, 60);
  const email = safeText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const days = Number(req.body?.days) || 0;
  const role: UserRole = ['user', 'full_access', 'admin'].includes(req.body?.role) ? req.body.role : 'user';
  if (name.length < 2) return res.status(400).json({ error: 'Name must be at least 2 characters.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (password.length < 6 || password.length > 128) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (usersByEmail.has(email)) return res.status(409).json({ error: 'User with this email already exists.' });
  const { salt, hash } = hashPassword(password);
  const user: StoredUser = {
    id: crypto.randomUUID(),
    name,
    email,
    salt,
    hash,
    createdAt: new Date().toISOString(),
    role,
    status: 'active',
  };
  if (days > 0) {
    const clamped = Math.min(Math.round(days), 3650);
    user.subscriptionEndsAt = new Date(Date.now() + clamped * 86400000).toISOString();
    user.planName = safeText(req.body?.planName, 40) || 'Premium';
    user.subTotalDays = clamped;
  }
  usersByEmail.set(email, user);
  return res.status(201).json({ user: publicUser(user) });
});

app.put('/api/admin/users/:id', requireAdmin, (req, res) => {
  const target = Array.from(usersByEmail.values()).find(u => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (req.body?.role && ['user', 'full_access', 'admin'].includes(req.body.role)) {
    target.role = req.body.role;
  }
  if (req.body?.status === 'suspended' || req.body?.status === 'active') {
    target.status = req.body.status;
    if (target.status === 'suspended') {
      for (const [tk, sess] of sessions.entries()) {
        if (sess.email === target.email) sessions.delete(tk);
      }
    }
  }
  const action = req.body?.action;
  if (action === 'revoke' || req.body?.days === 0 || req.body?.days === '0') {
    target.planName = '';
    target.subscriptionEndsAt = null;
    target.subTotalDays = 30;
    target.expiredPlanName = '';
    target.lastExpiredAt = null;
  } else if (req.body?.days !== undefined && req.body?.days !== '') {
    const daysRaw = Number(req.body.days);
    if (!Number.isFinite(daysRaw) || daysRaw < 1 || daysRaw > 3650) {
      return res.status(400).json({ error: 'Days must be between 1 and 3650.' });
    }
    const days = Math.round(daysRaw);
    const now = Date.now();
    const base = target.subscriptionEndsAt && new Date(target.subscriptionEndsAt).getTime() > now && action === 'extend'
      ? new Date(target.subscriptionEndsAt).getTime()
      : now;
    const end = new Date(base + days * 86400000);
    target.subscriptionEndsAt = end.toISOString();
    target.planName = safeText(req.body?.planName, 40) || target.planName || (days <= 1 ? 'Day Pass' : days <= 7 ? 'Weekly' : days <= 31 ? 'Monthly' : days <= 93 ? 'Quarterly' : 'Premium');
    target.subTotalDays = Math.max(days, Math.ceil((end.getTime() - now) / 86400000));
    target.expiredPlanName = '';
    target.lastExpiredAt = null;
  } else if (req.body?.planName !== undefined && target.subscriptionEndsAt) {
    target.planName = safeText(req.body.planName, 40) || target.planName;
  }
  return res.json({ user: publicUser(target) });
});

app.put('/api/admin/users/:id/status', requireAdmin, (req, res) => {
  const target = Array.from(usersByEmail.values()).find(u => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  target.status = req.body?.status === 'suspended' ? 'suspended' : 'active';
  if (target.status === 'suspended') {
    for (const [tk, sess] of sessions.entries()) {
      if (sess.email === target.email) sessions.delete(tk);
    }
  }
  return res.json({ user: publicUser(target) });
});

app.put('/api/admin/users/:id/subscription', requireAdmin, (req, res) => {
  const target = Array.from(usersByEmail.values()).find(u => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const daysRaw = Number(req.body?.days);
  const action = req.body?.action;
  if (action === 'revoke' || daysRaw === 0) {
    target.planName = '';
    target.subscriptionEndsAt = null;
    target.subTotalDays = 30;
    target.expiredPlanName = '';
    target.lastExpiredAt = null;
    return res.json({ user: publicUser(target) });
  }
  if (!Number.isFinite(daysRaw) || daysRaw < 1 || daysRaw > 3650) {
    return res.status(400).json({ error: 'Days must be between 1 and 3650.' });
  }
  const days = Math.round(daysRaw);
  const now = Date.now();
  const base = target.subscriptionEndsAt && new Date(target.subscriptionEndsAt).getTime() > now && action === 'extend'
    ? new Date(target.subscriptionEndsAt).getTime()
    : now;
  const end = new Date(base + days * 86400000);
  target.subscriptionEndsAt = end.toISOString();
  target.planName = safeText(req.body?.planName, 40) || (days <= 1 ? 'Day Pass' : days <= 7 ? 'Weekly' : days <= 31 ? 'Monthly' : days <= 93 ? 'Quarterly' : 'Premium');
  target.subTotalDays = Math.max(days, Math.ceil((end.getTime() - now) / 86400000));
  target.expiredPlanName = '';
  target.lastExpiredAt = null;
  return res.json({ user: publicUser(target) });
});

app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  const target = Array.from(usersByEmail.values()).find(u => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  usersByEmail.delete(target.email);
  for (const [tk, sess] of sessions.entries()) {
    if (sess.email === target.email) sessions.delete(tk);
  }
  return res.json({ ok: true });
});

// Price Center: Plans CRUD
app.get('/api/admin/plans', requireAdmin, (_req, res) => {
  res.json({
    plans: pricePlans,
    paymentInfo: appSettings.paymentInfo,
    lipaNumber: appSettings.lipaNumber,
    harakaPayEnabled: appSettings.harakaPayEnabled,
    harakaPayMerchantName: appSettings.harakaPayMerchantName,
  });
});

app.post('/api/admin/plans', requireAdmin, (req, res) => {
  const name = safeText(req.body?.name, 60);
  const days = Number(req.body?.days);
  const price = Number(req.body?.price);
  if (name.length < 2) return res.status(400).json({ error: 'Plan name must be at least 2 characters.' });
  if (!Number.isFinite(days) || days < 1 || days > 3650) return res.status(400).json({ error: 'Days must be 1–3650.' });
  if (!Number.isFinite(price) || price < 0 || price > 100000000) return res.status(400).json({ error: 'Invalid price.' });
  const plan: PricePlan = {
    id: 'p-' + crypto.randomBytes(4).toString('hex'),
    name,
    days: Math.round(days),
    price: Math.round(price),
    currency: ['TZS', 'USD', 'KES'].includes(req.body?.currency) ? req.body.currency : 'TZS',
    quality: ['HD', '4K', 'Full HD'].includes(req.body?.quality) ? req.body.quality : 'HD',
    devices: Math.min(Math.max(Number(req.body?.devices) || 1, 1), 10),
    badge: safeText(req.body?.badge, 24),
    description: safeText(req.body?.description, 200),
    active: req.body?.active !== false,
  };
  pricePlans.push(plan);
  return res.status(201).json({ plan });
});

app.put('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const plan = pricePlans.find(p => p.id === req.params.id);
  if (!plan) return res.status(404).json({ error: 'Plan not found.' });
  if (req.body?.name !== undefined) plan.name = safeText(req.body.name, 60) || plan.name;
  if (req.body?.days !== undefined && Number.isFinite(Number(req.body.days)) && Number(req.body.days) >= 1) {
    plan.days = Math.min(Math.round(Number(req.body.days)), 3650);
  }
  if (req.body?.price !== undefined && Number.isFinite(Number(req.body.price)) && Number(req.body.price) >= 0) {
    plan.price = Math.round(Number(req.body.price));
  }
  if (req.body?.currency && ['TZS', 'USD', 'KES'].includes(req.body.currency)) plan.currency = req.body.currency;
  if (req.body?.quality && ['HD', '4K', 'Full HD'].includes(req.body.quality)) plan.quality = req.body.quality;
  if (req.body?.devices !== undefined) plan.devices = Math.min(Math.max(Number(req.body.devices) || 1, 1), 10);
  if (req.body?.badge !== undefined) plan.badge = safeText(req.body.badge, 24);
  if (req.body?.description !== undefined) plan.description = safeText(req.body.description, 200);
  if (req.body?.active !== undefined) plan.active = !!req.body.active;
  return res.json({ plan });
});

app.delete('/api/admin/plans/:id', requireAdmin, (req, res) => {
  const idx = pricePlans.findIndex(p => p.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Plan not found.' });
  pricePlans.splice(idx, 1);
  return res.json({ ok: true });
});

// Public Render Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    status: appSettings.maintenance ? 'maintenance' : 'healthy',
    r2Configured: !!getR2Config(),
    timestamp: new Date().toISOString(),
  });
});

// App Health Center
app.get('/api/admin/health', requireAdmin, async (_req, res) => {
  const mem = process.memoryUsage();
  const now = Date.now();
  let uploadBytes = 0;
  let uploadCount = 0;
  try {
    for (const f of fs.readdirSync(UPLOAD_DIR)) {
      const st = fs.statSync(path.join(UPLOAD_DIR, f));
      if (st.isFile()) { uploadCount++; uploadBytes += st.size; }
    }
  } catch {}
  const r2Cfg = getR2Config();
  const rawR2Quota = (process.env.R2_QUOTA_GB || '').trim();
  const parsedR2Quota = rawR2Quota ? Number(rawR2Quota) : undefined;
  const rawLocalQuota = (process.env.LOCAL_QUOTA_GB || '').trim();
  const parsedLocalQuota = rawLocalQuota ? Number(rawLocalQuota) : undefined;

  let storage;
  if (r2Cfg) {
    const r2Stats = await measureR2BucketUsage(r2Cfg);
    storage = buildStorageSummary({
      provider: 'r2',
      bucket: r2Cfg.bucket,
      objectCount: r2Stats.objectCount,
      usedBytes: r2Stats.usedBytes,
      quotaGB: parsedR2Quota !== undefined && Number.isFinite(parsedR2Quota) ? parsedR2Quota : undefined,
      localCount: uploadCount,
      localBytes: uploadBytes,
      error: r2Stats.error,
    });
  } else {
    storage = buildStorageSummary({
      provider: 'local',
      objectCount: uploadCount,
      usedBytes: uploadBytes,
      quotaGB: parsedLocalQuota !== undefined && Number.isFinite(parsedLocalQuota) ? parsedLocalQuota : undefined,
      localCount: uploadCount,
      localBytes: uploadBytes,
    });
  }

  const missingVideo = catalog.filter(c => !c.videoUrl);
  const missingThumb = catalog.filter(c => !c.thumbnail);
  res.json({
    status: appSettings.maintenance ? 'maintenance' : 'healthy',
    serverStatus: 'online',
    uptimeSec: Math.round(process.uptime()),
    nodeVersion: process.version,
    platform: process.platform,
    memoryMB: {
      rss: Math.round(mem.rss / 1048576),
      heapUsed: Math.round(mem.heapUsed / 1048576),
      heapTotal: Math.round(mem.heapTotal / 1048576),
    },
    sessions: {
      users: Array.from(sessions.values()).filter(s => s.expiresAt > now).length,
      admins: Array.from(adminSessions.values()).filter(s => s.expiresAt > now).length,
    },
    uploads: { count: uploadCount, totalMB: +(uploadBytes / 1048576).toFixed(2) },
    storage,
    services: {
      expressApi: true,
      viewerRoute: fs.existsSync(viewerHtmlDev),
      adminRoute: fs.existsSync(adminHtmlDev),
      adminPath: '/' + SECRET_ADMIN_PATH,
      geminiAiKey: !!process.env.GEMINI_API_KEY,
      harakaPayConfigured: !!process.env.HARAKAPAY_API_KEY,
      adminAuthLocked: !isAdminOpenPreview(),
      r2Storage: !!r2Cfg,
      r2Bucket: r2Cfg ? r2Cfg.bucket : '',
    },
    catalogHealth: {
      total: catalog.length,
      readyVideos: catalog.length - missingVideo.length,
      missingVideoCount: missingVideo.length,
      missingPosterCount: missingThumb.length,
      adultCount: catalog.filter(c => !!c.adult).length,
    },
    timestamp: new Date().toISOString(),
  });
});

// Ads & Notification Center
app.get('/api/admin/ads', requireAdmin, (_req, res) => {
  res.json({ ads: adsList });
});

app.post('/api/admin/ads', requireAdmin, (req, res) => {
  const title = safeText(req.body?.title, 120);
  const sponsor = safeText(req.body?.sponsor, 60) || 'Sponsor';
  if (title.length < 2) return res.status(400).json({ error: 'Ad title must be at least 2 characters.' });
  const imageUrl = safeMediaUrl(req.body?.imageUrl);
  const targetUrl = safeHttpUrl(req.body?.targetUrl);
  if (req.body?.imageUrl && !imageUrl) return res.status(400).json({ error: 'Invalid image URL.' });
  if (req.body?.targetUrl && !targetUrl) return res.status(400).json({ error: 'Target link must start with https:// or http://.' });
  const placement = ['home_banner', 'pre_roll', 'between_rows', 'adult_18'].includes(req.body?.placement) ? req.body.placement : 'home_banner';
  const ad: AdItem = {
    id: 'ad-' + crypto.randomBytes(4).toString('hex'),
    title,
    sponsor,
    placement,
    imageUrl,
    targetUrl,
    active: req.body?.active !== false,
    impressions: 0,
    clicks: 0,
    createdAt: new Date().toISOString(),
  };
  adsList.unshift(ad);
  return res.status(201).json({ ad });
});

app.put('/api/admin/ads/:id', requireAdmin, (req, res) => {
  const ad = adsList.find(a => a.id === req.params.id);
  if (!ad) return res.status(404).json({ error: 'Ad not found.' });
  if (req.body?.title !== undefined) ad.title = safeText(req.body.title, 120) || ad.title;
  if (req.body?.sponsor !== undefined) ad.sponsor = safeText(req.body.sponsor, 60) || ad.sponsor;
  if (req.body?.placement && ['home_banner', 'pre_roll', 'between_rows', 'adult_18'].includes(req.body.placement)) {
    ad.placement = req.body.placement;
  }
  if (req.body?.imageUrl !== undefined) ad.imageUrl = safeMediaUrl(req.body.imageUrl);
  if (req.body?.targetUrl !== undefined) ad.targetUrl = safeHttpUrl(req.body.targetUrl);
  if (req.body?.active !== undefined) ad.active = !!req.body.active;
  return res.json({ ad });
});

app.delete('/api/admin/ads/:id', requireAdmin, (req, res) => {
  const idx = adsList.findIndex(a => a.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Ad not found.' });
  adsList.splice(idx, 1);
  return res.json({ ok: true });
});

app.get('/api/admin/notifications', requireAdmin, (_req, res) => {
  res.json({ notifications: notificationsList, announcement: appSettings.announcement });
});

app.post('/api/admin/notifications', requireAdmin, (req, res) => {
  const title = safeText(req.body?.title, 100);
  const message = safeText(req.body?.message, 400);
  if (title.length < 2 || message.length < 2) {
    return res.status(400).json({ error: 'Title and message are required.' });
  }
  const type = ['info', 'promo', 'release', 'alert'].includes(req.body?.type) ? req.body.type : 'info';
  const audience = ['all', 'subscribers', 'expired', 'adult'].includes(req.body?.audience) ? req.body.audience : 'all';
  const note: AdminNotification = {
    id: 'n-' + crypto.randomBytes(4).toString('hex'),
    title,
    message,
    type,
    audience,
    createdAt: new Date().toISOString(),
  };
  notificationsList.unshift(note);
  if (req.body?.pinAnnouncement) {
    appSettings.announcement = `${title}: ${message}`.slice(0, 400);
  }
  return res.status(201).json({ notification: note });
});

app.delete('/api/admin/notifications/:id', requireAdmin, (req, res) => {
  const idx = notificationsList.findIndex(n => n.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Notification not found.' });
  notificationsList.splice(idx, 1);
  return res.json({ ok: true });
});

// Contacts Center: Social Media Channels CRUD
app.get('/api/admin/social', requireAdmin, (_req, res) => {
  const sorted = socialLinksList.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  res.json({ socialLinks: sorted });
});

app.post('/api/admin/social', requireAdmin, (req, res) => {
  const name = safeText(req.body?.name, 60);
  const url = safeHttpUrl(req.body?.url);
  if (!name) return res.status(400).json({ error: 'Platform name is required.' });
  if (!url) return res.status(400).json({ error: 'Valid link URL (https://...) is required.' });
  const iconUrl = req.body?.iconUrl ? safeMediaUrl(req.body.iconUrl) : '';
  const item: SocialLinkItem = {
    id: 'soc-' + crypto.randomBytes(4).toString('hex'),
    name,
    url,
    iconUrl,
    handle: safeText(req.body?.handle, 100),
    sortOrder: Number.isFinite(Number(req.body?.sortOrder)) ? Math.max(0, Math.min(1000, Math.round(Number(req.body.sortOrder)))) : socialLinksList.length,
    active: req.body?.active !== false,
    updatedAt: new Date().toISOString(),
  };
  socialLinksList.push(item);
  return res.status(201).json({ socialLink: item });
});

app.put('/api/admin/social/:id', requireAdmin, (req, res) => {
  const item = socialLinksList.find(s => s.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Social media item not found.' });
  if (req.body?.name !== undefined) item.name = safeText(req.body.name, 60) || item.name;
  if (req.body?.url !== undefined) {
    const u = safeHttpUrl(req.body.url);
    if (!u) return res.status(400).json({ error: 'Valid link URL (https://...) is required.' });
    item.url = u;
  }
  if (req.body?.iconUrl !== undefined) item.iconUrl = safeMediaUrl(req.body.iconUrl);
  if (req.body?.handle !== undefined) item.handle = safeText(req.body.handle, 100);
  if (req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) {
    item.sortOrder = Math.max(0, Math.min(1000, Math.round(Number(req.body.sortOrder))));
  }
  if (req.body?.active !== undefined) item.active = !!req.body.active;
  item.updatedAt = new Date().toISOString();
  return res.json({ socialLink: item });
});

app.delete('/api/admin/social/:id', requireAdmin, (req, res) => {
  const idx = socialLinksList.findIndex(s => s.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Social media item not found.' });
  socialLinksList.splice(idx, 1);
  return res.json({ ok: true });
});

// Platform Center: General Settings
app.get('/api/admin/settings', requireAdmin, (_req, res) => {
  res.json({ settings: appSettings });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const body = req.body || {};
  const prevName = appSettings.appName;
  const prevIcon = appSettings.appIcon;
  const nextName = body.appName !== undefined ? safeText(body.appName, 60) || appSettings.appName : appSettings.appName;
  const nextIcon = body.appIcon !== undefined ? safeMediaUrl(body.appIcon) : appSettings.appIcon;
  const nameChanged = nextName !== prevName;
  const iconChanged = nextIcon !== prevIcon;
  const skipNotify = body.skipAutoNotify === true;
  appSettings = {
    appName: nextName,
    tagline: body.tagline !== undefined ? safeText(body.tagline, 160) : appSettings.tagline,
    adminDp: body.adminDp !== undefined ? safeMediaUrl(body.adminDp) : appSettings.adminDp,
    appIcon: nextIcon,
    announcement: body.announcement !== undefined ? safeText(body.announcement, 400) : appSettings.announcement,
    maintenance: body.maintenance !== undefined ? !!body.maintenance : appSettings.maintenance,
    allowRegistration: body.allowRegistration !== undefined ? !!body.allowRegistration : appSettings.allowRegistration,
    familyDefault: body.familyDefault !== undefined ? !!body.familyDefault : appSettings.familyDefault,
    castingEnabled: body.castingEnabled !== undefined ? !!body.castingEnabled : appSettings.castingEnabled,
    adsEnabled: body.adsEnabled !== undefined ? !!body.adsEnabled : appSettings.adsEnabled,
    defaultPreviewSeconds: body.defaultPreviewSeconds !== undefined
      ? Math.max(1, Math.min(3600, Math.round(Number(body.defaultPreviewSeconds) || 10)))
      : appSettings.defaultPreviewSeconds,
    paymentInfo: body.paymentInfo !== undefined ? safeText(body.paymentInfo, 200) : appSettings.paymentInfo,
    lipaNumber: body.lipaNumber !== undefined ? safeText(body.lipaNumber, 40) : appSettings.lipaNumber,
    harakaPayEnabled: body.harakaPayEnabled !== undefined ? !!body.harakaPayEnabled : appSettings.harakaPayEnabled,
    harakaPayMerchantName: body.harakaPayMerchantName !== undefined ? safeText(body.harakaPayMerchantName, 80) : appSettings.harakaPayMerchantName,
    whatsapp: body.whatsapp !== undefined ? safeHttpUrl(body.whatsapp) : appSettings.whatsapp,
    instagram: body.instagram !== undefined ? safeHttpUrl(body.instagram) : appSettings.instagram,
    tiktok: body.tiktok !== undefined ? safeHttpUrl(body.tiktok) : appSettings.tiktok,
    supportEmail: body.supportEmail !== undefined ? safeText(body.supportEmail, 160) : appSettings.supportEmail,
    supportPhone: body.supportPhone !== undefined ? safeText(body.supportPhone, 60) : appSettings.supportPhone,
    supportHours: body.supportHours !== undefined ? safeText(body.supportHours, 120) : appSettings.supportHours,
    supportAddress: body.supportAddress !== undefined ? safeText(body.supportAddress, 200) : appSettings.supportAddress,
    supportNote: body.supportNote !== undefined ? safeText(body.supportNote, 600) : appSettings.supportNote,
    privacyText: body.privacyText !== undefined ? safeText(body.privacyText, 8000) : appSettings.privacyText,
    termsText: body.termsText !== undefined ? safeText(body.termsText, 8000) : appSettings.termsText,
    termsOfUseText: body.termsOfUseText !== undefined ? safeText(body.termsOfUseText, 8000) : appSettings.termsOfUseText,
    brandUpdatedAt: (nameChanged || iconChanged) ? new Date().toISOString() : appSettings.brandUpdatedAt,
  };
  if ((nameChanged || iconChanged) && !skipNotify) {
    const what = nameChanged && iconChanged
      ? 'jina na icon ya app'
      : nameChanged ? `jina la app kuwa "${nextName}"` : 'icon mpya ya app';
    notificationsList.unshift({
      id: 'upd-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
      title: `App Update — ${nextName}`,
      message: `Admin amesasisha ${what}. Bonyeza Update / Sasisha ili kupata muonekano mpya.`,
      type: 'system',
      audience: 'all',
      createdAt: new Date().toISOString(),
    });
  }
  return res.json({ settings: appSettings, brandChanged: nameChanged || iconChanged });
});

// PWA Manifests, Service Worker & Static Public Assets (Admin & Viewer)
const publicDir = path.resolve(process.cwd(), 'public');
app.get('/firebase-applet-config.json', (req, res) => {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const disk = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
    const merged = {
      ...disk,
      projectId: (process.env.FIREBASE_PROJECT_ID || disk.projectId || '').trim(),
      appId: (process.env.FIREBASE_APP_ID || disk.appId || '').trim(),
      apiKey: (process.env.FIREBASE_API_KEY || disk.apiKey || '').trim(),
      authDomain: (process.env.FIREBASE_AUTH_DOMAIN || disk.authDomain || '').trim(),
      firestoreDatabaseId: (process.env.FIREBASE_DATABASE_ID || disk.firestoreDatabaseId || '').trim(),
      storageBucket: (process.env.FIREBASE_STORAGE_BUCKET || disk.storageBucket || '').trim(),
      messagingSenderId: (process.env.FIREBASE_MESSAGING_SENDER_ID || disk.messagingSenderId || '').trim(),
    };
    if (req.query.import !== undefined) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.send(`export default ${JSON.stringify(merged)};\n`);
    }
    return res.json(merged);
  } catch {
    return res.status(404).json({ error: 'Firebase config not found.' });
  }
});

app.get('/admin-sw.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache');
  const adminSw = path.join(publicDir, 'admin-sw.js');
  if (fs.existsSync(adminSw)) {
    res.sendFile(adminSw);
  } else {
    res.sendFile(path.join(publicDir, 'sw.js'));
  }
});

app.get('/sw.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(publicDir, 'sw.js'));
});
app.use(express.static(publicDir));

const pwaIconsList = (customUrl?: string) => {
  const list: Array<{ src: string; sizes: string; type: string; purpose: string }> = [
    { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ];
  const clean = customUrl ? safeMediaUrl(customUrl) : '';
  if (clean && !clean.endsWith('.svg')) {
    const type = clean.endsWith('.webp') ? 'image/webp' : clean.endsWith('.jpg') || clean.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
    list.unshift({ src: clean, sizes: '512x512', type, purpose: 'any' });
  }
  return list;
};

app.get(['/admin-manifest.webmanifest', '/manifest.webmanifest'], (_req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  const isAdminRoot = APP_MODE === 'admin';
  const startPath = isAdminRoot ? '/' : ('/' + SECRET_ADMIN_PATH);
  res.json({
    id: startPath,
    name: 'KAMBO BRAND ADMIN',
    short_name: 'Kambo Admin',
    description: 'Dedicated Admin Studio for Kambo Brand Tv',
    start_url: startPath,
    scope: startPath,
    display: 'standalone',
    theme_color: '#0c0913',
    background_color: '#0c0913',
    icons: pwaIconsList(appSettings.adminDp || appSettings.appIcon),
  });
});

app.get('/viewer-manifest.webmanifest', (_req, res) => {
  const name = appSettings.appName || 'Kambo Brand Tv';
  const shortName = name.length <= 12 ? name : 'Kambo TV';
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.json({
    id: '/',
    name,
    short_name: shortName,
    description: appSettings.tagline || 'Movies, series, interviews and music in one place.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#11101a',
    background_color: '#11101a',
    icons: pwaIconsList(appSettings.appIcon),
  });
});

// App Entry Points
const adminHtmlDev = path.resolve(process.cwd(), 'admin.html');
const adminHtmlDist = path.resolve(process.cwd(), 'dist', 'admin.html');
const viewerHtmlDev = path.resolve(process.cwd(), 'index.html');
const viewerHtmlDist = path.resolve(process.cwd(), 'dist', 'index.html');

async function startServer() {
  const adminRoutes = [
    '/' + SECRET_ADMIN_PATH, '/' + SECRET_ADMIN_PATH + '/', '/' + SECRET_ADMIN_PATH + '/*'
  ];

  const sendAdmin = (_req: express.Request, res: express.Response) => {
    const target = process.env.NODE_ENV === 'production' && fs.existsSync(adminHtmlDist) ? adminHtmlDist : adminHtmlDev;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(target);
  };

  const sendViewer = (_req: express.Request, res: express.Response) => {
    const target = process.env.NODE_ENV === 'production' && fs.existsSync(viewerHtmlDist) ? viewerHtmlDist : viewerHtmlDev;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(target);
  };

  // Block /admin so nobody can access admin studio via '/admin'
  app.get(['/admin', '/admin/', '/admin/*'], (_req, res) => {
    res.status(404).send('Not Found');
  });

  // Explicit admin routes always resolve directly to Admin Studio via secret 10-char slug
  app.get(adminRoutes, sendAdmin);

  // Explicit viewer routes always resolve directly to Viewer App
  app.get(['/viewer', '/viewer/', '/viewer/*'], sendViewer);

  if (process.env.NODE_ENV !== 'production') {
    if (APP_MODE === 'admin') {
      app.get(['/', '/index.html'], sendAdmin);
    } else {
      app.get(['/', '/index.html'], sendViewer);
    }
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath, { index: false }));
    }
    if (APP_MODE === 'admin') {
      app.get('*', sendAdmin);
    } else {
      app.get('*', sendViewer);
    }
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`KAMBO BRAND TV Viewer running on http://localhost:${PORT} (Admin: /${SECRET_ADMIN_PATH})`);

    const pingTarget = process.env.RENDER_EXTERNAL_URL || process.env.APP_URL || '';
    if (pingTarget && !pingTarget.includes('localhost') && !pingTarget.includes('127.0.0.1')) {
      setInterval(() => {
        const url = `${pingTarget.replace(/\/+$/, '')}/api/health`;
        const client = url.startsWith('https') ? https : http;
        client.get(url, (res) => {
          res.on('data', () => {});
        }).on('error', () => {});
      }, 10 * 60 * 1000).unref();
    }
  });
}

startServer();
