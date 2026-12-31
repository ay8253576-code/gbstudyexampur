import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  BookOpen,
  Calendar,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  Play,
  Share2,
  X,
} from 'lucide-react';
import type {
  ExampurContentItem,
  ExampurCourse,
  ExampurSubject,
  ExampurTile,
} from '../types';
import {
  BRAND_ICON,
  BRAND_NAME,
  FALLBACK_BATCH_IMAGE,
  extractYouTubeId,
  isSafeHttpUrl,
  recordWatchHistory,
  sanitizeHtml,
} from '../lib/storage';

interface CourseDetailPageProps {
  courseId: string;
  onOpenPlayer: (params: {
    url: string;
    title: string;
    courseId: string;
    courseTitle: string;
    itemId?: string;
    thumbnail?: string;
    drmToken?: string;
  }) => void;
  onOpenCourse: (courseId: string) => void;
}

interface PdfViewerState {
  title: string;
  urls: Array<{title: string; url: string}>;
  activeIndex: number;
}

async function fetchExampurMaster(payload: Record<string, unknown>) {
  const res = await fetch('/api/exampur/master', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const json = await res.json();
  return json?.data || json?.decodedResponse?.data || null;
}

async function fetchAllMasterPages(
  basePayload: Record<string, unknown>,
  maxPages = 4,
): Promise<ExampurSubject[]> {
  const collected: ExampurSubject[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= maxPages; page += 1) {
    const data = await fetchExampurMaster({...basePayload, page});
    const list = Array.isArray(data?.list)
      ? (data.list as ExampurSubject[])
      : [];
    if (list.length === 0) break;
    for (const item of list) {
      const key = `${item.id ?? ''}:${item.topic_id ?? ''}:${item.title ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(item);
    }
    if (list.length < 20) break;
  }
  return collected;
}

function formatDuration(val?: string | number): string {
  const t = Number(val);
  if (!t || Number.isNaN(t)) return '';
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m${s > 0 ? ` ${s}s` : ''}`;
}

function formatItemDate(val?: string | number): string {
  const t = Number(val);
  if (!t || Number.isNaN(t)) return '';
  try {
    return new Date(t * 1000).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function CourseDetailPage({
  courseId,
  onOpenPlayer,
  onOpenCourse,
}: CourseDetailPageProps) {
  const [activeTab, setActiveTab] = useState<'content' | 'overview'>('content');
  const [courseDetail, setCourseDetail] = useState<ExampurCourse | null>(null);
  const [tiles, setTiles] = useState<ExampurTile[]>([]);
  const [activeTile, setActiveTile] = useState<ExampurTile | null>(null);
  const [tileMeta, setTileMeta] = useState({
    tileId: '0',
    type: 'content',
    revertApi: '1#0#0#1',
  });
  const [comboCourses, setComboCourses] = useState<ExampurCourse[]>([]);
  const [mainSubjects, setMainSubjects] = useState<ExampurSubject[]>([]);
  const [subjects, setSubjects] = useState<ExampurSubject[]>([]);
  const [selectedSubject, setSelectedSubject] = useState<ExampurSubject | null>(
    null,
  );
  const [topics, setTopics] = useState<ExampurSubject[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<ExampurSubject | null>(
    null,
  );
  const [items, setItems] = useState<ExampurContentItem[]>([]);
  const [lectureQuery, setLectureQuery] = useState<{
    tileId: string;
    subjectId: string;
    topicId: string;
    type: string;
    revertApi: string;
    page: number;
    hasMore: boolean;
  } | null>(null);
  const [loadingMoreItems, setLoadingMoreItems] = useState(false);
  const [stage, setStage] = useState<'subjects' | 'topics' | 'lectures'>(
    'subjects',
  );
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [pdfViewer, setPdfViewer] = useState<PdfViewerState | null>(null);

  useEffect(() => {
    let active = true;
    async function loadCourse() {
      setLoadingInitial(true);
      setStatusNotice(null);
      setSelectedSubject(null);
      setSelectedTopic(null);
      setTopics([]);
      setItems([]);
      setLectureQuery(null);
      setStage('subjects');

      try {
        const res = await fetch('/api/exampur/detail', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({course_id: String(courseId), parent_id: '0'}),
        });
        const json = await res.json();
        if (!active) return;

        const data = json?.data || json?.decodedResponse?.data;
        if (data) {
          setCourseDetail(data.course_detail || null);
          const allTiles: ExampurTile[] = Array.isArray(data.tiles)
            ? data.tiles
            : [];
          setTiles(allTiles);

          const comboTile = allTiles.find((t) => t.type === 'course_combo');
          const contentTiles = allTiles.filter(
            (t) => t.type !== 'overview' && t.type !== 'course_combo',
          );

          const [comboRes, contentSubs] = await Promise.all([
            comboTile
              ? fetchExampurMaster({
                  course_id: String(courseId),
                  tile_id: String(comboTile.id || '0'),
                  type: 'course_combo',
                  revert_api: comboTile.revert_api || '0#0#0#1',
                  layer: 1,
                  page: 1,
                  parent_id: String(courseId),
                }).catch(() => null)
              : Promise.resolve(null),
            fetchAllMasterPages(
              {
                course_id: String(courseId),
                tile_id: '0',
                type: 'content',
                revert_api: '1#0#0#1',
                layer: 1,
                parent_id: String(courseId),
              },
              4,
            ).catch(() => []),
          ]);

          if (!active) return;

          let combos: ExampurCourse[] = [];
          if (comboRes && typeof comboRes === 'object') {
            combos = Object.entries(comboRes)
              .filter(
                ([k, v]) =>
                  k !== '0' &&
                  v &&
                  typeof v === 'object' &&
                  'id' in (v as Record<string, unknown>),
              )
              .map(([, v]) => v as ExampurCourse);
          }

          setComboCourses(combos);
          setMainSubjects(contentSubs);

          if (contentSubs.length > 0) {
            setActiveTile(null);
            setSubjects(contentSubs);
            setTileMeta({
              tileId: '0',
              type: 'content',
              revertApi: '1#0#0#1',
            });
          } else if (contentTiles.length > 0) {
            const first = contentTiles[0];
            const firstSubs = Array.isArray(first.meta?.list)
              ? first.meta.list
              : [];
            setActiveTile(first);
            setSubjects(firstSubs);
            setTileMeta({
              tileId: String(first.id || '0'),
              type: first.type || 'folder',
              revertApi: first.revert_api || '1#0#0#1',
            });
          } else {
            setActiveTile(null);
            setSubjects([]);
          }
        }
      } catch (err) {
        console.error('Failed to load course details:', err);
        if (active) setStatusNotice('Could not load batch details. Please retry.');
      } finally {
        if (active) setLoadingInitial(false);
      }
    }
    loadCourse();
    return () => {
      active = false;
    };
  }, [courseId]);

  const loadLecturePage = useCallback(
    async (
      params: {
        tileId: string;
        subjectId: string;
        topicId: string;
        type: string;
        revertApi: string;
      },
      page: number,
      append: boolean,
    ) => {
      if (append) {
        setLoadingMoreItems(true);
      } else {
        setLoadingItems(true);
      }
      setStatusNotice(null);
      try {
        const data = await fetchExampurMaster({
          course_id: String(courseId),
          tile_id: params.tileId,
          subject_id: params.subjectId,
          topic_id: params.topicId,
          type: params.type,
          revert_api: params.revertApi,
          layer: 3,
          page,
          parent_id: String(courseId),
        });
        const list = Array.isArray(data?.list)
          ? (data.list as ExampurContentItem[])
          : [];
        setItems((prev) => {
          if (!append) return list;
          const seen = new Set(prev.map((x) => String(x.id || x.title || '')));
          const merged = [...prev];
          for (const item of list) {
            const key = String(item.id || item.title || '');
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(item);
            }
          }
          return merged;
        });
        setLectureQuery({
          ...params,
          page,
          hasMore: list.length >= 20,
        });
      } catch (err) {
        console.error('Failed to load lectures:', err);
        if (!append) setItems([]);
        setStatusNotice('Failed to load lectures for this chapter.');
      } finally {
        setLoadingItems(false);
        setLoadingMoreItems(false);
      }
    },
    [courseId],
  );

  const handleSelectMainContent = useCallback(() => {
    setActiveTab('content');
    setActiveTile(null);
    setSubjects(mainSubjects);
    setTileMeta({
      tileId: '0',
      type: 'content',
      revertApi: '1#0#0#1',
    });
    setSelectedSubject(null);
    setTopics([]);
    setSelectedTopic(null);
    setItems([]);
    setLectureQuery(null);
    setStatusNotice(null);
    setStage('subjects');
  }, [mainSubjects]);

  const handleSelectTopic = useCallback(
    async (
      subject: ExampurSubject | null,
      topic: ExampurSubject,
      overrideMeta?: {tileId: string; type: string; revertApi: string},
    ) => {
      setSelectedTopic(topic);
      setStage('lectures');
      const meta = overrideMeta || tileMeta;
      const resolvedTileId = String(topic.segment_fk || meta.tileId || '0');
      const resolvedType = String(topic.type || meta.type || 'video');
      const resolvedRevert = topic.segment_fk ? '0#0#0#0' : meta.revertApi;
      await loadLecturePage(
        {
          tileId: resolvedTileId,
          subjectId: String(subject?.id || selectedSubject?.id || '0'),
          topicId: String(topic.topic_id || topic.id || '0'),
          type: resolvedType,
          revertApi: resolvedRevert,
        },
        1,
        false,
      );
    },
    [tileMeta, selectedSubject, loadLecturePage],
  );

  const handleSelectTile = useCallback(
    async (tile: ExampurTile) => {
      const nextMeta = {
        tileId: String(tile.id || '0'),
        type: tile.type || 'folder',
        revertApi: tile.revert_api || '1#0#0#1',
      };
      const layerFlag = nextMeta.revertApi.split('#')[1] || '0';

      setActiveTab('content');
      setActiveTile(tile);
      setTileMeta(nextMeta);
      setSelectedSubject(null);
      setTopics([]);
      setSelectedTopic(null);
      setItems([]);
      setLectureQuery(null);
      setStatusNotice(null);

      // Layer flag '3': Skip subjects & chapters -> load layer 3 directly
      if (layerFlag === '3') {
        setStage('lectures');
        await loadLecturePage(
          {
            tileId: nextMeta.tileId,
            subjectId: '0',
            topicId: '0',
            type: nextMeta.type,
            revertApi: nextMeta.revertApi,
          },
          1,
          false,
        );
        return;
      }

      // Layer flag '1': Skip subjects -> go directly to flattened chapters
      if (layerFlag === '1') {
        const metaList = Array.isArray(tile.meta?.list) ? tile.meta.list : [];
        const flattened = metaList.flatMap((entry) =>
          Array.isArray(entry.list) && entry.list.length > 0
            ? entry.list.map((child) => ({
                ...child,
                segment_fk: child.segment_fk || entry.segment_fk || nextMeta.tileId,
                type: child.type || entry.type || nextMeta.type,
              }))
            : [entry],
        );
        if (flattened.length > 0) {
          setTopics(flattened);
          setStage('topics');
          if (flattened.length === 1) {
            await handleSelectTopic(null, flattened[0], nextMeta);
          }
          return;
        }
      }

      const inlineSubjects = Array.isArray(tile.meta?.list)
        ? tile.meta.list
        : [];
      if (inlineSubjects.length > 0) {
        setSubjects(inlineSubjects);
        setStage('subjects');
        return;
      }

      setStage('subjects');
      setLoadingTopics(true);
      try {
        const fetched = await fetchAllMasterPages(
          {
            course_id: String(courseId),
            tile_id: nextMeta.tileId,
            type: nextMeta.type,
            revert_api: nextMeta.revertApi,
            layer: 1,
            parent_id: String(courseId),
          },
          3,
        );
        setSubjects(fetched);
      } catch {
        setSubjects([]);
      } finally {
        setLoadingTopics(false);
      }
    },
    [courseId, handleSelectTopic, loadLecturePage],
  );

  const handleSelectSubject = useCallback(
    async (subject: ExampurSubject) => {
      setSelectedSubject(subject);
      setStatusNotice(null);

      const currentMeta = activeTile
        ? {
            tileId: String(activeTile.id || '0'),
            type: activeTile.type || 'folder',
            revertApi: activeTile.revert_api || '1#0#0#1',
          }
        : tileMeta;

      const layerFlag = currentMeta.revertApi.split('#')[1] || '0';
      if (layerFlag === '2') {
        setStage('lectures');
        await loadLecturePage(
          {
            tileId: String(subject.segment_fk || currentMeta.tileId),
            subjectId: String(subject.id || '0'),
            topicId: String(subject.topic_id || '0'),
            type: String(subject.type || currentMeta.type),
            revertApi: currentMeta.revertApi,
          },
          1,
          false,
        );
        return;
      }

      setLoadingTopics(true);
      setStage('topics');
      try {
        const candidates: {tileId: string; type: string; revertApi: string}[] =
          [];
        if (activeTile && activeTile.type !== 'course_combo') {
          candidates.push({
            tileId: String(activeTile.id || '0'),
            type: activeTile.type || 'folder',
            revertApi: activeTile.revert_api || '1#0#0#1',
          });
        }
        if (
          !candidates.some(
            (c) => c.tileId === tileMeta.tileId && c.type === tileMeta.type,
          )
        ) {
          candidates.push(tileMeta);
        }
        if (!candidates.some((c) => c.tileId === '0' && c.type === 'content')) {
          candidates.push({
            tileId: '0',
            type: 'content',
            revertApi: '1#0#0#1',
          });
        }

        let loadedTopics: ExampurSubject[] = [];
        let matchedMeta = candidates[0] || tileMeta;
        for (const c of candidates) {
          const list = await fetchAllMasterPages(
            {
              course_id: String(courseId),
              tile_id: c.tileId,
              subject_id: String(subject.id || ''),
              type: c.type,
              revert_api: c.revertApi,
              layer: 2,
              parent_id: String(courseId),
            },
            3,
          );
          if (list.length > 0) {
            loadedTopics = list;
            matchedMeta = c;
            break;
          }
        }
        if (
          loadedTopics.length === 0 &&
          Array.isArray(subject.list) &&
          subject.list.length > 0
        ) {
          loadedTopics = subject.list;
        }
        setTileMeta(matchedMeta);
        setTopics(loadedTopics);
        if (loadedTopics.length === 1) {
          await handleSelectTopic(subject, loadedTopics[0], matchedMeta);
        }
      } catch (err) {
        console.error('Failed to load chapters:', err);
        setTopics([]);
        setStatusNotice('Failed to load chapters for this subject.');
      } finally {
        setLoadingTopics(false);
      }
    },
    [courseId, activeTile, tileMeta, handleSelectTopic, loadLecturePage],
  );

  const courseTitle = courseDetail?.title || `Batch ${courseId}`;

  const handleWatchVideo = useCallback(
    async (item: ExampurContentItem) => {
      const itemId = String(item.id || '');
      setResolvingId(itemId);
      setStatusNotice(null);
      try {
        const launch = (streamUrl: string, drmToken = '') => {
          recordWatchHistory({
            id: itemId || streamUrl,
            title: item.title || 'Exampur Lecture',
            url: streamUrl,
            courseId,
            courseTitle,
            thumbnail: item.thumbnail_url,
          });
          onOpenPlayer({
            url: streamUrl,
            title: item.title || 'Exampur Lecture',
            courseId,
            courseTitle,
            itemId,
            thumbnail: item.thumbnail_url,
            drmToken,
          });
        };

        // 1. Direct YouTube ID in file_url
        if (
          item.file_url &&
          typeof item.file_url === 'string' &&
          !item.file_url.includes('cloudfront') &&
          item.file_url.length <= 15
        ) {
          const ytId = extractYouTubeId(item.file_url);
          if (ytId) {
            launch(`https://www.youtube.com/watch?v=${ytId}`);
            return;
          }
        }

        // 2. Direct HLS / MPD stream in file_url or join_url
        const directHls = [item.file_url, item.join_url].find(
          (u) =>
            isSafeHttpUrl(u) && (u.includes('.m3u8') || u.includes('.mpd')),
        );
        if (directHls) {
          launch(directHls);
          return;
        }

        // 3. Always resolve vdc_id first (returns CORS-ready HLS .m3u8 + optional DRM token)
        const vdcId = String(item.vdc_id || '').trim();
        const ytThumbId = extractYouTubeId(item.thumbnail_url);

        if (vdcId) {
          const res = await fetch('/api/exampur/resolve_video', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              vdc_id: vdcId,
              file_url: item.file_url || '',
              join_url: item.join_url || '',
              bitrate_urls: item.bitrate_urls || [],
            }),
          });
          const json = await res.json();
          if (json?.success && isSafeHttpUrl(json.file_url)) {
            launch(json.file_url, String(json.drm_token || ''));
            return;
          }
        }

        // 4. Fallback to direct HTTP file_url / join_url
        if (isSafeHttpUrl(item.file_url)) {
          launch(item.file_url);
          return;
        }
        if (isSafeHttpUrl(item.join_url)) {
          launch(item.join_url);
          return;
        }

        // 5. Fallback to highest bitrate download URL
        const bitrateBest = Array.isArray(item.bitrate_urls)
          ? [...item.bitrate_urls]
              .filter((b) => isSafeHttpUrl(b?.url))
              .sort((a, b) => Number(b.title || 0) - Number(a.title || 0))[0]
              ?.url
          : undefined;
        if (bitrateBest && isSafeHttpUrl(bitrateBest)) {
          launch(bitrateBest);
          return;
        }

        // 6. Fallback to YouTube thumbnail video ID (used in Exampur YT lecture batches)
        if (ytThumbId) {
          launch(`https://www.youtube.com/watch?v=${ytThumbId}`);
          return;
        }

        setStatusNotice(
          String(item.is_locked) === '1'
            ? 'This lecture is locked on Exampur. Sign in with an enrolled Exampur account to access it.'
            : 'No playable stream found for this lecture.',
        );
      } catch (err) {
        console.error('Stream resolution failed:', err);
        setStatusNotice('Error opening video stream.');
      } finally {
        setResolvingId(null);
      }
    },
    [courseId, courseTitle, onOpenPlayer],
  );

  const isFreeBatch = Boolean(
    courseDetail &&
      Number(courseDetail.mrp || 0) === 0 &&
      Number(courseDetail.course_sp || 0) === 0,
  );

  const handleOpenPdf = useCallback(
    async (item: ExampurContentItem) => {
      setStatusNotice(null);
      const directCandidate = [
        item.pdf_url,
        item.pdf_view_url,
        item.file_url,
        item.join_url,
      ].find((u) => isSafeHttpUrl(u));
      if (directCandidate) {
        setPdfViewer({
          title: item.title || 'Notes / PDF',
          urls: [{title: item.title || 'Notes PDF', url: directCandidate}],
          activeIndex: 0,
        });
        return;
      }

      if (item.id) {
        setResolvingId(String(item.id));
        try {
          // If this is a ₹0 free batch, ensure the logged-in user is enrolled and refresh items
          if (isFreeBatch && lectureQuery) {
            const enrollRes = await fetch('/api/exampur/free_enroll', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({course_id: String(courseId)}),
            });
            const enrollJson = await enrollRes.json().catch(() => null);
            if (enrollJson?.success) {
              const refreshed = await fetchExampurMaster({
                course_id: String(courseId),
                tile_id: lectureQuery.tileId,
                subject_id: lectureQuery.subjectId,
                topic_id: lectureQuery.topicId,
                type: lectureQuery.type,
                revert_api: lectureQuery.revertApi,
                layer: 3,
                page: 1,
                parent_id: String(courseId),
              });
              const refreshedList = Array.isArray(refreshed?.list)
                ? (refreshed.list as ExampurContentItem[])
                : [];
              if (refreshedList.length > 0) {
                setItems(refreshedList);
                const match = refreshedList.find(
                  (x) => String(x.id || '') === String(item.id),
                );
                const unlockedUrl = match
                  ? [
                      match.pdf_url,
                      match.pdf_view_url,
                      match.file_url,
                      match.join_url,
                    ].find((u) => isSafeHttpUrl(u))
                  : undefined;
                if (unlockedUrl) {
                  setPdfViewer({
                    title: item.title || 'Notes / PDF',
                    urls: [{title: item.title || 'Notes PDF', url: unlockedUrl}],
                    activeIndex: 0,
                  });
                  return;
                }
              }
            }
          }

          if (
            String(item.had_pdf) === '1' ||
            String(item.file_type) === '1'
          ) {
            const res = await fetch('/api/exampur/content_pdf', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                course_id: String(item.payload?.course_id || courseId),
                video_id: String(item.id),
                tile_id: String(
                  item.payload?.tile_id || lectureQuery?.tileId || '',
                ),
                revert_api: String(
                  item.payload?.revert_api ||
                    lectureQuery?.revertApi ||
                    '1#0#0#1',
                ),
              }),
            });
            const json = await res.json();
            const list = Array.isArray(json?.data) ? json.data : [];
            const validPdfs = list
              .map((entry: Record<string, unknown>, idx: number) => ({
                title: String(entry.title || `PDF Note ${idx + 1}`),
                url: String(
                  entry.pdf_url || entry.pdf_view_url || entry.file_url || '',
                ),
              }))
              .filter((entry: {url: string}) => isSafeHttpUrl(entry.url));

            if (validPdfs.length > 0) {
              setPdfViewer({
                title: item.title || 'Lecture Notes',
                urls: validPdfs,
                activeIndex: 0,
              });
              return;
            }
          }
        } catch {
          // Fall through to notice
        } finally {
          setResolvingId(null);
        }
      }

      setStatusNotice(
        String(item.is_locked) === '1'
          ? isFreeBatch
            ? 'Could not unlock this free PDF automatically. Try logging in again with your Exampur account.'
            : 'This PDF is locked on Exampur for paid batch subscribers. Sign in with an Exampur account that owns this batch to unlock it.'
          : 'PDF notes have not been uploaded for this item on Exampur yet.',
      );
    },
    [courseId, isFreeBatch, lectureQuery],
  );

  const extraTiles = useMemo(
    () =>
      tiles.filter((t) => t.type !== 'overview' && t.type !== 'course_combo'),
    [tiles],
  );

  const overviewHtml = useMemo(() => {
    const ovTile = tiles.find((t) => t.type === 'overview');
    const raw =
      ovTile?.meta?.description?.data || courseDetail?.description || '';
    return sanitizeHtml(raw);
  }, [tiles, courseDetail]);

  const handleShare = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({
          title: courseTitle,
          text: `Study ${courseTitle} on ${BRAND_NAME}`,
          url,
        });
        return;
      }
    } catch {
      // User cancelled or share unsupported
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatusNotice('Batch link copied to clipboard.');
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-w-0 w-full max-w-full overflow-x-hidden px-3 py-5 sm:p-5">
      {/* Batch header banner */}
      <div className="rounded-[20px_20px_0_0] border bg-background">
        <div className="overflow-hidden rounded-[20px_20px_0_0]">
          <div className="relative overflow-hidden bg-[#7363FC] px-4 py-6">
            <svg
              aria-hidden="true"
              viewBox="0 0 940 146"
              fill="none"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <path
                d="M1002 -19H891C883.268 -19 877 -12.732 877 -5V57C877 64.732 883.268 71 891 71H1002C1009.73 71 1016 64.732 1016 57V-5C1016 -12.732 1009.73 -19 1002 -19Z"
                fill="#9387FF"
              />
              <path
                d="M805 -64H694C686.268 -64 680 -57.732 680 -50V12C680 19.732 686.268 26 694 26H805C812.732 26 819 19.732 819 12V-50C819 -57.732 812.732 -64 805 -64Z"
                fill="#9387FF"
                fillOpacity="0.52"
              />
              <path
                d="M900 52H854C847.373 52 842 57.3726 842 64V85C842 91.6274 847.373 97 854 97H900C906.627 97 912 91.6274 912 85V64C912 57.3726 906.627 52 900 52Z"
                fill="#B2A9FF"
                fillOpacity="0.2"
              />
            </svg>

            <div className="container relative z-10 mx-auto flex items-center justify-between gap-4">
              {loadingInitial && !courseDetail ? (
                <div className="skeleton-shimmer h-8 w-64 max-w-full rounded bg-white/20" />
              ) : (
                <h1 className="p-2 text-xl font-bold text-white sm:text-2xl">
                  {courseTitle}
                </h1>
              )}
              <button
                type="button"
                onClick={handleShare}
                title="Share Batch"
                className="shrink-0 rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 transition-colors"
              >
                <Share2 className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Horizontal Tab Bar */}
        <div className="flex min-w-0 w-full items-center px-0 divshadow">
          <div className="mx-3 flex min-w-0 max-w-full gap-5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={handleSelectMainContent}
              className={`w-auto whitespace-nowrap border-b-4 px-1 py-3 text-xs font-medium text-foreground transition-all ${
                activeTab === 'content' && !activeTile
                  ? 'rounded border-[#7567ee] text-[#5a4bda] dark:border-[#3dc280] dark:text-[#29ff94]'
                  : 'border-transparent hover:text-[#7567ee] dark:hover:text-[#29ff94]'
              }`}
            >
              🎁 Content
            </button>

            {extraTiles.map((tile, idx) => {
              const isSelected =
                activeTab === 'content' &&
                activeTile &&
                String(activeTile.id) === String(tile.id);
              return (
                <button
                  key={`${tile.id}-${idx}`}
                  type="button"
                  onClick={() => handleSelectTile(tile)}
                  className={`w-auto whitespace-nowrap border-b-4 px-1 py-3 text-xs font-medium text-foreground transition-all ${
                    isSelected
                      ? 'rounded border-[#7567ee] text-[#5a4bda] dark:border-[#3dc280] dark:text-[#29ff94]'
                      : 'border-transparent hover:text-[#7567ee] dark:hover:text-[#29ff94]'
                  }`}
                >
                  {tile.tile_name || 'Folder'}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`w-auto whitespace-nowrap border-b-4 px-1 py-3 text-xs font-medium text-foreground transition-all ${
                activeTab === 'overview'
                  ? 'rounded border-[#7567ee] text-[#5a4bda] dark:border-[#3dc280] dark:text-[#29ff94]'
                  : 'border-transparent hover:text-[#7567ee] dark:hover:text-[#29ff94]'
              }`}
            >
              Description
            </button>
          </div>
        </div>
      </div>

      <div className="container mx-auto min-w-0 max-w-full px-0 py-6">
        {statusNotice && (
          <div className="mb-4 rounded-lg border bg-background px-4 py-3 text-sm text-foreground divshadow">
            {statusNotice}
          </div>
        )}

        {activeTab === 'overview' ? (
          <div className="rounded-xl border bg-background p-4 text-sm leading-7 divshadow sm:p-6">
            <h2 className="text-lg font-bold mb-3">{courseTitle}</h2>
            {overviewHtml ? (
              <div
                className="overflow-x-auto [&_img]:max-w-full [&_img]:!h-auto [&_p]:mb-3 [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5"
                dangerouslySetInnerHTML={{__html: overviewHtml}}
              />
            ) : (
              <p className="text-muted-foreground">
                Structured chapter-wise video lectures, live classes, PDF notes,
                and DPPs for {courseTitle}. Select the Content tab to browse
                subjects and start watching.
              </p>
            )}
          </div>
        ) : (
          <>
            {/* Breadcrumb navigation when inside chapters or lectures */}
            {stage !== 'subjects' && (
              <div className="mb-4 flex flex-wrap items-center gap-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setStage('subjects');
                    setSelectedSubject(null);
                    setSelectedTopic(null);
                    setLectureQuery(null);
                  }}
                  className="text-[#5a4bda] hover:underline dark:text-[#29ff94]"
                >
                  Subjects
                </button>

                {selectedSubject && (
                  <>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <button
                      type="button"
                      onClick={() => {
                        setStage('topics');
                        setLectureQuery(null);
                      }}
                      className={
                        stage === 'topics'
                          ? 'font-semibold text-foreground'
                          : 'text-[#5a4bda] hover:underline dark:text-[#29ff94]'
                      }
                    >
                      {selectedSubject.title ||
                        selectedSubject.name ||
                        selectedSubject.subject_name ||
                        'Subject'}
                    </button>
                  </>
                )}

                {stage === 'lectures' && selectedTopic && (
                  <>
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="font-semibold text-foreground">
                      {selectedTopic.title ||
                        selectedTopic.name ||
                        selectedTopic.topic_name ||
                        'Chapter'}
                    </span>
                  </>
                )}
              </div>
            )}

            {/* Loading state */}
            {(loadingInitial ||
              (stage === 'subjects' && loadingTopics) ||
              (stage === 'topics' && loadingTopics) ||
              (stage === 'lectures' && loadingItems)) && (
              <section className="rounded-xl border bg-background p-4 divshadow sm:p-6">
                <div className="mb-4 skeleton-shimmer h-6 w-28 rounded" />
                <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {Array.from({length: 8}).map((_, idx) => (
                    <div
                      key={idx}
                      className="divshadow flex items-center gap-3 rounded-lg border bg-background p-4"
                    >
                      <div className="skeleton-shimmer h-10 w-10 shrink-0 rounded-md" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="skeleton-shimmer h-4 w-4/5 rounded" />
                        <div className="skeleton-shimmer h-3 w-2/5 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Stage 1: Combo Batches or Subjects */}
            {!loadingInitial && !loadingTopics && stage === 'subjects' && (
              <div className="space-y-6">
                {comboCourses.length > 0 && (
                  <section className="rounded-xl border bg-background p-4 divshadow sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold sm:text-xl">
                      Included Batches
                    </h2>
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
                      {comboCourses.map((combo) => (
                        <div
                          key={combo.id}
                          onClick={() => onOpenCourse(String(combo.id))}
                          className="divshadow flex min-w-0 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border bg-background p-3 transition-shadow hover:shadow-md sm:p-4"
                        >
                          <img
                            src={
                              isSafeHttpUrl(combo.desc_header_image)
                                ? combo.desc_header_image
                                : BRAND_ICON
                            }
                            alt={combo.title}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = FALLBACK_BATCH_IMAGE;
                            }}
                            className="h-10 w-10 shrink-0 rounded-md object-contain"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="block w-full truncate text-sm font-semibold text-foreground sm:text-base">
                              {combo.title}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Open Batch
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {subjects.length > 0 ? (
                  <section className="rounded-xl border bg-background p-4 divshadow sm:p-6">
                    <h2 className="mb-4 text-lg font-semibold sm:text-xl">
                      Subjects
                    </h2>
                    <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                      {subjects.map((sub, idx) => {
                        const title =
                          sub.title ||
                          sub.name ||
                          sub.subject_name ||
                          `Subject ${idx + 1}`;
                        const rawIcon =
                          sub.image_icon ||
                          sub.image ||
                          sub.icon ||
                          sub.thumbnail;
                        const iconSrc = isSafeHttpUrl(rawIcon)
                          ? rawIcon
                          : BRAND_ICON;
                        return (
                          <div
                            key={String(sub.id || idx)}
                            onClick={() => handleSelectSubject(sub)}
                            className="divshadow flex min-w-0 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border bg-background p-3 transition-shadow hover:shadow-md sm:p-4"
                          >
                            <div className="shrink-0">
                              <img
                                src={iconSrc}
                                alt={title}
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  e.currentTarget.onerror = null;
                                  e.currentTarget.src = BRAND_ICON;
                                }}
                                className="h-10 w-10 rounded-md object-contain"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="block w-full truncate text-sm font-semibold text-foreground sm:text-base md:text-lg">
                                {title}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                View Chapters
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ) : (
                  comboCourses.length === 0 && (
                    <div className="rounded-lg bg-muted/60 p-8 text-center text-sm text-muted-foreground">
                      <FolderOpen className="mx-auto mb-3 h-7 w-7" />
                      No subjects available in this batch.
                    </div>
                  )
                )}
              </div>
            )}

            {/* Stage 2: Chapters / Topics */}
            {!loadingTopics && stage === 'topics' && (
              <section className="rounded-xl border bg-background p-4 divshadow sm:p-6">
                <h2 className="mb-4 text-lg font-semibold sm:text-xl">
                  Chapters
                </h2>
                {topics.length > 0 ? (
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                    {topics.map((topic, idx) => {
                      const title =
                        topic.title ||
                        topic.name ||
                        topic.topic_name ||
                        `Chapter ${idx + 1}`;
                      const vCount = Number(topic.total_videos || 0);
                      const pCount = Number(topic.total_pdfs || 0);
                      const subLabel =
                        vCount > 0 || pCount > 0
                          ? `${vCount} Videos${pCount > 0 ? ` • ${pCount} Notes` : ''}`
                          : 'Open content';
                      const topicIcon =
                        topic.image_icon ||
                        topic.image ||
                        topic.icon ||
                        topic.thumbnail;
                      return (
                        <div
                          key={String(topic.id || topic.topic_id || idx)}
                          onClick={() =>
                            handleSelectTopic(selectedSubject, topic)
                          }
                          className="divshadow flex min-w-0 w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border bg-background p-3 transition-shadow hover:shadow-md sm:p-4"
                        >
                          {isSafeHttpUrl(topicIcon) ? (
                            <img
                              src={topicIcon}
                              alt={title}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = BRAND_ICON;
                              }}
                              className="h-10 w-10 shrink-0 rounded-md object-contain"
                            />
                          ) : (
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                              <BookOpen className="h-5 w-5" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="block w-full truncate text-sm font-semibold text-foreground sm:text-base">
                              {title}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {subLabel}
                            </p>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg bg-muted/60 p-8 text-center text-sm text-muted-foreground">
                    <FolderOpen className="mx-auto mb-3 h-7 w-7" />
                    No chapters found for this subject.
                  </div>
                )}
              </section>
            )}

            {/* Stage 3: Lectures, Notes & DPPs */}
            {!loadingItems && stage === 'lectures' && (
              <section className="rounded-xl border bg-background p-4 divshadow sm:p-6">
                <h2 className="mb-4 text-lg font-semibold">Content</h2>
                {items.length > 0 ? (
                  <>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {items.map((item, idx) => {
                        const ytThumb = extractYouTubeId(item.thumbnail_url);
                        const hasVideo = Boolean(
                          (item.file_url &&
                            String(item.file_url).trim() &&
                            (String(item.file_type) === '3' ||
                              item.file_type === 3 ||
                              item.video_type ||
                              item.file_url.includes('.m3u8') ||
                              item.file_url.length <= 15)) ||
                            (typeof item.join_url === 'string' &&
                              item.join_url.startsWith('http') &&
                              item.join_url.includes('.m3u8')) ||
                            (item.vdc_id && String(item.vdc_id).trim()) ||
                            (Array.isArray(item.bitrate_urls) &&
                              item.bitrate_urls.length > 0) ||
                            ytThumb ||
                            String(item.file_type) === '3',
                        );
                        const hasPdf = Boolean(
                          item.pdf_url ||
                            item.pdf_view_url ||
                            String(item.had_pdf) === '1' ||
                            (String(item.file_type) === '1' &&
                              isSafeHttpUrl(item.file_url)),
                        );
                        const durationText = formatDuration(
                          item.video_duration || item.video_length,
                        );
                        const dateText = formatItemDate(
                          item.start_date || item.created,
                        );
                        const isResolving = resolvingId === String(item.id);
                        const thumb = isSafeHttpUrl(item.thumbnail_url)
                          ? item.thumbnail_url
                          : FALLBACK_BATCH_IMAGE;
                        const isFallback = thumb === FALLBACK_BATCH_IMAGE;

                        if (hasVideo) {
                          return (
                            <article
                              key={String(item.id || idx)}
                              className="overflow-hidden rounded-xl border bg-background divshadow transition hover:shadow-md flex flex-col justify-between"
                            >
                              <div>
                                <div
                                  onClick={() => handleWatchVideo(item)}
                                  className={`relative aspect-video w-full overflow-hidden cursor-pointer ${
                                    isFallback ? 'bg-muted/50' : 'bg-black/5'
                                  }`}
                                >
                                  <img
                                    src={thumb}
                                    alt={item.title || 'Lecture'}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      e.currentTarget.onerror = null;
                                      e.currentTarget.src = FALLBACK_BATCH_IMAGE;
                                    }}
                                    className={`h-full w-full object-contain ${
                                      isFallback ? 'p-3' : 'p-0'
                                    }`}
                                  />
                                  <div className="absolute inset-0 grid place-items-center">
                                    <div className="grid h-12 w-12 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm">
                                      <Play className="h-6 w-6 fill-current" />
                                    </div>
                                  </div>
                                </div>

                                <div className="p-4 pb-2">
                                  <h3 className="line-clamp-2 text-sm font-semibold sm:text-base">
                                    {item.title || 'Exampur Lecture'}
                                  </h3>
                                  {(durationText || dateText) && (
                                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                                      {durationText && (
                                        <span className="flex items-center gap-1">
                                          <Clock className="h-3.5 w-3.5" />
                                          {durationText}
                                        </span>
                                      )}
                                      {dateText && (
                                        <span className="flex items-center gap-1">
                                          <Calendar className="h-3.5 w-3.5" />
                                          {dateText}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="p-4 pt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={isResolving}
                                  onClick={() => handleWatchVideo(item)}
                                  className="inline-flex items-center justify-center gap-2 rounded-md h-10 px-4 py-2 flex-1 bg-green-400 text-sm font-medium text-white hover:bg-green-600 dark:bg-green-500 transition-colors disabled:opacity-60"
                                >
                                  <Play className="h-4 w-4" />
                                  <span>
                                    {isResolving ? 'Opening...' : 'Watch'}
                                  </span>
                                </button>

                                {hasPdf && (
                                  <button
                                    type="button"
                                    disabled={isResolving}
                                    onClick={() => handleOpenPdf(item)}
                                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent transition-colors disabled:opacity-60"
                                  >
                                    <FileText className="h-4 w-4 text-[#5a4bda] dark:text-[#29ff94]" />
                                    <span>Notes</span>
                                  </button>
                                )}
                              </div>
                            </article>
                          );
                        }

                        // Study Note / PDF / DPP Card
                        const directPdfUrl = [
                          item.pdf_url,
                          item.pdf_view_url,
                          item.file_url,
                          item.join_url,
                        ].find((u) => isSafeHttpUrl(u));
                        const noteActionLabel = isResolving
                          ? 'Opening...'
                          : directPdfUrl
                            ? 'Open Notes'
                            : isFreeBatch
                              ? 'Unlock & Open Notes'
                              : String(item.had_pdf) === '1'
                                ? 'Load Notes'
                                : String(item.is_locked) === '1'
                                  ? 'Locked (Batch Required)'
                                  : 'Unavailable';

                        return (
                          <article
                            key={String(item.id || idx)}
                            className="group overflow-hidden rounded-xl border bg-background p-4 divshadow transition hover:-translate-y-0.5 hover:shadow-md flex flex-col justify-between"
                          >
                            <div className="flex items-start gap-3">
                              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#7567ee]/10 text-[#5a4bda] dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                                <FileText className="h-6 w-6" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                                  Study Note
                                </p>
                                <h3 className="mt-1 line-clamp-2 text-sm font-semibold sm:text-base">
                                  {item.title || 'Notes / DPP'}
                                </h3>
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isResolving}
                              onClick={() => handleOpenPdf(item)}
                              className="mt-4 flex w-full items-center justify-between rounded-lg border bg-foreground/[0.03] px-3 py-2.5 text-sm font-medium transition hover:bg-foreground/[0.07] disabled:opacity-60"
                            >
                              <span>{noteActionLabel}</span>
                              <ChevronRight className="h-4 w-4 text-muted-foreground" />
                            </button>
                          </article>
                        );
                      })}
                    </div>

                    {lectureQuery?.hasMore && (
                      <div className="mt-6 flex justify-center">
                        <button
                          type="button"
                          disabled={loadingMoreItems}
                          onClick={() =>
                            loadLecturePage(
                              lectureQuery,
                              lectureQuery.page + 1,
                              true,
                            )
                          }
                          className="rounded-lg border border-input bg-background px-6 py-2.5 text-sm font-semibold text-foreground shadow-sm transition hover:bg-accent disabled:opacity-60"
                        >
                          {loadingMoreItems ? 'Loading...' : 'Load More Lectures'}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-lg bg-muted/60 p-8 text-center text-sm text-muted-foreground">
                    <FolderOpen className="mx-auto mb-3 h-7 w-7" />
                    No lectures or notes uploaded in this chapter yet.
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* In-app PDF Viewer Modal */}
      {pdfViewer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-6 backdrop-blur-sm"
          onClick={() => setPdfViewer(null)}
        >
          <div
            className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold sm:text-base">
                  {pdfViewer.title}
                </h3>
                {pdfViewer.urls.length > 1 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pdfViewer.urls.map((u, idx) => (
                      <button
                        key={u.url}
                        type="button"
                        onClick={() =>
                          setPdfViewer((prev) =>
                            prev ? {...prev, activeIndex: idx} : prev,
                          )
                        }
                        className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                          pdfViewer.activeIndex === idx
                            ? 'bg-[#5a4bda] text-white'
                            : 'bg-muted text-foreground'
                        }`}
                      >
                        {u.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={pdfViewer.urls[pdfViewer.activeIndex]?.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#5a4bda] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Open PDF</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPdfViewer(null)}
                  aria-label="Close PDF viewer"
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <iframe
              src={pdfViewer.urls[pdfViewer.activeIndex]?.url}
              title={pdfViewer.title}
              className="h-full w-full flex-1 border-0 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
