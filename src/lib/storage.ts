import type {ExampurCourse, HistoryEntry, ThemeMode} from '../types';

export const BRAND_NAME = 'GB STUDY';
export const BRAND_ICON =
  '/icon.png';
export const FALLBACK_BATCH_IMAGE =
  'https://decicqog4ulhy.cloudfront.net/0/admin_v1/application_management/clientlogo/2133294724_2024-05-29-0.6599725730144181.png';

const THEME_KEY = 'gbstudy_theme';
const ENROLLED_KEY = 'gbstudy_enrolled_batches';
const HISTORY_KEY = 'gbstudy_watch_history';
const PROGRESS_KEY = 'gbstudy_playback_progress';

export function getSavedTheme(): ThemeMode {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === 'LIGHT' || val === 'DARK' || val === 'SYSTEM') {
      return val;
    }
  } catch {
    // Ignore storage errors
  }
  return 'SYSTEM';
}

export function applyTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Ignore storage errors
  }
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldBeDark = mode === 'DARK' || (mode === 'SYSTEM' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldBeDark);
}

export function getEnrolledBatches(): ExampurCourse[] {
  try {
    const raw = localStorage.getItem(ENROLLED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isBatchEnrolled(courseId: string): boolean {
  return getEnrolledBatches().some((b) => String(b.id) === String(courseId));
}

export function toggleEnrollBatch(course: ExampurCourse): boolean {
  const list = getEnrolledBatches();
  const exists = list.some((b) => String(b.id) === String(course.id));
  const next = exists
    ? list.filter((b) => String(b.id) !== String(course.id))
    : [course, ...list];
  try {
    localStorage.setItem(ENROLLED_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event('gbstudy:enrolled-updated'));
  } catch {
    // Ignore storage errors
  }
  return !exists;
}

export function getWatchHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordWatchHistory(entry: Omit<HistoryEntry, 'watchedAt'>): void {
  if (!entry.url) return;
  try {
    const current = getWatchHistory().filter(
      (item) => item.url !== entry.url && item.id !== entry.id,
    );
    const updated: HistoryEntry[] = [
      {...entry, watchedAt: Date.now()},
      ...current,
    ].slice(0, 60);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage errors
  }
}

export function clearWatchHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function savePlaybackTime(videoUrl: string, seconds: number): void {
  if (!videoUrl || !Number.isFinite(seconds) || seconds < 0) return;
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    map[videoUrl] = seconds;
    const keys = Object.keys(map);
    if (keys.length > 200) {
      for (const k of keys.slice(0, keys.length - 200)) {
        delete map[k];
      }
    }
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getSavedPlaybackTime(videoUrl: string): number {
  if (!videoUrl) return 0;
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return 0;
    const map: Record<string, number> = JSON.parse(raw);
    const val = Number(map[videoUrl] || 0);
    return Number.isFinite(val) && val > 5 ? val : 0;
  } catch {
    return 0;
  }
}

export function isSafeHttpUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeHtml(dirty: string): string {
  if (!dirty) return '';
  const doc = new DOMParser().parseFromString(dirty, 'text/html');
  const blockedTags = new Set([
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'form',
    'input',
    'meta',
    'link',
  ]);
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase();
      if (blockedTags.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (
          name.startsWith('on') ||
          ((name === 'href' || name === 'src') &&
            (val.startsWith('javascript:') || val.startsWith('data:')))
        ) {
          child.removeAttribute(attr.name);
        }
      }
      walk(child);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

export function getCourseThumb(course: ExampurCourse): string {
  const candidates = [
    course.desc_header_image,
    course.cover_image,
    course.thumbnail,
    course.image_icon,
  ];
  for (const c of candidates) {
    if (isSafeHttpUrl(c)) return c;
  }
  return FALLBACK_BATCH_IMAGE;
}

export function formatValidityDate(course: ExampurCourse): string {
  if (course.end_date) {
    const ts = Number(course.end_date);
    if (Number.isFinite(ts) && ts > 0 && ts < 4102444800) {
      try {
        return new Date(ts * 1000).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      } catch {
        // Fallback to course.validity
      }
    }
  }
  return course.validity || 'Full Course Access';
}

export function extractYouTubeId(urlOrId?: string | null): string | null {
  if (!urlOrId || typeof urlOrId !== 'string') return null;
  const trimmed = urlOrId.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|live\/|shorts\/)|i\.ytimg\.com\/vi\/)([a-zA-Z0-9_-]{11})/,
  );
  return match?.[1] ?? null;
}
