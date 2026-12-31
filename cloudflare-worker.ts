interface AssetsBinding {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

interface WorkerEnv {
  ASSETS: AssetsBinding;
  SESSION_SECRET?: string;
  FALLBACK_API_ORIGIN?: string;
}

interface WorkerCtx {
  waitUntil: (promise: Promise<unknown>) => void;
}

interface ExampurSessionData {
  jwt: string;
  userId: string;
  exp: number;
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

const EXAMPUR_AUTH_ORIGIN = 'https://appapi.videocrypt.in/data_model';
const EXAMPUR_APP_ID = '724';
const EXAMPUR_API_AUTH = "Bearer 01*#NerglnwwebOI)30@I*Dm'@@";
const VC_KEY_BASE = '%!F*&^$)_*%3f&B+';
const VC_IV_BASE = '#*$DJvyw2w%!_-$@';

const BRAND_NAME = 'GB STUDY';
const BRAND_ICON_ASSET_PATH =
  '/icon.png';
const SESSION_COOKIE_NAME = 'gb_exampur_session';
// Set SESSION_SECRET in Cloudflare environment variables
const BUILD_TIME_SECRET = '__SESSION_SECRET_PLACEHOLDER__';
const DEFAULT_FALLBACK_ORIGIN = '';

const ICON_PATHS = new Set([
  '/icon-192x192.png',
  '/icon-512x512.png',
  '/favicon.ico',
  '/apple-touch-icon.png',
]);

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  return base64ToBytes(b64);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function getEdgeCache(): Cache | undefined {
  try {
    return (caches as unknown as {default?: Cache}).default;
  } catch {
    return undefined;
  }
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

async function getVcKeyAndIv(userId?: string) {
  const seed = getVcSeed(userId);
  const keyStr = vcPad16(permuteVcKey(VC_KEY_BASE, seed));
  const ivStr = vcPad16(permuteVcKey(VC_IV_BASE, seed));
  const keyBytes = textEncoder.encode(keyStr);
  const ivBytes = textEncoder.encode(ivStr);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    {name: 'AES-CBC'},
    false,
    ['encrypt', 'decrypt'],
  );
  return {cryptoKey, ivBytes};
}

async function vcEncrypt(
  payload: Record<string, unknown>,
  userId?: string,
): Promise<string> {
  const {cryptoKey, ivBytes} = await getVcKeyAndIv(userId);
  const plainBytes = textEncoder.encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt(
    {name: 'AES-CBC', iv: toArrayBuffer(ivBytes)},
    cryptoKey,
    toArrayBuffer(plainBytes),
  );
  const encryptedB64 = bytesToBase64(new Uint8Array(cipherBuf));
  const ivTag = bytesToBase64(textEncoder.encode('1234567890123456'));
  return `${encryptedB64}:${ivTag}`;
}

async function vcDecrypt(
  rawText: string,
  userId?: string,
): Promise<Record<string, unknown>> {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed) as Record<string, unknown>;
  }
  const {cryptoKey, ivBytes} = await getVcKeyAndIv(userId);
  const [cipherB64] = trimmed.split(':');
  const cipherBytes = base64ToBytes(cipherB64);
  const plainBuf = await crypto.subtle.decrypt(
    {name: 'AES-CBC', iv: toArrayBuffer(ivBytes)},
    cryptoKey,
    toArrayBuffer(cipherBytes),
  );
  return JSON.parse(textDecoder.decode(plainBuf)) as Record<string, unknown>;
}

function extractUserIdFromJwt(jwtToken: string): string {
  try {
    const parts = jwtToken.split('.');
    if (parts.length < 2) return '';
    const decoded = JSON.parse(
      textDecoder.decode(fromBase64Url(parts[1])),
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
  const body = await vcEncrypt(payload, userId);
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
  const parsed = await vcDecrypt(text, userId);
  if (typeof parsed.data === 'string' && parsed.data.includes(':')) {
    try {
      return await vcDecrypt(parsed.data, userId);
    } catch {
      return parsed;
    }
  }
  return parsed;
}

function getSessionSecret(env: WorkerEnv): string {
  if (env.SESSION_SECRET && env.SESSION_SECRET.trim()) {
    return env.SESSION_SECRET.trim();
  }
  return BUILD_TIME_SECRET;
}

async function hmacSign(secret: string, input: string): Promise<string> {
  const keyBytes = textEncoder.encode(secret);
  const key = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    toArrayBuffer(textEncoder.encode(input)),
  );
  return toBase64Url(new Uint8Array(sigBuf));
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function signSession(
  secret: string,
  data: ExampurSessionData,
): Promise<string> {
  const payloadB64 = toBase64Url(textEncoder.encode(JSON.stringify(data)));
  const sig = await hmacSign(secret, payloadB64);
  return `${payloadB64}.${sig}`;
}

async function parseSessionCookie(
  request: Request,
  env: WorkerEnv,
): Promise<ExampurSessionData | null> {
  const cookieHeader = request.headers.get('cookie');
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
  const expectedSig = await hmacSign(getSessionSecret(env), payloadB64);
  if (!timingSafeEqualStr(sig, expectedSig)) return null;
  try {
    const data = JSON.parse(
      textDecoder.decode(fromBase64Url(payloadB64)),
    ) as ExampurSessionData;
    if (!data?.jwt || !data?.userId || Date.now() > Number(data.exp || 0)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function isHttpsRequest(request: Request): boolean {
  const url = new URL(request.url);
  return (
    url.protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https'
  );
}

async function buildSessionCookieHeader(
  request: Request,
  env: WorkerEnv,
  jwtToken: string,
  userId: string,
): Promise<string> {
  const isHttps = isHttpsRequest(request);
  const token = await signSession(getSessionSecret(env), {
    jwt: jwtToken,
    userId,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
  });
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ].join('; ');
}

function buildClearSessionCookieHeader(request: Request): string {
  const isHttps = isHttpsRequest(request);
  return [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ].join('; ');
}

function isAllowedSameOrigin(request: Request): boolean {
  const hostHeader = (
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    new URL(request.url).host ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!hostHeader) return true;

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === hostHeader;
    } catch {
      return false;
    }
  }

  return true;
}

function isSafeHttpUrlServer(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(body), {status, headers});
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const data = await request.json();
    return data && typeof data === 'object'
      ? (data as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

// Isolate-local caches & donation registry
let cachedCourses: Record<string, unknown>[] = [];
let cachedCoursesAt = 0;
let coursesFetchPromise: Promise<Record<string, unknown>[]> | null = null;
const COURSES_CACHE_TTL_MS = 10 * 60 * 1000;

const freeEnrolledCache = new Set<string>();
const donorSessions = new Map<string, DonorSessionRecord>();
const donatedCourseIndex = new Map<string, DonatedCourseRecord>();
const unlockedBatchCache = new Map<string, Record<string, unknown>>();
let fallbackBreakerOpenUntil = 0;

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

async function fetchAllExampurCourses(
  ctx: WorkerCtx,
  session?: {jwt?: string; userId?: string},
): Promise<Record<string, unknown>[]> {
  if (
    cachedCourses.length > 0 &&
    Date.now() - cachedCoursesAt < COURSES_CACHE_TTL_MS
  ) {
    return cachedCourses;
  }

  const edgeCache = getEdgeCache();
  const edgeCacheUrl = 'https://gbstudy-cache.internal/exampur/courses-v1';
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(edgeCacheUrl);
      if (hit) {
        const parsed = (await hit.json()) as Record<string, unknown>[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          cachedCourses = parsed;
          cachedCoursesAt = Date.now();
          return parsed;
        }
      }
    } catch {
      // Ignore edge cache read error
    }
  }

  if (coursesFetchPromise) {
    return coursesFetchPromise;
  }

  coursesFetchPromise = (async () => {
    const collected: Record<string, unknown>[] = [];
    const seen = new Set<string>();
    const batchSize = 5;
    // Fetch catalog pages in small parallel batches
    for (let start = 1; start <= 30; start += batchSize) {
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
      if (edgeCache) {
        ctx.waitUntil(
          edgeCache
            .put(
              edgeCacheUrl,
              new Response(JSON.stringify(collected), {
                headers: {
                  'Content-Type': 'application/json',
                  'Cache-Control': 'public, max-age=600',
                },
              }),
            )
            .catch(() => {}),
        );
      }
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

async function fetchCachedFallback(
  env: WorkerEnv,
  ctx: WorkerCtx,
  cacheKey: string,
  endpointPath: '/api/exampur/detail' | '/api/exampur/master',
  payload: Record<string, unknown>,
  validateUnlocked: (out: Record<string, unknown>) => boolean,
): Promise<{out: Record<string, unknown>; fromCache: boolean} | null> {
  const memHit = unlockedBatchCache.get(cacheKey);
  if (memHit) {
    return {out: memHit, fromCache: true};
  }

  const edgeCache = getEdgeCache();
  const edgeCacheUrl = `https://gbstudy-cache.internal/unlock/${encodeURIComponent(cacheKey)}`;
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(edgeCacheUrl);
      if (hit) {
        const parsed = (await hit.json()) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          unlockedBatchCache.set(cacheKey, parsed);
          return {out: parsed, fromCache: true};
        }
      }
    } catch {
      // Ignore edge cache error
    }
  }

  const origin = (env.FALLBACK_API_ORIGIN ?? DEFAULT_FALLBACK_ORIGIN)
    .trim()
    .replace(/\/+$/, '');
  if (!origin || Date.now() < fallbackBreakerOpenUntil) {
    return null;
  }

  try {
    const res = await fetch(`${origin}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      if (res.status === 403 || res.status === 429 || res.status >= 500) {
        fallbackBreakerOpenUntil = Date.now() + 60_000;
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
      if (unlockedBatchCache.size >= 1500) {
        const firstKey = unlockedBatchCache.keys().next().value;
        if (firstKey) unlockedBatchCache.delete(firstKey);
      }
      unlockedBatchCache.set(cacheKey, out);
      if (edgeCache) {
        ctx.waitUntil(
          edgeCache
            .put(
              edgeCacheUrl,
              new Response(JSON.stringify(out), {
                headers: {
                  'Content-Type': 'application/json',
                  'Cache-Control': 'public, max-age=31536000',
                },
              }),
            )
            .catch(() => {}),
        );
      }
      return {out, fromCache: false};
    }
    return null;
  } catch {
    fallbackBreakerOpenUntil = Date.now() + 60_000;
    return null;
  }
}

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

async function resolveVideoCryptStream(
  vdcId: string,
  userId?: string,
): Promise<{fileUrl: string; drmToken: string} | null> {
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(vdcId)) return null;
  const accessKey = btoa('ZHVR8LSWJ397O04AUBNG');
  const secretKey = btoa('Zafr26j9nKMmqpdEFuLOk5JG+TvWoYl/DXhxbR1A');

  for (const deviceType of ['1', '2']) {
    try {
      const res = await fetch('https://api.videocrypt.com/getVideoDetailsDrm', {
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
      });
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

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx: WorkerCtx,
  ): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();

    if (pathname === '/sw.js' && method === 'GET') {
      return new Response(
        'self.addEventListener("install",function(){self.skipWaiting();});self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}).then(function(){return self.registration.unregister();}));});',
        {
          status: 200,
          headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        },
      );
    }

    if (pathname === '/manifest.webmanifest' && method === 'GET') {
      return new Response(
        JSON.stringify({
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
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/manifest+json; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
        },
      );
    }

    if (ICON_PATHS.has(pathname) && method === 'GET') {
      const iconReq = new Request(
        new URL(BRAND_ICON_ASSET_PATH, request.url),
        {method: 'GET'},
      );
      const asset = await env.ASSETS.fetch(iconReq);
      if (asset.ok) {
        const headers = new Headers(asset.headers);
        headers.set('Content-Type', 'image/png');
        headers.set('Cache-Control', 'public, max-age=3600');
        return new Response(asset.body, {status: 200, headers});
      }
      return env.ASSETS.fetch(request);
    }

    if (pathname === '/api/check-access-status' && method === 'GET') {
      return jsonResponse({
        access: true,
        expiry: Date.now() + 365 * 24 * 60 * 60 * 1000,
      });
    }

    if (pathname === '/api/exampur-auth/check-user' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const mobile = String(body.mobile || '').trim();
        const email = String(body.email || '').trim();
        if (!mobile && !email) {
          return jsonResponse(
            {status: false, message: 'Mobile or email is required'},
            400,
          );
        }
        const out = await callExampurPlatform('users/check_user', {
          email,
          mobile,
        });
        const isRegister = Boolean(
          out.is_register ??
            (out.data as Record<string, unknown> | undefined)?.is_register,
        );
        return jsonResponse({
          status: Boolean(out.status),
          message: String(out.message || ''),
          is_register: isRegister,
        });
      } catch {
        return jsonResponse(
          {status: false, message: 'Unable to reach Exampur servers right now.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur-auth/login' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const identifier = String(body.mobile || body.email || '').trim();
        const password = String(body.password || '');
        if (!identifier || !password) {
          return jsonResponse(
            {status: false, message: 'Mobile/Email and password are required'},
            400,
          );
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
          return jsonResponse(
            {
              status: false,
              message: String(out.message || 'Invalid Exampur credentials'),
            },
            401,
          );
        }

        const userId = extractUserIdFromJwt(jwtToken);
        const setCookie = await buildSessionCookieHeader(
          request,
          env,
          jwtToken,
          userId,
        );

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
          // Non-fatal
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
          // Non-fatal
        }

        const donateBatches = Boolean(body.donateBatches);
        const donatedCount = syncUserDonations(
          {jwt: jwtToken, userId},
          myCourses,
          donateBatches,
        );

        return jsonResponse(
          {
            status: true,
            message: String(out.message || 'Login successful'),
            user: {
              id: userId,
              name: String(profile?.name || data?.name || 'Exampur Student'),
              email: String(profile?.email || data?.email || ''),
              mobile: String(profile?.mobile || data?.mobile || identifier),
              profile_picture: String(profile?.profile_picture || ''),
              donating: donateBatches,
              donatedCount,
            },
            myCourses,
            donating: donateBatches,
            donatedCount,
          },
          200,
          {'Set-Cookie': setCookie},
        );
      } catch {
        return jsonResponse(
          {status: false, message: 'Login request to Exampur failed.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur-auth/send-otp' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const mobile = String(body.mobile || body.email || '').trim();
        const name = String(body.name || '').trim();
        const otp = body.otp ? String(body.otp).trim() : 0;
        const isRegistration = Number(body.is_registration ?? 0);
        const resend = Number(body.resend ?? 0);
        const donateBatches = Boolean(body.donateBatches);
        if (!mobile) {
          return jsonResponse(
            {status: false, message: 'Mobile or email is required'},
            400,
          );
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
        const extraHeaders: Record<string, string> = {};

        if (out.status && jwtToken) {
          const userId = extractUserIdFromJwt(jwtToken);
          extraHeaders['Set-Cookie'] = await buildSessionCookieHeader(
            request,
            env,
            jwtToken,
            userId,
          );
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

        return jsonResponse(
          {
            status: Boolean(out.status),
            message: String(out.message || ''),
            loggedIn: Boolean(out.status && jwtToken),
            user,
            myCourses,
            donating: donateBatches,
            donatedCount,
          },
          out.status ? 200 : 400,
          extraHeaders,
        );
      } catch {
        return jsonResponse(
          {status: false, message: 'OTP request to Exampur failed.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur-auth/register' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const name = String(body.name || '').trim();
        const mobile = String(body.mobile || '').trim();
        const email = String(body.email || '').trim();
        const password = String(body.password || '');
        const otp = String(body.otp || '').trim();
        const donateBatches = Boolean(body.donateBatches);
        if (!name || (!mobile && !email) || password.length < 6 || !otp) {
          return jsonResponse(
            {
              status: false,
              message:
                'Name, mobile/email, 6+ char password, and OTP are required',
            },
            400,
          );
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
          return jsonResponse(
            {
              status: false,
              message: String(out.message || 'Registration failed'),
            },
            400,
          );
        }
        const userId = extractUserIdFromJwt(jwtToken);
        const setCookie = await buildSessionCookieHeader(
          request,
          env,
          jwtToken,
          userId,
        );
        syncUserDonations({jwt: jwtToken, userId}, [], donateBatches);
        return jsonResponse(
          {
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
          },
          200,
          {'Set-Cookie': setCookie},
        );
      } catch {
        return jsonResponse(
          {status: false, message: 'Registration request failed.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur-auth/reset-password' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const mobile = String(body.mobile || body.email || '').trim();
        const password = String(body.password || '');
        const otp = String(body.otp || '').trim();
        if (!mobile || password.length < 6 || !otp) {
          return jsonResponse(
            {
              status: false,
              message:
                'Mobile/email, new 6+ char password, and OTP are required',
            },
            400,
          );
        }
        const out = await callExampurPlatform('users/update_password', {
          mobile,
          password,
          otp,
        });
        return jsonResponse(
          {
            status: Boolean(out.status),
            message: String(out.message || ''),
          },
          out.status ? 200 : 400,
        );
      } catch {
        return jsonResponse(
          {status: false, message: 'Password reset failed.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur-auth/me' && method === 'GET') {
      const session = await parseSessionCookie(request, env);
      if (!session) {
        return jsonResponse({
          authenticated: false,
          user: null,
          myCourses: [],
        });
      }
      try {
        const profRes = await callExampurPlatform(
          'users/get_my_profile',
          {},
          session,
        );
        if (!profRes.status) {
          return jsonResponse(
            {
              authenticated: false,
              user: null,
              myCourses: [],
              message: String(profRes.message || ''),
            },
            200,
            {'Set-Cookie': buildClearSessionCookieHeader(request)},
          );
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
        return jsonResponse({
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
      } catch {
        return jsonResponse({
          authenticated: false,
          user: null,
          myCourses: [],
        });
      }
    }

    if (pathname === '/api/exampur-auth/logout' && method === 'POST') {
      if (!isAllowedSameOrigin(request)) {
        return jsonResponse(
          {status: false, message: 'Forbidden cross-origin request'},
          403,
        );
      }
      const session = await parseSessionCookie(request, env);
      if (session) {
        try {
          await callExampurPlatform('users/logout', {}, session);
        } catch {
          // Best-effort
        }
      }
      return jsonResponse(
        {status: true},
        200,
        {'Set-Cookie': buildClearSessionCookieHeader(request)},
      );
    }

    if (pathname === '/api/exampur/donated-batches' && method === 'GET') {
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
      return jsonResponse({
        success: true,
        count: batches.length,
        batches,
      });
    }

    if (pathname === '/api/exampur/donation-setting' && method === 'POST') {
      if (!isAllowedSameOrigin(request)) {
        return jsonResponse(
          {success: false, error: 'Forbidden cross-origin request'},
          403,
        );
      }
      const session = await parseSessionCookie(request, env);
      if (!session?.jwt || !session?.userId) {
        return jsonResponse(
          {
            success: false,
            error: 'Please sign in with your Exampur account first.',
          },
          401,
        );
      }
      const body = await readJsonBody(request);
      if (typeof body.enabled !== 'boolean') {
        return jsonResponse(
          {success: false, error: 'enabled boolean is required'},
          400,
        );
      }
      if (!body.enabled) {
        syncUserDonations(session, [], false);
        return jsonResponse({success: true, donating: false, donatedCount: 0});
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
        return jsonResponse({
          success: true,
          donating: true,
          donatedCount,
          myCourses,
        });
      } catch {
        return jsonResponse(
          {
            success: false,
            error: 'Could not sync your batches for donation right now.',
          },
          502,
        );
      }
    }

    if (pathname === '/api/exampur/courses' && method === 'GET') {
      try {
        const session = (await parseSessionCookie(request, env)) || undefined;
        const baseCourses = await fetchAllExampurCourses(ctx, session);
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
        return jsonResponse({
          success: true,
          count: courses.length,
          courses,
        });
      } catch {
        return jsonResponse(
          {
            success: false,
            count: 0,
            courses: [],
            error: 'Could not load Exampur courses.',
          },
          502,
        );
      }
    }

    if (pathname === '/api/exampur/free_enroll' && method === 'POST') {
      try {
        if (!isAllowedSameOrigin(request)) {
          return jsonResponse(
            {success: false, error: 'Forbidden cross-origin request'},
            403,
          );
        }
        const body = await readJsonBody(request);
        const courseId = String(body.course_id || '').trim();
        if (!courseId) {
          return jsonResponse(
            {success: false, error: 'course_id is required'},
            400,
          );
        }
        const session = (await parseSessionCookie(request, env)) || undefined;
        if (!session?.jwt || !session?.userId) {
          return jsonResponse(
            {
              success: false,
              error: 'Please sign in with your Exampur account first.',
            },
            401,
          );
        }
        const enrolled = await ensureFreeBatchEnrolled(courseId, session);
        return jsonResponse({success: enrolled});
      } catch {
        return jsonResponse(
          {success: false, error: 'Could not enroll in free batch.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur/detail' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const courseId = String(body.course_id || '').trim();
        const parentId = String(body.parent_id || '0').trim();
        if (!courseId) {
          return jsonResponse(
            {success: false, error: 'course_id is required'},
            400,
          );
        }
        const session = (await parseSessionCookie(request, env)) || undefined;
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
              // Ignore
            }
          }
        }

        if (
          !unlockedViaDonation &&
          (!out?.status || needsPaidUnlock(detailObj))
        ) {
          const fallbackDetail = await fetchCachedFallback(
            env,
            ctx,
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

        return jsonResponse({
          success: Boolean(out?.status),
          decodedResponse: out,
          data: out?.data ?? null,
          unlockedViaDonation,
          unlockedViaCache,
        });
      } catch {
        return jsonResponse(
          {success: false, error: 'Could not load Exampur course detail.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur/master' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const courseId = String(body.course_id || '').trim();
        if (!courseId) {
          return jsonResponse(
            {success: false, error: 'course_id is required'},
            400,
          );
        }
        const session = (await parseSessionCookie(request, env)) || undefined;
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
              // Ignore
            }
          }
        }

        if (
          !unlockedViaDonation &&
          (!out?.status || list.length === 0 || hasLockedItems)
        ) {
          const masterCacheKey = `master:${courseId}:${payload.tile_id}:${payload.type}:${payload.subject_id ?? ''}:${payload.topic_id ?? ''}:${payload.folder_id ?? ''}:${payload.layer}:${payload.page}`;
          const fallbackMaster = await fetchCachedFallback(
            env,
            ctx,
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

        return jsonResponse({
          success: Boolean(out?.status),
          decodedResponse: out,
          data: out?.data ?? null,
          unlockedViaDonation,
          unlockedViaCache,
        });
      } catch {
        return jsonResponse(
          {success: false, error: 'Could not load Exampur content data.'},
          502,
        );
      }
    }

    if (pathname === '/api/exampur/resolve_video' && method === 'POST') {
      try {
        const session = (await parseSessionCookie(request, env)) || undefined;
        const body = await readJsonBody(request);
        const vdcOrUrl = String(body.vdc_id || '').trim();
        const fileUrl = String(body.file_url || '').trim();
        const joinUrl = String(body.join_url || '').trim();
        const bitrates = Array.isArray(body.bitrate_urls)
          ? (body.bitrate_urls as Array<{title?: string; url?: string}>)
          : [];

        for (const candidate of [vdcOrUrl, fileUrl, joinUrl]) {
          if (
            isSafeHttpUrlServer(candidate) &&
            (candidate.includes('.m3u8') || candidate.includes('.mpd'))
          ) {
            return jsonResponse({
              success: true,
              file_url: candidate,
              drm_token: '',
            });
          }
        }

        if (vdcOrUrl && !isSafeHttpUrlServer(vdcOrUrl)) {
          const resolved = await resolveVideoCryptStream(
            vdcOrUrl,
            session?.userId,
          );
          if (resolved) {
            return jsonResponse({
              success: true,
              file_url: resolved.fileUrl,
              drm_token: resolved.drmToken,
            });
          }
        }

        for (const candidate of [vdcOrUrl, fileUrl, joinUrl]) {
          if (isSafeHttpUrlServer(candidate)) {
            return jsonResponse({
              success: true,
              file_url: candidate,
              drm_token: '',
            });
          }
        }

        const validBitrates = bitrates.filter((b) =>
          isSafeHttpUrlServer(b?.url),
        );
        if (validBitrates.length > 0) {
          const sorted = [...validBitrates].sort(
            (a, b) => Number(b.title || 0) - Number(a.title || 0),
          );
          return jsonResponse({
            success: true,
            file_url: sorted[0].url,
            drm_token: '',
          });
        }

        return jsonResponse(
          {
            success: false,
            error: 'No direct stream URL available for this item.',
          },
          404,
        );
      } catch {
        return jsonResponse(
          {success: false, error: 'Failed to resolve stream.'},
          500,
        );
      }
    }

    if (pathname === '/api/exampur/content_pdf' && method === 'POST') {
      try {
        const body = await readJsonBody(request);
        const courseId = String(body.course_id || '').trim();
        const videoId = String(body.video_id || '').trim();
        const tileId = String(body.tile_id || '').trim();
        const folderId = String(body.folder_id || '0').trim();
        const revertApi = String(body.revert_api || '1#0#0#1').trim();
        if (!courseId || !videoId) {
          return jsonResponse(
            {success: false, error: 'course_id and video_id are required'},
            400,
          );
        }

        const session = (await parseSessionCookie(request, env)) || undefined;
        const fetchPdfForSession = async (authSession?: {
          jwt?: string;
          userId?: string;
        }) => {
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
              // Ignore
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
              // Ignore
            }
          }
        }

        return jsonResponse({
          success: Boolean(result.out?.status) || result.list.length > 0,
          data: result.list,
          message: String(result.out?.message || ''),
        });
      } catch {
        return jsonResponse(
          {success: false, data: [], error: 'Could not load PDF notes.'},
          502,
        );
      }
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse({error: 'API route not found'}, 404);
    }

    // Serve static assets from Cloudflare Pages + SPA fallback to /index.html
    const assetRes = await env.ASSETS.fetch(request);
    if (
      assetRes.status === 404 &&
      method === 'GET' &&
      !pathname.split('/').pop()?.includes('.')
    ) {
      return env.ASSETS.fetch(
        new Request(new URL('/index.html', request.url), request),
      );
    }
    return assetRes;
  },
};
