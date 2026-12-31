import {useState} from 'react';
import {Clock, Play, Trash2} from 'lucide-react';
import type {HistoryEntry} from '../types';
import {
  FALLBACK_BATCH_IMAGE,
  clearWatchHistory,
  getWatchHistory,
  isSafeHttpUrl,
} from '../lib/storage';

interface HistoryPageProps {
  onPlayEntry: (entry: HistoryEntry) => void;
}

export function HistoryPage({onPlayEntry}: HistoryPageProps) {
  const [items, setItems] = useState<HistoryEntry[]>(() => getWatchHistory());

  const handleClear = () => {
    clearWatchHistory();
    setItems([]);
  };

  return (
    <div className="container mx-auto px-4 py-6">
      <div className="rounded-xl border bg-background p-6 divshadow">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <h1 className="text-2xl font-semibold">Watch History</h1>
          {items.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear History</span>
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            No lectures watched yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => {
              const thumb = isSafeHttpUrl(item.thumbnail)
                ? item.thumbnail
                : FALLBACK_BATCH_IMAGE;
              return (
                <article
                  key={`${item.id}-${item.watchedAt}`}
                  className="overflow-hidden rounded-xl border bg-background divshadow transition hover:shadow-md flex flex-col justify-between"
                >
                  <div>
                    <div
                      onClick={() => onPlayEntry(item)}
                      className="relative aspect-video w-full overflow-hidden bg-muted/40 cursor-pointer"
                    >
                      <img
                        src={thumb}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = FALLBACK_BATCH_IMAGE;
                        }}
                        className="h-full w-full object-contain"
                      />
                      <div className="absolute inset-0 grid place-items-center">
                        <div className="grid h-12 w-12 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm">
                          <Play className="h-6 w-6 fill-current" />
                        </div>
                      </div>
                    </div>

                    <div className="p-4 pb-2">
                      {item.courseTitle && (
                        <p className="text-xs font-medium text-[#5a4bda] dark:text-[#29ff94] truncate mb-1">
                          {item.courseTitle}
                        </p>
                      )}
                      <h3 className="line-clamp-2 text-sm font-semibold sm:text-base">
                        {item.title}
                      </h3>
                      <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {new Date(item.watchedAt).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="p-4 pt-2">
                    <button
                      type="button"
                      onClick={() => onPlayEntry(item)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-green-400 px-4 py-2 text-sm font-medium text-white hover:bg-green-600 dark:bg-green-500 transition-colors"
                    >
                      <Play className="h-4 w-4" />
                      <span>Resume</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
