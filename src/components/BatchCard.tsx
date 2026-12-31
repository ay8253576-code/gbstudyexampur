import {BookmarkPlus, CalendarCheck2, GraduationCap, PinOff, UserCheck} from 'lucide-react';
import type {ExampurCourse} from '../types';
import {
  BRAND_NAME,
  FALLBACK_BATCH_IMAGE,
  formatValidityDate,
  getCourseThumb,
} from '../lib/storage';

interface BatchCardProps {
  batch: ExampurCourse;
  enrolled: boolean;
  onOpen: () => void;
  onToggleEnroll: () => void;
}

export function BatchCard({
  batch,
  enrolled,
  onOpen,
  onToggleEnroll,
}: BatchCardProps) {
  const thumb = getCourseThumb(batch);
  const isNew =
    batch.extra_json?.is_new === '1' || batch.extra_json?.is_trending === '1';

  return (
    <article className="flex flex-wrap overflow-hidden rounded-xl border bg-white transition-shadow hover:shadow-lg dark:border-gray-700 dark:bg-gray-900">
      <div className="relative flex w-full items-center justify-between gap-4 p-4 pb-0">
        <h3 className="line-clamp-2 text-lg font-bold">{batch.title}</h3>
        <span className="!m-0 shrink-0 rounded bg-yellow-400 px-2 py-1 text-xs font-medium text-black">
          {isNew ? 'New' : 'Batch'}
        </span>
      </div>

      <div className="flex w-full flex-wrap justify-between p-4">
        <div
          onClick={onOpen}
          className="relative w-full overflow-hidden rounded-lg bg-muted/30 cursor-pointer"
        >
          <img
            src={thumb}
            alt={batch.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = FALLBACK_BATCH_IMAGE;
            }}
            className="aspect-video w-full object-contain"
          />
          <div className="absolute bottom-2 left-2 z-10">
            <span className="rounded-md bg-pink-500/70 px-2 py-1 text-xs font-medium text-white ring-1 ring-pink-700/10 ring-inset dark:bg-green-500/80">
              {BRAND_NAME}
            </span>
          </div>
        </div>

        <div className="w-full space-y-3 pt-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <UserCheck className="h-4 w-4 shrink-0" />
            <span className="text-xs font-semibold text-foreground">
              Free learning batch
            </span>
          </div>

          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarCheck2 className="h-4 w-4 shrink-0" />
            <span>Valid till</span>
            <span className="font-semibold text-foreground">
              {formatValidityDate(batch)}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-bold text-green-600 sm:text-lg dark:text-green-400">
              ₹ FREE
            </span>
            {(batch.donorCount || 0) > 0 ? (
              <span className="rounded bg-emerald-500/15 px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                Donated ({batch.donorCount})
              </span>
            ) : (
              <span className="rounded bg-green-50 px-2 py-1 text-xs text-green-600 dark:bg-green-500 dark:text-white">
                100% Free For Students
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpen}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors border border-input bg-background hover:bg-accent hover:text-accent-foreground h-10 px-4 py-2 min-w-[120px] flex-1"
            >
              <GraduationCap className="h-4 w-4 shrink-0" />
              <span>Study</span>
            </button>

            {enrolled ? (
              <button
                type="button"
                onClick={onToggleEnroll}
                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md font-medium transition-colors h-10 px-4 py-2 min-w-[120px] flex-1 bg-red-600 text-xs text-white hover:bg-red-700 sm:text-sm"
              >
                <PinOff className="h-4 w-4 shrink-0" />
                <span>Unenroll</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleEnroll}
                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-md font-medium transition-colors h-10 px-4 py-2 min-w-[120px] flex-1 bg-green-400 text-xs text-white hover:bg-green-600 dark:bg-green-500 dark:hover:bg-green-600 sm:text-sm"
              >
                <span>Enroll Now</span>
                <BookmarkPlus className="h-4 w-4 shrink-0" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
