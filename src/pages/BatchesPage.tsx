import {useEffect, useMemo, useState} from 'react';
import {Search} from 'lucide-react';
import type {ExampurCourse} from '../types';
import {BatchCard} from '../components/BatchCard';
import {getEnrolledBatches, toggleEnrollBatch} from '../lib/storage';

interface BatchesPageProps {
  onOpenCourse: (courseId: string) => void;
}

const CACHE_KEY = 'gbstudy_exampur_courses_v2';

function sortNewBatchesFirst(list: ExampurCourse[]): ExampurCourse[] {
  return [...list].sort((a, b) => {
    const aNew = a.extra_json?.is_new === '1' ? 1 : 0;
    const bNew = b.extra_json?.is_new === '1' ? 1 : 0;
    if (bNew !== aNew) return bNew - aNew;

    const aTrend = a.extra_json?.is_trending === '1' ? 1 : 0;
    const bTrend = b.extra_json?.is_trending === '1' ? 1 : 0;
    if (bTrend !== aTrend) return bTrend - aTrend;

    const aId = Number(a.id) || 0;
    const bId = Number(b.id) || 0;
    if (bId !== aId) return bId - aId;

    const aStart = Number(a.start_date) || 0;
    const bStart = Number(b.start_date) || 0;
    return bStart - aStart;
  });
}

export function BatchesPage({onOpenCourse}: BatchesPageProps) {
  const [courses, setCourses] = useState<ExampurCourse[]>([]);
  const [donatedMap, setDonatedMap] = useState<Map<string, ExampurCourse>>(
    () => new Map(),
  );
  const [filterTab, setFilterTab] = useState<'all' | 'donated'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(24);
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(() => {
    return new Set(getEnrolledBatches().map((b) => String(b.id)));
  });

  useEffect(() => {
    let active = true;

    async function loadDonated() {
      try {
        const res = await fetch('/api/exampur/donated-batches');
        if (!res.ok) return;
        const json = await res.json();
        if (!active || !json?.success || !Array.isArray(json.batches)) return;
        const nextMap = new Map<string, ExampurCourse>();
        for (const b of json.batches as ExampurCourse[]) {
          const bid = String(b?.id || '');
          if (bid) nextMap.set(bid, b);
        }
        setDonatedMap(nextMap);
      } catch {
        // Ignore non-fatal donated fetch error
      }
    }

    async function load() {
      try {
        const cached = sessionStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0 && active) {
            setCourses(sortNewBatchesFirst(parsed));
            setLoading(false);
          }
        }
      } catch {
        // Ignore cache error
      }

      try {
        const [res] = await Promise.all([
          fetch('/api/exampur/courses'),
          loadDonated(),
        ]);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!active) return;
        if (json?.success && Array.isArray(json.courses)) {
          const sorted = sortNewBatchesFirst(json.courses);
          setCourses(sorted);
          setError(null);
          try {
            sessionStorage.setItem(CACHE_KEY, JSON.stringify(sorted));
          } catch {
            // Ignore storage quota error
          }
        } else {
          throw new Error('Could not load batches');
        }
      } catch (err) {
        if (active && courses.length === 0) {
          setError(
            err instanceof Error ? err.message : 'Could not load batches.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    const onDonationsUpdated = () => {
      loadDonated();
    };
    window.addEventListener('gbstudy:donations-updated', onDonationsUpdated);
    return () => {
      active = false;
      window.removeEventListener(
        'gbstudy:donations-updated',
        onDonationsUpdated,
      );
    };
  }, []);

  const enrichedCourses = useMemo(() => {
    if (donatedMap.size === 0) {
      return courses.map((c) => (c.donorCount ? {...c, donorCount: 0} : c));
    }
    const seen = new Set<string>();
    const list: ExampurCourse[] = [];
    for (const c of courses) {
      const cid = String(c.id || '');
      if (!cid || seen.has(cid)) continue;
      seen.add(cid);
      const donated = donatedMap.get(cid);
      list.push(
        donated
          ? {...c, donorCount: donated.donorCount, donatedAt: donated.donatedAt}
          : {...c, donorCount: 0},
      );
    }
    for (const [cid, donated] of donatedMap.entries()) {
      if (!seen.has(cid)) {
        seen.add(cid);
        list.unshift(donated);
      }
    }
    return list;
  }, [courses, donatedMap]);

  const filtered = useMemo(() => {
    const base =
      filterTab === 'donated'
        ? enrichedCourses.filter((c) => (c.donorCount || 0) > 0)
        : enrichedCourses;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((c) => (c.title || '').toLowerCase().includes(q));
  }, [enrichedCourses, filterTab, search]);

  const visibleCourses = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );

  const handleToggleEnroll = (course: ExampurCourse) => {
    toggleEnrollBatch(course);
    setEnrolledIds(new Set(getEnrolledBatches().map((b) => String(b.id))));
  };

  return (
    <div className="container mx-auto px-4 py-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setVisibleCount(24);
        }}
        className="divshadow mb-4 flex flex-wrap items-center gap-3 sm:gap-5"
      >
        <div className="relative w-full">
          <div className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3">
            <Search strokeWidth={3} className="h-4 w-4" />
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(24);
            }}
            className="divshadow block w-full rounded-md border bg-foreground/10 p-4 ps-10 pe-24 text-sm outline-none focus:outline-none"
            placeholder="Search Your Batch"
          />
          <button
            type="submit"
            className="absolute bottom-2.5 end-2.5 rounded-lg bg-green-400 px-4 py-2 text-sm font-medium text-white hover:bg-green-600 dark:bg-green-500 transition-colors"
          >
            Search
          </button>
        </div>
      </form>

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setFilterTab('all');
            setVisibleCount(24);
          }}
          className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            filterTab === 'all'
              ? 'border-[#5a4bda] bg-[#5a4bda] text-white'
              : 'bg-background text-foreground hover:bg-accent'
          }`}
        >
          All Batches ({enrichedCourses.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setFilterTab('donated');
            setVisibleCount(24);
          }}
          className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            filterTab === 'donated'
              ? 'border-emerald-600 bg-emerald-600 text-white'
              : 'bg-background text-foreground hover:bg-accent'
          }`}
        >
          Donated Batches ({donatedMap.size})
        </button>
      </div>

      {loading && courses.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({length: 6}).map((_, idx) => (
            <article
              key={idx}
              className="overflow-hidden rounded-xl border bg-background p-4 divshadow space-y-4"
            >
              <div className="skeleton-shimmer h-6 w-3/4 rounded" />
              <div className="skeleton-shimmer aspect-video w-full rounded-lg" />
              <div className="skeleton-shimmer h-4 w-1/2 rounded" />
              <div className="flex gap-2">
                <div className="skeleton-shimmer h-10 flex-1 rounded-md" />
                <div className="skeleton-shimmer h-10 flex-1 rounded-md" />
              </div>
            </article>
          ))}
        </div>
      ) : error && courses.length === 0 ? (
        <div className="rounded-xl border bg-background p-10 text-center divshadow">
          <p className="text-sm text-muted-foreground mb-4">{error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-green-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-green-600"
          >
            Retry
          </button>
        </div>
      ) : visibleCourses.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {visibleCourses.map((batch) => (
              <BatchCard
                key={batch.id}
                batch={batch}
                enrolled={enrolledIds.has(String(batch.id))}
                onOpen={() => onOpenCourse(String(batch.id))}
                onToggleEnroll={() => handleToggleEnroll(batch)}
              />
            ))}
          </div>

          {visibleCourses.length < filtered.length && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + 24)}
                className="rounded-lg border bg-background px-6 py-2.5 text-sm font-medium divshadow transition hover:bg-accent"
              >
                Load More Batches ({filtered.length - visibleCourses.length} remaining)
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No batches found.
        </p>
      )}
    </div>
  );
}
