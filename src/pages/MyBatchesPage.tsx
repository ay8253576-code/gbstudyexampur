import {useEffect, useMemo, useState} from 'react';
import {HeartHandshake} from 'lucide-react';
import type {ExampurCourse, ExampurUser} from '../types';
import {BatchCard} from '../components/BatchCard';
import {getEnrolledBatches, toggleEnrollBatch} from '../lib/storage';

interface MyBatchesPageProps {
  onOpenCourse: (courseId: string) => void;
  onBrowseAll: () => void;
  user: ExampurUser | null;
  accountCourses: ExampurCourse[];
  onOpenLogin: () => void;
  onToggleDonation?: (enabled: boolean) => void;
  donationUpdating?: boolean;
}

export function MyBatchesPage({
  onOpenCourse,
  onBrowseAll,
  user,
  accountCourses,
  onOpenLogin,
  onToggleDonation,
  donationUpdating = false,
}: MyBatchesPageProps) {
  const [localBatches, setLocalBatches] = useState<ExampurCourse[]>(() =>
    getEnrolledBatches(),
  );

  useEffect(() => {
    const refresh = () => setLocalBatches(getEnrolledBatches());
    window.addEventListener('gbstudy:enrolled-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('gbstudy:enrolled-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const mergedBatches = useMemo(() => {
    const seen = new Set<string>();
    const combined: ExampurCourse[] = [];
    for (const c of [...accountCourses, ...localBatches]) {
      const id = String(c.id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      combined.push(c);
    }
    return combined;
  }, [accountCourses, localBatches]);

  const handleToggle = (course: ExampurCourse) => {
    toggleEnrollBatch(course);
    setLocalBatches(getEnrolledBatches());
  };

  return (
    <div className="container mx-auto px-4 py-6">
      <div className="bg-background border rounded-lg p-6 divshadow">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h1 className="text-2xl font-semibold">My Batches</h1>
          {!user && (
            <button
              type="button"
              onClick={onOpenLogin}
              className="rounded-lg bg-[#7363FC] px-4 py-2 text-xs font-semibold text-white hover:bg-[#5a4bda] transition-colors"
            >
              Sync via Exampur Login
            </button>
          )}
        </div>

        {user && onToggleDonation && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                  user.donating
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                <HeartHandshake className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Batch Donate</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      user.donating
                        ? 'bg-emerald-500 text-white'
                        : 'bg-muted-foreground/20 text-muted-foreground'
                    }`}
                  >
                    {user.donating ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {user.donating
                    ? `Sharing ${accountCourses.length} Exampur account batch${
                        accountCourses.length === 1 ? '' : 'es'
                      } with GB STUDY students (your info stays private).`
                    : 'Turn ON if you want to donate your Exampur batches for other students.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(user.donating)}
              aria-label="Toggle Batch Donate ON or OFF"
              disabled={donationUpdating}
              onClick={() => onToggleDonation(!user.donating)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                user.donating ? 'bg-emerald-500' : 'bg-muted-foreground/35'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  user.donating ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        )}

        {mergedBatches.length === 0 ? (
          <div className="py-12 text-center space-y-4">
            <p className="text-sm text-muted-foreground">
              You have not enrolled in any batch yet.
            </p>
            <button
              type="button"
              onClick={onBrowseAll}
              className="rounded-lg bg-green-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-green-600 transition-colors"
            >
              Browse Batches
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {mergedBatches.map((batch) => (
              <BatchCard
                key={batch.id}
                batch={batch}
                enrolled={true}
                onOpen={() => onOpenCourse(String(batch.id))}
                onToggleEnroll={() => handleToggle(batch)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
