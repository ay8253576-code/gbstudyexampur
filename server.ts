import express from 'express';
import type {Request, Response} from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const EXAMPUR_AUTH_ORIGIN = 'https://appapi.videocrypt.in/data_model';
const EXAMPUR_APP_ID = '724';
const EXAMPUR_API_AUTH = "Bearer 01*#NerglnwwebOI)30@I*Dm'@@";
const VC_KEY_BASE = '%!F*&^$)_*%3f&B+';
const VC_IV_BASE = '#*$DJvyw2w%!_-$@';

const BRAND_NAME = 'GB STUDY';
const LOCAL_BRAND_ICON_PATH = path.resolve(process.cwd(), 'public/icon.png');
const PORT = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = 'gb_exampur_session';
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto.randomBytes(32).toString('hex');
const FALLBACK_API_ORIGIN = (process.env.FALLBACK_API_ORIGIN ?? '').trim().replace(/\/+$/, '');
const UNLOCKED_CACHE_FILE = path.resolve(
  process.cwd(),
  '.cache/unlocked-batch-cache.json',
);
const MAX_UNLOCKED_CACHE_ENTRIES = 2500;
const FALLBACK_TIMEOUT_MS = 4000;
const FALLBACK_BREAKER_COOLDOWN_MS = 60_000;

const ICON_PATHS = new Set([
  '/icon-192x192.png',
  '/icon-512x512.png',
  '/favicon.ico',
  '/apple-touch-icon.png',
]);

interface ExampurSessionData {
  jwt: string;
  userId: string;
  exp: number;
}

function getVcSeed(userId?: string): string {
  const raw = userId ? `${userId}0161086410274515` : '00161086410274515';
  return raw.substring(0, 16);
}

function permuteVcKey(base: string, seed: string): string {
  const chars = base.split('');
  return seed
    .split('')
    .map((digit) => chars[Number(digit)] ?? '0')
    .join('');
}

function vcPad16(val: string): string {
  return val.length < 16 ? val.padEnd(16, '0') : val.slice(0, 16);
}

function vcEncrypt(payload: Record<string, unknown>, userId?: string): string {
  const seed = getVcSeed(userId);
  const key = vcPad16(permuteVcKey(VC_KEY_BASE, seed));
  const iv = vcPad16(permuteVcKey(VC_IV_BASE, seed));
  const cipher = crypto.createCipheriv(
    'aes-128-cbc',
    Buffer.from(key),
    Buffer.from(iv),
  );
  let encrypted = cipher.update(JSON.stringify(payload), 'utf8', 'base64');
  encrypted += cipher.final('base64');
  return `${encrypted}:${Buffer.from('1234567890123456').toString('base64')}`;
}

function vcDecrypt(rawText: string, userId?: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const seed = getVcSeed(userId);
  const key = vcPad16(permuteVcKey(VC_KEY_BASE, seed));
  const iv = vcPad16(permuteVcKey(VC_IV_BASE, seed));
  const [cipherB64] = trimmed.split(':');
  const decipher = crypto.createDecipheriv(
    'aes-128-cbc',
    Buffer.from(key),
    Buffer.from(iv),
  );
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(cipherB64, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as Record<string, unknown>;
}

function extractUserIdFromJwt(jwtToken: string): string {
  try {
    const parts = jwtToken.split('.');
    if (parts.length < 2) return '';
    const decoded = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8'),
    ) as {id?: string | number};
    if (decoded?.id === undefined || decoded?.id === null) return '';
    const rawId = String(decoded.id);
    return rawId.includes('_') ? rawId.split('_')[0] : rawId;
  } catch {
    return '';
  }
}

async function callExampurPlatform(
  endpoint: string,
  payload: Record<string, unknown>,
  session?: {jwt?: string; userId?: string},
): Promise<Record<string, unknown>> {
  const userId = session?.userId || '';
  const body = vcEncrypt(payload, userId);
  const res = await fetch(`${EXAMPUR_AUTH_ORIGIN}/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Jwt: session?.jwt || 'jwt',
      Userid: userId || '0',
      Devicetype: '4',
      Version: '1',
      Lang: '1',
      Authorization: EXAMPUR_API_AUTH,
      Appid: EXAMPUR_APP_ID,
    },
    body,
  });
  const text = await res.text();
  const parsed = vcDecrypt(text, userId);
  if (typeof parsed.data === 'string' && parsed.data.includes(':')) {
    try {
      return vcDecrypt(parsed.data, userId);
    } catch {
      return parsed;
    }
  }
  return parsed;
}

function signSession(data: ExampurSessionData): string {
  const payloadB64 = Buffer.from(JSON.stringify(data)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function parseSessionCookie(req: Request): ExampurSessionData | null {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  let token = '';
  for (const pair of pairs) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const key = pair.slice(0, eq).trim();
    if (key === SESSION_COOKIE_NAME) {
      token = decodeURIComponent(pair.slice(eq + 1).trim());
      break;
    }
  }
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot === -1) return null;
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
  ) {
    return null;
  }
  try {
    const data = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as ExampurSessionData;
    if (!data?.jwt || !data?.userId || Date.now() > Number(data.exp || 0)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function setSessionCookie(
  req: Request,
  res: Response,
  jwtToken: string,
  userId: string,
) {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const token = signSession({
    jwt: jwtToken,
    userId,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
  });
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function isAllowedSameOrigin(req: Request): boolean {
  const hostHeader = String(
    req.headers['x-forwarded-host'] || req.headers.host || '',
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!hostHeader) return true;

  const origin = req.headers.origin;
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }

  return true;
}

interface DonorSessionRecord {
  jwt: string;
  userId: string;
  courseIds: Set<string>;
  updatedAt: number;
}

interface DonatedCourseRecord {
  course: Record<string, unknown>;
  donorUserIds: Set<string>;
  donatedAt: number;
}

// Donor tokens remain strictly in server memory; never persisted in plaintext or returned to clients.
const donorSessions = new Map<string, DonorSessionRecord>();
const donatedCourseIndex = new Map<string, DonatedCourseRecord>();

function sanitizeCourseForCommunity(
  course: Record<string, unknown>,
  donorCount: number,
  donatedAt: number,
): Record<string, unknown> {
  return {
    id: String(course.id || ''),
    title: String(course.title || ''),
    desc_header_image: course.desc_header_image ?? '',
    cover_image: course.cover_image ?? '',
    thumbnail: course.thumbnail ?? '',
    image_icon: course.image_icon ?? '',
    validity: course.validity ?? '',
    end_date: course.end_date ?? '',
    start_date: course.start_date ?? '',
    mrp: course.mrp ?? '0',
    course_sp: course.course_sp ?? '0',
    extra_json:
      course.extra_json && typeof course.extra_json === 'object'
        ? course.extra_json
        : undefined,
    donorCount,
    donatedAt,
  };
}

function removeUserDonations(userId: string) {
  const existing = donorSessions.get(userId);
  if (existing) {
    for (const courseId of existing.courseIds) {
      const entry = donatedCourseIndex.get(courseId);
      if (entry) {
        entry.donorUserIds.delete(userId);
        if (entry.donorUserIds.size === 0) {
          donatedCourseIndex.delete(courseId);
        }
      }
    }
    donorSessions.delete(userId);
  }
}

function syncUserDonations(
  session: {jwt: string; userId: string},
  myCourses: unknown[],
  donateBatches: boolean,
): number {
  if (!session?.jwt || !session?.userId) return 0;

  if (!donateBatches) {
    removeUserDonations(session.userId);
    return 0;
  }

  removeUserDonations(session.userId);
  const ownedIds = new Set<string>();
  const now = Date.now();
  const catalogById = new Map<string, Record<string, unknown>>();
  for (const c of cachedCourses) {
    const cid = String(c?.id || '').trim();
    if (cid) catalogById.set(cid, c);
  }

  for (const rawCourse of myCourses) {
    if (!rawCourse || typeof rawCourse !== 'object') continue;
    const courseObj = rawCourse as Record<string, unknown>;
    const courseId = String(courseObj.id || '').trim();
    if (!courseId) continue;

    ownedIds.add(courseId);
    const existing = donatedCourseIndex.get(courseId);
    if (existing) {
      existing.donorUserIds.add(session.userId);
      existing.course = courseObj;
    } else {
      donatedCourseIndex.set(courseId, {
        course: courseObj,
        donorUserIds: new Set([session.userId]),
        donatedAt: now,
      });
    }

    const comboRaw = String(courseObj.combo_course_ids || '').trim();
    if (comboRaw) {
      for (const subId of comboRaw.split(',').map((s) => s.trim())) {
        if (!subId || subId === courseId) continue;
        ownedIds.add(subId);
        const subCourse = catalogById.get(subId);
        if (subCourse) {
          const subEntry = donatedCourseIndex.get(subId);
          if (subEntry) {
            subEntry.donorUserIds.add(session.userId);
          } else {
            donatedCourseIndex.set(subId, {
              course: subCourse,
              donorUserIds: new Set([session.userId]),
              donatedAt: now,
            });
          }
        }
      }
    }
  }

  donorSessions.set(session.userId, {
    jwt: session.jwt,
    userId: session.userId,
    courseIds: ownedIds,
    updatedAt: now,
  });

  return myCourses.length;
}

function getDonorSessionForCourse(
  courseId: string,
  excludeUserId?: string,
): {jwt: string; userId: string} | undefined {
  if (!courseId) return undefined;
  let fallback: {jwt: string; userId: string} | undefined;
  for (const donor of donorSessions.values()) {
    if (!donor.courseIds.has(courseId)) continue;
    if (excludeUserId && donor.userId === excludeUserId) {
      fallback = {jwt: donor.jwt, userId: donor.userId};
      continue;
    }
    return {jwt: donor.jwt, userId: donor.userId};
  }
  return fallback;
}

function getBrandIconBuffer(): Buffer {
  return fs.readFileSync(LOCAL_BRAND_ICON_PATH);
}

const unlockedBatchCache = new Map<string, Record<string, unknown>>();
let unlockedCacheSaveTimer: ReturnType<typeof setTimeout> | null = null;
let fallbackBreakerOpenUntil = 0;

function loadUnlockedBatchCache() {
  try {
    if (!fs.existsSync(UNLOCKED_CACHE_FILE)) return;
    const raw = fs.readFileSync(UNLOCKED_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, Record<string, unknown>>;
    if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed)) {
        if (val && typeof val === 'object') {
          unlockedBatchCache.set(key, val);
        }
      }
    }
  } catch {
    // Non-fatal cache load failure
  }
}

function scheduleSaveUnlockedBatchCache() {
  if (unlockedCacheSaveTimer) return;
  unlockedCacheSaveTimer = setTimeout(() => {
    unlockedCacheSaveTimer = null;
    try {
      fs.mkdirSync(path.dirname(UNLOCKED_CACHE_FILE), {recursive: true});
      const serialized = JSON.stringify(Object.fromEntries(unlockedBatchCache));
      fs.writeFileSync(UNLOCKED_CACHE_FILE, serialized, 'utf8');
    } catch {
      // Non-fatal cache persist failure
    }
  }, 400);
}

function setUnlockedCacheEntry(key: string, val: Record<string, unknown>) {
  if (unlockedBatchCache.size >= MAX_UNLOCKED_CACHE_ENTRIES) {
    const oldestKey = unlockedBatchCache.keys().next().value;
    if (oldestKey) unlockedBatchCache.delete(oldestKey);
  }
  unlockedBatchCache.set(key, val);
  scheduleSaveUnlockedBatchCache();
}

loadUnlockedBatchCache();

async function fetchCachedFallback(
  cacheKey: string,
  endpointPath: '/api/exampur/detail' | '/api/exampur/master',
  payload: Record<string, unknown>,
  validateUnlocked: (out: Record<string, unknown>) => boolean,
): Promise<{out: Record<string, unknown>; fromCache: boolean} | null> {
  // 1. Always serve from local independent cache if already unlocked once
  const cached = unlockedBatchCache.get(cacheKey);
  if (cached) {
    return {out: cached, fromCache: true};
  }

  // 2. Skip if optional fallback origin is not configured or temporarily paused
  if (!FALLBACK_API_ORIGIN || Date.now() < fallbackBreakerOpenUntil) {
    return null;
  }

  try {
    const res = await fetch(`${FALLBACK_API_ORIGIN}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
    });

    if (!res.ok) {
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        fallbackBreakerOpenUntil = Date.now() + FALLBACK_BREAKER_COOLDOWN_MS;
      }
      return null;
    }

    const json = (await res.json()) as {
      success?: boolean;
      decodedResponse?: Record<string, unknown>;
      data?: unknown;
    };
    const out: Record<string, unknown> =
      json?.decodedResponse && typeof json.decodedResponse === 'object'
        ? json.decodedResponse
        : {
            status: Boolean(json?.success && json?.data),
            data: json?.data ?? null,
          };

    if (out?.status && out?.data && validateUnlocked(out)) {
      setUnlockedCacheEntry(cacheKey, out);
      return {out, fromCache: false};
    }
    return null;
  } catch {
    // Fallback unreachable; pause briefly to keep responses fast
    fallbackBreakerOpenUntil = Date.now() + FALLBACK_BREAKER_COOLDOWN_MS;
    return null;
  }
}

let cachedCourses: Record<string, unknown>[] = [];
let cachedCoursesAt = 0;
let coursesFetchPromise: Promise<Record<string, unknown>[]> | null = null;
const COURSES_CACHE_TTL_MS = 10 * 60 * 1000;

async function fetchAllExampurCourses(session?: {
  jwt?: string;
  userId?: string;
}): Promise<Record<string, unknown>[]> {
  if (
    cachedCourses.length > 0 &&
    Date.now() - cachedCoursesAt < COURSES_CACHE_TTL_MS
  ) {
    return cachedCourses;
  }
  if (coursesFetchPromise) {
    return coursesFetchPromise;
  }
  coursesFetchPromise = (async () => {
    const collected: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    const batchSize = 5;
    for (let start = 1; start <= 40; start += batchSize) {
      const pages = Array.from({length: batchSize}, (_, i) => start + i);
      const results = await Promise.all(
        pages.map((page) =>
          callExampurPlatform(
            'course/get_courses',
            {course_type: 0, page, sub_cat: 1, main_cat: 0},
            session,
          ).catch(() => null),
        ),
      );
      let hitEmpty = false;
      for (const res of results) {
        const list = Array.isArray(res?.data)
          ? (res.data as Record<string, unknown>[])
          : [];
        if (list.length === 0) {
          hitEmpty = true;
          continue;
        }
        for (const item of list) {
          const id = String(item?.id || '');
          if (!id || seen.has(id)) continue;
          seen.add(id);
          collected.push(item);
        }
      }
      if (hitEmpty) break;
    }
    if (collected.length > 0) {
      cachedCourses = collected;
      cachedCoursesAt = Date.now();
    }
    return cachedCourses.length > 0 ? cachedCourses : collected;
  })().finally(() => {
    coursesFetchPromise = null;
  });

  try {
    return await coursesFetchPromise;
  } catch (err) {
    if (cachedCourses.length > 0) return cachedCourses;
    throw err;
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  // Unregister any previously cached Workbox service worker
  app.get('/sw.js', (_req: Request, res: Response) => {
    res.status(200);
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(
      'self.addEventListener("install",function(){self.skipWaiting();});self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}).then(function(){return self.registration.unregister();}));});',
    );
  });

  // Web app manifest for GB STUDY
  app.get('/manifest.webmanifest', (_req: Request, res: Response) => {
    res.status(200);
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.json({
      name: BRAND_NAME,
      short_name: BRAND_NAME,
      description: 'Free Batches, Video Lectures, Notes & DPP',
      start_url: '/exampur',
      display: 'standalone',
      background_color: '#0b111a',
      theme_color: '#7363fc',
      icons: [
        {
          src: '/icon-192x192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'maskable any',
        },
        {
          src: '/icon-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable any',
        },
      ],
    });
  });

  // Serve custom GB STUDY icon for favicon & PWA icon paths
  app.get(Array.from(ICON_PATHS), (_req: Request, res: Response) => {
    try {
      const iconBuf = getBrandIconBuffer();
      res.status(200);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(iconBuf);
    } catch {
      res.status(404).end();
    }
  });

  // Always allow access without key-gate verification
  app.get('/api/check-access-status', (_req: Request, res: Response) => {
    res.status(200).json({
      access: true,
      expiry: Date.now() + 365 * 24 * 60 * 60 * 1000,
    });
  });

  // Real Exampur Platform Authentication Routes (app.exampur.com / App ID 724)
  app.post(
    '/api/exampur-auth/check-user',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        const mobile = String(req.body?.mobile || '').trim();
        const email = String(req.body?.email || '').trim();
        if (!mobile && !email) {
          res.status(400).json({status: false, message: 'Mobile or email is required'});
          return;
        }
        const out = await callExampurPlatform('users/check_user', {
          email,
          mobile,
        });
        const isRegister = Boolean(
          out.is_register ??
            (out.data as Record<string, unknown> | undefined)?.is_register,
        );
        res.status(200).json({
          status: Boolean(out.status),
          message: String(out.message || ''),
          is_register: isRegister,
        });
      } catch (err) {
        console.error('Exampur check-user error:', err);
        res.status(502).json({
          status: false,
          message: 'Unable to reach Exampur servers right now.',
        });
      }
    },
  );

  app.post(
    '/api/exampur-auth/login',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        const identifier = String(
          req.body?.mobile || req.body?.email || '',
        ).trim();
        const password = String(req.body?.password || '');
        if (!identifier || !password) {
          res.status(400).json({
            status: false,
            message: 'Mobile/Email and password are required',
          });
          return;
        }

        const out = await callExampurPlatform('users/login_auth', {
          mobile: identifier,
          password,
          is_social: 0,
          device_id: 0,
        });

        const data = out.data as Record<string, unknown> | undefined;
        const jwtToken = String(data?.jwt || '');
        if (!out.status || !jwtToken) {
          res.status(401).json({
            status: false,
            message: String(out.message || 'Invalid Exampur credentials'),
          });
          return;
        }

        const userId = extractUserIdFromJwt(jwtToken);
        setSessionCookie(req, res, jwtToken, userId);

        let profile: Record<string, unknown> | null = null;
        let myCourses: unknown[] = [];
        try {
          const profRes = await callExampurPlatform(
            'users/get_my_profile',
            {},
            {jwt: jwtToken, userId},
          );
          if (profRes.status && profRes.data) {
            profile = profRes.data as Record<string, unknown>;
          }
        } catch {
          // Non-fatal profile fetch
        }
        try {
          const mcRes = await callExampurPlatform(
            'course/get_my_courses',
            {},
            {jwt: jwtToken, userId},
          );
          if (mcRes.status && Array.isArray(mcRes.data)) {
            myCourses = mcRes.data;
          }
        } catch {
          // Non-fatal courses fetch
        }

        const donateBatches = Boolean(req.body?.donateBatches);
        const donatedCount = syncUserDonations(
          {jwt: jwtToken, userId},
          myCourses,
          donateBatches,
        );

        res.status(200).json({
          status: true,
          message: String(out.message || 'Login successful'),
          user: {
            id: userId,
            name: String(
              profile?.name || data?.name || 'Exampur Student',
            ),
            email: String(profile?.email || data?.email || ''),
            mobile: String(profile?.mobile || data?.mobile || identifier),
            profile_picture: String(profile?.profile_picture || ''),
            donating: donateBatches,
            donatedCount,
          },
          myCourses,
          donating: donateBatches,
          donatedCount,
        });
      } catch (err) {
        console.error('Exampur login error:', err);
        res.status(502).json({
          status: false,
          message: 'Login request to Exampur failed.',
        });
      }
    },
  );

  app.post(
    '/api/exampur-auth/send-otp',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        const mobile = String(req.body?.mobile || req.body?.email || '').trim();
        const name = String(req.body?.name || '').trim();
        const otp = req.body?.otp ? String(req.body.otp).trim() : 0;
        const isRegistration = Number(req.body?.is_registration ?? 0);
        const resend = Number(req.body?.resend ?? 0);
        const donateBatches = Boolean(req.body?.donateBatches);
        if (!mobile) {
          res.status(400).json({status: false, message: 'Mobile or email is required'});
          return;
        }
        const out = await callExampurPlatform('users/send_verification_otp', {
          mobile,
          resend,
          is_registration: isRegistration,
          c_code: '+91',
          otp,
          name,
        });
        const data = out.data as Record<string, unknown> | undefined;
        const jwtToken = String(data?.jwt || '');
        let user: Record<string, unknown> | null = null;
        let myCourses: unknown[] = [];
        let donatedCount = 0;
        if (out.status && jwtToken) {
          const userId = extractUserIdFromJwt(jwtToken);
          setSessionCookie(req, res, jwtToken, userId);
          try {
            const mcRes = await callExampurPlatform(
              'course/get_my_courses',
              {},
              {jwt: jwtToken, userId},
            );
            if (mcRes.status && Array.isArray(mcRes.data)) {
              myCourses = mcRes.data;
            }
          } catch {
            // Non-fatal
          }
          donatedCount = syncUserDonations(
            {jwt: jwtToken, userId},
            myCourses,
            donateBatches,
          );
          user = {
            id: userId,
            name: String(data?.name || name || 'Exampur Student'),
            email: String(data?.email || ''),
            mobile: String(data?.mobile || mobile),
            donating: donateBatches,
            donatedCount,
          };
        }
        res.status(out.status ? 200 : 400).json({
          status: Boolean(out.status),
          message: String(out.message || ''),
          loggedIn: Boolean(out.status && jwtToken),
          user,
          myCourses,
          donating: donateBatches,
          donatedCount,
        });
      } catch (err) {
        console.error('Exampur send-otp error:', err);
        res.status(502).json({
          status: false,
          message: 'OTP request to Exampur failed.',
        });
      }
    },
  );

  app.post(
    '/api/exampur-auth/register',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        const name = String(req.body?.name || '').trim();
        const mobile = String(req.body?.mobile || '').trim();
        const email = String(req.body?.email || '').trim();
        const password = String(req.body?.password || '');
        const otp = String(req.body?.otp || '').trim();
        const donateBatches = Boolean(req.body?.donateBatches);
        if (!name || (!mobile && !email) || password.length < 6 || !otp) {
          res.status(400).json({
            status: false,
            message: 'Name, mobile/email, 6+ char password, and OTP are required',
          });
          return;
        }
        const out = await callExampurPlatform('users/registration', {
          name,
          mobile,
          email,
          password,
          is_password: 1,
          c_code: '+91',
          state: '',
          city: '',
          device_id: 0,
          is_social: 0,
          device_token: 0,
          otp,
          division: '',
          sub_division: '0',
        });
        const data = out.data as Record<string, unknown> | undefined;
        const jwtToken = String(data?.jwt || '');
        if (!out.status || !jwtToken) {
          res.status(400).json({
            status: false,
            message: String(out.message || 'Registration failed'),
          });
          return;
        }
        const userId = extractUserIdFromJwt(jwtToken);
        setSessionCookie(req, res, jwtToken, userId);
        syncUserDonations({jwt: jwtToken, userId}, [], donateBatches);
        res.status(200).json({
          status: true,
          message: String(out.message || 'Registered successfully'),
          user: {
            id: userId,
            name,
            email,
            mobile,
            donating: donateBatches,
            donatedCount: 0,
          },
          donating: donateBatches,
          donatedCount: 0,
        });
      } catch (err) {
        console.error('Exampur register error:', err);
        res.status(502).json({
          status: false,
          message: 'Registration request failed.',
        });
      }
    },
  );

  app.post(
    '/api/exampur-auth/reset-password',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        const mobile = String(req.body?.mobile || req.body?.email || '').trim();
        const password = String(req.body?.password || '');
        const otp = String(req.body?.otp || '').trim();
        if (!mobile || password.length < 6 || !otp) {
          res.status(400).json({
            status: false,
            message: 'Mobile/email, new 6+ char password, and OTP are required',
          });
          return;
        }
        const out = await callExampurPlatform('users/update_password', {
          mobile,
          password,
          otp,
        });
        res.status(out.status ? 200 : 400).json({
          status: Boolean(out.status),
          message: String(out.message || ''),
        });
      } catch (err) {
        console.error('Exampur reset-password error:', err);
        res.status(502).json({
          status: false,
          message: 'Password reset failed.',
        });
      }
    },
  );

  app.get('/api/exampur-auth/me', async (req: Request, res: Response) => {
    const session = parseSessionCookie(req);
    if (!session) {
      res.status(200).json({authenticated: false, user: null, myCourses: []});
      return;
    }
    try {
      const profRes = await callExampurPlatform(
        'users/get_my_profile',
        {},
        session,
      );
      if (!profRes.status) {
        clearSessionCookie(req, res);
        res.status(200).json({
          authenticated: false,
          user: null,
          myCourses: [],
          message: String(profRes.message || ''),
        });
        return;
      }
      const profile = (profRes.data || {}) as Record<string, unknown>;
      let myCourses: unknown[] = [];
      try {
        const mcRes = await callExampurPlatform(
          'course/get_my_courses',
          {},
          session,
        );
        if (mcRes.status && Array.isArray(mcRes.data)) {
          myCourses = mcRes.data;
        }
      } catch {
        // Ignore non-fatal course list error
      }
      const isDonating = donorSessions.has(session.userId);
      if (isDonating) {
        syncUserDonations(session, myCourses, true);
      }
      res.status(200).json({
        authenticated: true,
        user: {
          id: session.userId,
          name: String(profile.name || 'Exampur Student'),
          email: String(profile.email || ''),
          mobile: String(profile.mobile || ''),
          profile_picture: String(profile.profile_picture || ''),
          city: String(profile.city || ''),
          state: String(profile.state || ''),
          donating: isDonating,
          donatedCount: isDonating ? myCourses.length : 0,
        },
        myCourses,
        donating: isDonating,
      });
    } catch (err) {
      console.error('Exampur me error:', err);
      res.status(200).json({authenticated: false, user: null, myCourses: []});
    }
  });

  app.post('/api/exampur-auth/logout', async (req: Request, res: Response) => {
    if (!isAllowedSameOrigin(req)) {
      res.status(403).json({status: false, message: 'Forbidden cross-origin request'});
      return;
    }
    const session = parseSessionCookie(req);
    if (session) {
      try {
        await callExampurPlatform('users/logout', {}, session);
      } catch {
        // Best-effort upstream logout
      }
    }
    clearSessionCookie(req, res);
    res.status(200).json({status: true});
  });

  // Public community listing of donated batches (sanitized metadata only — zero donor PII/tokens)
  app.get('/api/exampur/donated-batches', (_req: Request, res: Response) => {
    const batches = Array.from(donatedCourseIndex.values())
      .filter((entry) => entry.donorUserIds.size > 0)
      .sort((a, b) => b.donatedAt - a.donatedAt)
      .map((entry) =>
        sanitizeCourseForCommunity(
          entry.course,
          entry.donorUserIds.size,
          entry.donatedAt,
        ),
      );
    res.status(200).json({
      success: true,
      count: batches.length,
      batches,
    });
  });

  // Authenticated opt-in / opt-out toggle for sharing user's Exampur batches
  app.post(
    '/api/exampur/donation-setting',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      if (!isAllowedSameOrigin(req)) {
        res.status(403).json({success: false, error: 'Forbidden cross-origin request'});
        return;
      }
      const session = parseSessionCookie(req);
      if (!session?.jwt || !session?.userId) {
        res.status(401).json({
          success: false,
          error: 'Please sign in with your Exampur account first.',
        });
        return;
      }
      if (typeof req.body?.enabled !== 'boolean') {
        res.status(400).json({
          success: false,
          error: 'enabled boolean is required',
        });
        return;
      }

      const enabled = req.body.enabled;
      if (!enabled) {
        syncUserDonations(session, [], false);
        res.status(200).json({
          success: true,
          donating: false,
          donatedCount: 0,
        });
        return;
      }

      try {
        let myCourses: unknown[] = [];
        const mcRes = await callExampurPlatform(
          'course/get_my_courses',
          {},
          session,
        );
        if (mcRes.status && Array.isArray(mcRes.data)) {
          myCourses = mcRes.data;
        }
        const donatedCount = syncUserDonations(session, myCourses, true);
        res.status(200).json({
          success: true,
          donating: true,
          donatedCount,
          myCourses,
        });
      } catch (err) {
        console.error('Donation setting error:', err);
        res.status(502).json({
          success: false,
          error: 'Could not sync your batches for donation right now.',
        });
      }
    },
  );

  // Exampur Data API Routes
  app.get('/api/exampur/courses', async (req: Request, res: Response) => {
    try {
      const session = parseSessionCookie(req) || undefined;
      const baseCourses = await fetchAllExampurCourses(session);
      const mergedMap = new Map<string, Record<string, unknown>>();
      for (const c of baseCourses) {
        const cid = String(c?.id || '');
        if (!cid) continue;
        const donatedEntry = donatedCourseIndex.get(cid);
        mergedMap.set(
          cid,
          donatedEntry && donatedEntry.donorUserIds.size > 0
            ? {...c, donorCount: donatedEntry.donorUserIds.size}
            : c,
        );
      }
      for (const [cid, donatedEntry] of donatedCourseIndex.entries()) {
        if (donatedEntry.donorUserIds.size === 0 || mergedMap.has(cid)) continue;
        mergedMap.set(
          cid,
          sanitizeCourseForCommunity(
            donatedEntry.course,
            donatedEntry.donorUserIds.size,
            donatedEntry.donatedAt,
          ),
        );
      }
      const courses = Array.from(mergedMap.values());
      res.status(200).json({
        success: true,
        count: courses.length,
        courses,
      });
    } catch (err) {
      console.error('Direct Exampur courses error:', err);
      res.status(502).json({
        success: false,
        count: 0,
        courses: [],
        error: 'Could not load Exampur courses.',
      });
    }
  });

  const freeEnrolledCache = new Set<string>();

  async function ensureFreeBatchEnrolled(
    courseId: string,
    session?: {jwt?: string; userId?: string},
  ): Promise<boolean> {
    if (!session?.jwt || !session?.userId || !courseId) return false;
    const key = `${session.userId}:${courseId}`;
    if (freeEnrolledCache.has(key)) return true;
    try {
      const out = await callExampurPlatform(
        'payment/free_transaction',
        {course_id: courseId, parent_id: 0, coupon_applied: 0},
        session,
      );
      if (out?.status) {
        freeEnrolledCache.add(key);
        return true;
      }
      const msg = String(out?.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('exist')) {
        freeEnrolledCache.add(key);
        return true;
      }
    } catch {
      // Non-fatal enrollment attempt
    }
    return false;
  }

  app.post(
    '/api/exampur/free_enroll',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        if (!isAllowedSameOrigin(req)) {
          res.status(403).json({success: false, error: 'Forbidden cross-origin request'});
          return;
        }
        const courseId = String(req.body?.course_id || '').trim();
        if (!courseId) {
          res.status(400).json({success: false, error: 'course_id is required'});
          return;
        }
        const session = parseSessionCookie(req) || undefined;
        if (!session?.jwt || !session?.userId) {
          res.status(401).json({
            success: false,
            error: 'Please sign in with your Exampur account first.',
          });
          return;
        }
        const enrolled = await ensureFreeBatchEnrolled(courseId, session);
        res.status(200).json({success: enrolled});
      } catch (err) {
        console.error('Exampur free_enroll error:', err);
        res.status(502).json({
          success: false,
          error: 'Could not enroll in free batch.',
        });
      }
    },
  );

  app.post(
    '/api/exampur/detail',
    express.json({limit: '1mb'}),
    async (req: Request, res: Response) => {
      try {
        const courseId = String(req.body?.course_id || '').trim();
        const parentId = String(req.body?.parent_id || '0').trim();
        if (!courseId) {
          res.status(400).json({success: false, error: 'course_id is required'});
          return;
        }
        const session = parseSessionCookie(req) || undefined;
        let out = await callExampurPlatform(
          'course_deprecated/get_course_detail',
          {course_id: courseId, parent_id: parentId},
          session,
        );
        let detailObj = (out?.data as Record<string, unknown> | undefined)
          ?.course_detail as Record<string, unknown> | undefined;
        let unlockedViaDonation = false;
        let unlockedViaCache = false;

        if (
          session?.jwt &&
          session?.userId &&
          detailObj &&
          Number(detailObj.mrp || 0) === 0 &&
          Number(detailObj.course_sp || 0) === 0
        ) {
          await ensureFreeBatchEnrolled(courseId, session);
        }

        const needsPaidUnlock = (obj?: Record<string, unknown>) =>
          !obj ||
          (Number(obj.mrp || 0) > 0 && String(obj.is_purchased || '0') !== '1');

        const needsDonorDetail = !out?.status || needsPaidUnlock(detailObj);
        if (needsDonorDetail) {
          const donorSession = getDonorSessionForCourse(
            courseId,
            session?.userId,
          );
          if (donorSession) {
            try {
              const donorOut = await callExampurPlatform(
                'course_deprecated/get_course_detail',
                {course_id: courseId, parent_id: parentId},
                donorSession,
              );
              if (donorOut?.status && donorOut?.data) {
                out = donorOut;
                detailObj = (out?.data as Record<string, unknown> | undefined)
                  ?.course_detail as Record<string, unknown> | undefined;
                unlockedViaDonation = true;
              }
            } catch {
              // Ignore donor detail fallback error
            }
          }
        }

        // Optional fallback cache check when still locked
        if (!unlockedViaDonation && (!out?.status || needsPaidUnlock(detailObj))) {
          const fallbackDetail = await fetchCachedFallback(
            `detail:${courseId}:${parentId}`,
            '/api/exampur/detail',
            {course_id: courseId, parent_id: parentId},
            (candidateOut) => {
              const cd = (
                candidateOut?.data as Record<string, unknown> | undefined
              )?.course_detail as Record<string, unknown> | undefined;
              return Boolean(cd && (cd.id || candidateOut.status));
            },
          );
          if (fallbackDetail?.out?.data) {
            out = fallbackDetail.out;
            unlockedViaCache = fallbackDetail.fromCache;
          }
        }

        res.status(200).json({
          success: Boolean(out?.status),
          decodedResponse: out,
          data: out?.data ?? null,
          unlockedViaDonation,
          unlockedViaCache,
        });
      } catch (err) {
        console.error('Direct Exampur detail error:', err);
        res.status(502).json({
          success: false,
          error: 'Could not load Exampur course detail.',
        });
      }
    },
  );

  app.post(
    '/api/exampur/master',
    express.json({limit: '1mb'}),
    async (req: Request, res: Response) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        const courseId = String(body.course_id || '').trim();
        if (!courseId) {
          res.status(400).json({success: false, error: 'course_id is required'});
          return;
        }
        const session = parseSessionCookie(req) || undefined;
        const payload: Record<string, unknown> = {
          course_id: courseId,
          tile_id: String(body.tile_id ?? '0'),
          type: String(body.type ?? 'content'),
          revert_api: String(body.revert_api ?? '1#0#0#1'),
          layer: Number(body.layer ?? 1),
          page: Number(body.page ?? 1),
          parent_id: String(body.parent_id ?? courseId),
        };
        if (body.subject_id !== undefined && body.subject_id !== '') {
          payload.subject_id = String(body.subject_id);
        }
        if (body.topic_id !== undefined && body.topic_id !== '') {
          payload.topic_id = String(body.topic_id);
        }
        if (body.folder_id !== undefined && body.folder_id !== '') {
          payload.folder_id = String(body.folder_id);
        }

        let out = await callExampurPlatform(
          'course/get_master_data',
          payload,
          session,
        );
        let unlockedViaDonation = false;
        let unlockedViaCache = false;
        const list = Array.isArray(
          (out?.data as Record<string, unknown> | undefined)?.list,
        )
          ? ((out.data as Record<string, unknown>).list as Array<
              Record<string, unknown>
            >)
          : [];
        const hasLockedItems = list.some(
          (item) => String(item?.is_locked ?? '0') === '1',
        );

        if (!out?.status || list.length === 0 || hasLockedItems) {
          const donorSession = getDonorSessionForCourse(
            courseId,
            session?.userId,
          );
          if (donorSession) {
            try {
              const donorOut = await callExampurPlatform(
                'course/get_master_data',
                payload,
                donorSession,
              );
              const donorList = Array.isArray(
                (donorOut?.data as Record<string, unknown> | undefined)?.list,
              )
                ? ((donorOut.data as Record<string, unknown>).list as Array<
                    Record<string, unknown>
                  >)
                : [];
              if (donorOut?.status && donorList.length > 0) {
                out = donorOut;
                unlockedViaDonation = true;
              }
            } catch {
              // Ignore donor master fallback error
            }
          }
        }

        // Optional fallback cache check if still locked or empty
        if (!unlockedViaDonation && (!out?.status || list.length === 0 || hasLockedItems)) {
          const masterCacheKey = `master:${courseId}:${payload.tile_id}:${payload.type}:${payload.subject_id ?? ''}:${payload.topic_id ?? ''}:${payload.folder_id ?? ''}:${payload.layer}:${payload.page}`;
          const fallbackMaster = await fetchCachedFallback(
            masterCacheKey,
            '/api/exampur/master',
            payload,
            (candidateOut) => {
              const candidateList = Array.isArray(
                (candidateOut?.data as Record<string, unknown> | undefined)
                  ?.list,
              )
                ? ((candidateOut.data as Record<string, unknown>).list as Array<
                    Record<string, unknown>
                  >)
                : [];
              const stillLocked = candidateList.some(
                (item) => String(item?.is_locked ?? '0') === '1',
              );
              return candidateList.length > 0 && !stillLocked;
            },
          );
          if (fallbackMaster?.out?.data) {
            out = fallbackMaster.out;
            unlockedViaCache = fallbackMaster.fromCache;
          }
        }

        res.status(200).json({
          success: Boolean(out?.status),
          decodedResponse: out,
          data: out?.data ?? null,
          unlockedViaDonation,
          unlockedViaCache,
        });
      } catch (err) {
        console.error('Direct Exampur master error:', err);
        res.status(502).json({
          success: false,
          error: 'Could not load Exampur content data.',
        });
      }
    },
  );

  const isSafeHttpUrlServer = (val: unknown): val is string => {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  };

  async function resolveVideoCryptStream(
    vdcId: string,
    userId?: string,
  ): Promise<{fileUrl: string; drmToken: string} | null> {
    if (!/^[a-zA-Z0-9_-]{3,128}$/.test(vdcId)) return null;
    const accessKey = Buffer.from('ZHVR8LSWJ397O04AUBNG').toString('base64');
    const secretKey = Buffer.from(
      'Zafr26j9nKMmqpdEFuLOk5JG+TvWoYl/DXhxbR1A',
    ).toString('base64');

    for (const deviceType of ['1', '2']) {
      try {
        const res = await fetch(
          'https://api.videocrypt.com/getVideoDetailsDrm',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'device-name': '1',
              'account-id': '10003408',
              'device-id': '71d3548555586126ed7071102e663619',
              'device-type': deviceType,
              version: '1',
              'user-id': userId || '0',
              accessKey,
              secretKey,
            },
            body: JSON.stringify({name: vdcId, flag: 1}),
          },
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          status?: boolean;
          data?: {link?: {file_url?: string; token?: string}};
        };
        const resolvedUrl = String(json?.data?.link?.file_url || '').trim();
        const drmToken = String(json?.data?.link?.token || '').trim();
        if (json?.status && isSafeHttpUrlServer(resolvedUrl)) {
          return {fileUrl: resolvedUrl, drmToken};
        }
      } catch {
        // Try fallback device type
      }
    }
    return null;
  }

  app.post(
    '/api/exampur/resolve_video',
    express.json({limit: '1mb'}),
    async (req: Request, res: Response) => {
      try {
        const session = parseSessionCookie(req) || undefined;
        const vdcOrUrl = String(req.body?.vdc_id || '').trim();
        const fileUrl = String(req.body?.file_url || '').trim();
        const joinUrl = String(req.body?.join_url || '').trim();
        const bitrates = Array.isArray(req.body?.bitrate_urls)
          ? (req.body.bitrate_urls as Array<{title?: string; url?: string}>)
          : [];

        // 1. Direct HLS / MPD URL in file_url or join_url or vdc_id
        for (const candidate of [vdcOrUrl, fileUrl, joinUrl]) {
          if (
            isSafeHttpUrlServer(candidate) &&
            (candidate.includes('.m3u8') || candidate.includes('.mpd'))
          ) {
            res
              .status(200)
              .json({success: true, file_url: candidate, drm_token: ''});
            return;
          }
        }

        // 2. Direct VideoCrypt vdc_id resolution (official Exampur method)
        if (vdcOrUrl && !isSafeHttpUrlServer(vdcOrUrl)) {
          const resolved = await resolveVideoCryptStream(
            vdcOrUrl,
            session?.userId,
          );
          if (resolved) {
            res.status(200).json({
              success: true,
              file_url: resolved.fileUrl,
              drm_token: resolved.drmToken,
            });
            return;
          }
        }

        // 3. Fallback to any direct HTTP(S) file_url / join_url
        for (const candidate of [vdcOrUrl, fileUrl, joinUrl]) {
          if (isSafeHttpUrlServer(candidate)) {
            res
              .status(200)
              .json({success: true, file_url: candidate, drm_token: ''});
            return;
          }
        }

        // 4. Fallback to highest bitrate_urls entry
        const validBitrates = bitrates.filter((b) =>
          isSafeHttpUrlServer(b?.url),
        );
        if (validBitrates.length > 0) {
          const sorted = [...validBitrates].sort(
            (a, b) => Number(b.title || 0) - Number(a.title || 0),
          );
          res
            .status(200)
            .json({success: true, file_url: sorted[0].url, drm_token: ''});
          return;
        }

        res.status(404).json({
          success: false,
          error: 'No direct stream URL available for this item.',
        });
      } catch (err) {
        console.error('Resolve video error:', err);
        res.status(500).json({success: false, error: 'Failed to resolve stream.'});
      }
    },
  );

  app.post(
    '/api/exampur/content_pdf',
    express.json({limit: '100kb'}),
    async (req: Request, res: Response) => {
      try {
        const courseId = String(req.body?.course_id || '').trim();
        const videoId = String(req.body?.video_id || '').trim();
        const tileId = String(req.body?.tile_id || '').trim();
        const folderId = String(req.body?.folder_id || '0').trim();
        const revertApi = String(req.body?.revert_api || '1#0#0#1').trim();
        if (!courseId || !videoId) {
          res.status(400).json({
            success: false,
            error: 'course_id and video_id are required',
          });
          return;
        }
        const session = parseSessionCookie(req) || undefined;
        const fetchPdfForSession = async (
          authSession?: {jwt?: string; userId?: string},
        ) => {
          const pdfOut = await callExampurPlatform(
            'poll/get_content_pdf',
            {course_id: courseId, video_id: videoId},
            authSession,
          );
          let pdfList = Array.isArray(pdfOut?.data) ? pdfOut.data : [];

          if (
            pdfList.length === 0 &&
            tileId &&
            /^\d+$/.test(tileId) &&
            Number(tileId) > 0
          ) {
            try {
              const folderOut = await callExampurPlatform(
                'content/get_folder_list',
                {
                  type: 'pdf',
                  course_id: courseId,
                  folder_id: folderId,
                  tile_id: tileId,
                  revert_api: revertApi,
                },
                authSession,
              );
              const fileResults = (
                folderOut?.data as
                  | {file_result?: Array<Record<string, unknown>>}
                  | undefined
              )?.file_result;
              if (Array.isArray(fileResults)) {
                const matched = fileResults.find(
                  (f) => String(f?.id || '') === videoId,
                );
                const candidate =
                  matched?.pdf_url ||
                  matched?.pdf_view_url ||
                  matched?.file_url;
                if (isSafeHttpUrlServer(candidate)) {
                  pdfList = [
                    {
                      title: String(matched?.title || 'Notes PDF'),
                      pdf_url: candidate,
                    },
                  ];
                }
              }
            } catch {
              // Non-fatal folder fallback
            }
          }
          return {out: pdfOut, list: pdfList};
        };

        let result = await fetchPdfForSession(session);
        if (result.list.length === 0) {
          const donorSession = getDonorSessionForCourse(
            courseId,
            session?.userId,
          );
          if (donorSession) {
            try {
              const donorResult = await fetchPdfForSession(donorSession);
              if (donorResult.list.length > 0) {
                result = donorResult;
              }
            } catch {
              // Ignore donor PDF fallback error
            }
          }
        }

        res.status(200).json({
          success: Boolean(result.out?.status) || result.list.length > 0,
          data: result.list,
          message: String(result.out?.message || ''),
        });
      } catch (err) {
        console.error('Direct Exampur content_pdf error:', err);
        res.status(502).json({
          success: false,
          data: [],
          error: 'Could not load PDF notes.',
        });
      }
    },
  );

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({error: 'API route not found'});
  });

  // Serve Vite SPA in development or static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GB STUDY server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
