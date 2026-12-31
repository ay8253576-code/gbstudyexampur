import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  EllipsisVertical,
  ExternalLink,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import Hls from 'hls.js';
import shaka from 'shaka-player';
import {
  extractYouTubeId,
  getSavedPlaybackTime,
  isSafeHttpUrl,
  savePlaybackTime,
} from '../lib/storage';

interface PlayerPageProps {
  url: string;
  title: string;
  drmToken?: string;
  onBack: () => void;
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

function RadioDot({selected}: {selected: boolean}) {
  return (
    <span
      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
        selected ? 'border-white bg-white' : 'border-white/45'
      }`}
    >
      {selected && <span className="h-2 w-2 rounded-full bg-[#17171c]" />}
    </span>
  );
}

interface QualityTrack {
  id: number;
  height: number;
  bandwidth: number;
  label: string;
}

export function PlayerPage({url, title, drmToken, onBack}: PlayerPageProps) {
  const youtubeId = useMemo(() => extractYouTubeId(url), [url]);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const shakaRef = useRef<shaka.Player | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const prevVolumeRef = useRef(1);

  const [retrySeed, setRetrySeed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [loading, setLoading] = useState(!youtubeId);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(() => {
    try {
      const saved = Number.parseFloat(localStorage.getItem('videoVolume') || '');
      if (Number.isFinite(saved)) return Math.min(1, Math.max(0, saved));
    } catch {
      // Ignore
    }
    return 1;
  });
  const [speed, setSpeed] = useState(1);
  const [qualities, setQualities] = useState<QualityTrack[]>([]);
  const [selectedQuality, setSelectedQuality] = useState<'auto' | number>('auto');
  const [controlsVisible, setControlsVisible] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'main' | 'speed' | 'quality'>(
    'main',
  );

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearHideTimer();
    if (!playing || moreOpen || settingsOpen) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3000);
  }, [clearHideTimer, playing, moreOpen, settingsOpen]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  useEffect(() => {
    if (playing) {
      scheduleHide();
    } else {
      clearHideTimer();
    }
    return clearHideTimer;
  }, [playing, scheduleHide, clearHideTimer]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
    }
    try {
      localStorage.setItem('videoVolume', String(volume));
    } catch {
      // Ignore
    }
  }, [volume]);

  useEffect(() => {
    const onFsChange = () => {
      setFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (moreRef.current && !moreRef.current.contains(target)) {
        setMoreOpen(false);
      }
      if (settingsRef.current && !settingsRef.current.contains(target)) {
        setSettingsOpen(false);
        setSettingsTab('main');
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  // Initialize HLS.js (MPEG-TS / HLS), Shaka Player (DRM / DASH), or native video
  useEffect(() => {
    if (youtubeId) return;
    const video = videoRef.current;
    if (!video || !isSafeHttpUrl(url)) {
      setLoading(false);
      setError('No playable video URL was provided.');
      return;
    }

    let cancelled = false;
    let bufferTimer: number | null = null;

    setLoading(true);
    setBuffering(false);
    setError(null);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setQualities([]);
    setSelectedQuality('auto');

    const onPlay = () => setPlaying(true);
    const onPause = () => {
      setPlaying(false);
      setControlsVisible(true);
    };
    const onPlaying = () => {
      setLoading(false);
      setBuffering(false);
    };
    const onWaiting = () => setBuffering(true);
    const onTimeUpdate = () => {
      const ct = video.currentTime || 0;
      setCurrentTime(ct);
      if (ct > 5) savePlaybackTime(url, ct);
    };
    const onDuration = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration);
      }
    };
    const onRateChange = () => setSpeed(video.playbackRate || 1);

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onDuration);
    video.addEventListener('durationchange', onDuration);
    video.addEventListener('ratechange', onRateChange);

    const startBufferMonitor = () => {
      if (bufferTimer !== null) window.clearInterval(bufferTimer);
      bufferTimer = window.setInterval(() => {
        const b = video.buffered;
        const ct = video.currentTime;
        let end = ct;
        for (let i = 0; i < b.length; i += 1) {
          if (ct >= b.start(i) && ct <= b.end(i)) {
            end = b.end(i);
            break;
          }
        }
        setBuffered(end);
      }, 500);
    };

    const cleanupEngines = async () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (shakaRef.current) {
        await shakaRef.current.destroy().catch(() => undefined);
        shakaRef.current = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    const startNativeFallback = async (resumeFrom: number) => {
      if (cancelled) return;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (shakaRef.current) {
        await shakaRef.current.destroy().catch(() => undefined);
        shakaRef.current = null;
      }
      video.src = url;
      if (resumeFrom > 0) {
        const seekOnMeta = () => {
          video.currentTime = resumeFrom;
          video.removeEventListener('loadedmetadata', seekOnMeta);
        };
        video.addEventListener('loadedmetadata', seekOnMeta);
      }
      startBufferMonitor();
      await video.play().catch(() => undefined);
      setLoading(false);
      setError(null);
    };

    async function initPlayer() {
      const resumeFrom = getSavedPlaybackTime(url);
      try {
        await cleanupEngines();
        if (cancelled) return;

        const lowerUrl = url.toLowerCase();
        const isHls = lowerUrl.includes('.m3u8');
        const isDash = lowerUrl.includes('.mpd');
        const hasDrm = Boolean(drmToken && drmToken.trim());

        // 1. Non-DRM HLS (.m3u8 with MPEG-2 TS / DISCONTINUITY-SEQUENCE): prefer hls.js
        if (isHls && !hasDrm && Hls.isSupported()) {
          let recoveredMedia = false;
          let retriedNetwork = false;
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: false,
            backBufferLength: 30,
            maxBufferLength: 30,
          });
          hlsRef.current = hls;

          hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
            if (cancelled) return;
            const map = new Map<number, QualityTrack>();
            (data.levels || []).forEach((lvl, idx) => {
              const height = lvl.height || 0;
              const key = height || idx + 1;
              if (!map.has(key)) {
                map.set(key, {
                  id: idx,
                  height,
                  bandwidth: lvl.bitrate || 0,
                  label: height ? `${height}p` : `Quality ${idx + 1}`,
                });
              }
            });
            setQualities(
              Array.from(map.values()).sort((a, b) => a.height - b.height),
            );
            if (resumeFrom > 0) {
              video!.currentTime = resumeFrom;
            }
            setLoading(false);
            setError(null);
            startBufferMonitor();
            video!.play().catch(() => undefined);
          });

          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (cancelled || !data.fatal) return;
            if (
              data.type === Hls.ErrorTypes.NETWORK_ERROR &&
              !retriedNetwork
            ) {
              retriedNetwork = true;
              hls.startLoad();
              return;
            }
            if (
              data.type === Hls.ErrorTypes.MEDIA_ERROR &&
              !recoveredMedia
            ) {
              recoveredMedia = true;
              hls.recoverMediaError();
              return;
            }
            // Fallback to Shaka / native video if hls.js cannot decode
            startNativeFallback(resumeFrom).catch(() => {
              if (!cancelled) {
                setLoading(false);
                setBuffering(false);
                setError('Unable to play this video stream.');
              }
            });
          });

          hls.loadSource(url);
          hls.attachMedia(video!);
          return;
        }

        // 2. Safari native HLS
        if (
          isHls &&
          !hasDrm &&
          video!.canPlayType('application/vnd.apple.mpegurl')
        ) {
          await startNativeFallback(resumeFrom);
          return;
        }

        // 3. DASH (.mpd) or DRM-protected HLS via Shaka Player
        if (isDash || isHls || hasDrm) {
          shaka.polyfill.installAll();
          if (shaka.Player.isBrowserSupported()) {
            const player = new shaka.Player();
            await player.attach(video!);
            shakaRef.current = player;

            // Clean Shaka config without deprecated streaming.jumpLargeGaps
            player.configure({
              abr: {enabled: true},
              streaming: {
                bufferingGoal: 30,
                rebufferingGoal: 2,
                bufferBehind: 30,
              },
              ...(hasDrm
                ? {
                    drm: {
                      servers: {
                        'com.widevine.alpha':
                          'https://license.videocrypt.com/validateLicense',
                      },
                    },
                  }
                : {}),
            });

            if (hasDrm && drmToken) {
              player
                .getNetworkingEngine()
                ?.registerRequestFilter((type, request) => {
                  if (
                    type === shaka.net.NetworkingEngine.RequestType.LICENSE
                  ) {
                    request.headers['pallycon-customdata-v2'] = drmToken;
                  }
                });
            }

            await player.load(url, resumeFrom || 0);
            if (cancelled) {
              await player.destroy();
              return;
            }

            const map = new Map<number, QualityTrack>();
            player.getVariantTracks().forEach((track) => {
              if (track.height && !map.has(track.height)) {
                map.set(track.height, {
                  id: track.id,
                  height: track.height,
                  bandwidth: track.bandwidth,
                  label: `${track.height}p`,
                });
              }
            });
            setQualities(
              Array.from(map.values()).sort((a, b) => a.height - b.height),
            );

            if (Number.isFinite(video!.duration) && video!.duration > 0) {
              setDuration(video!.duration);
            }
            setLoading(false);
            setError(null);
            startBufferMonitor();
            await video!.play().catch(() => undefined);
            return;
          }
        }

        // 4. Direct MP4 / CloudFront download streams (native <video> handles no-CORS URLs)
        await startNativeFallback(resumeFrom);
      } catch (err) {
        if (cancelled) return;
        try {
          await startNativeFallback(resumeFrom);
        } catch {
          setLoading(false);
          setBuffering(false);
          setError(
            err instanceof Error ? err.message : 'Unable to start player.',
          );
        }
      }
    }

    initPlayer();

    return () => {
      cancelled = true;
      if (bufferTimer !== null) window.clearInterval(bufferTimer);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onDuration);
      video.removeEventListener('durationchange', onDuration);
      video.removeEventListener('ratechange', onRateChange);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      const p = shakaRef.current;
      shakaRef.current = null;
      if (p) p.destroy().catch(() => undefined);
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [url, drmToken, youtubeId, retrySeed]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => undefined);
    } else {
      v.pause();
    }
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const total = duration > 0 ? duration : v.duration || 0;
      v.currentTime = Math.min(total, Math.max(0, v.currentTime + delta));
      setCurrentTime(v.currentTime);
    },
    [duration],
  );

  const toggleMute = useCallback(() => {
    if (volume > 0) {
      prevVolumeRef.current = volume;
      setVolume(0);
    } else {
      setVolume(prevVolumeRef.current || 1);
    }
  }, [volume]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      el.requestFullscreen().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (youtubeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, button')) return;
      if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [youtubeId, togglePlay, seekBy, toggleFullscreen, toggleMute]);

  const handleSpeedChange = (nextSpeed: number) => {
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed;
      setSpeed(nextSpeed);
      setSettingsTab('main');
    }
  };

  const handleQualityChange = (trackId: 'auto' | number) => {
    setSelectedQuality(trackId);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = trackId === 'auto' ? -1 : trackId;
      setSettingsTab('main');
      return;
    }
    const player = shakaRef.current;
    if (!player) return;
    if (trackId === 'auto') {
      player.configure({abr: {enabled: true}});
    } else {
      const match = player.getVariantTracks().find((t) => t.id === trackId);
      if (match) {
        player.configure({abr: {enabled: false}});
        player.selectVariantTrack(match, true);
      }
    }
    setSettingsTab('main');
  };

  // YouTube Lecture View (cookieless + credentialless)
  if (youtubeId) {
    return (
      <div className="relative h-[100dvh] w-full bg-black text-white overflow-hidden">
        <header className="absolute top-0 inset-x-0 z-30 flex items-center justify-between gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent p-4 lg:p-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-black/50 text-white hover:bg-black/80 transition"
            >
              <ArrowLeft className="h-6 w-6" />
            </button>
            <h1 className="truncate text-sm font-semibold sm:text-base">
              {title}
            </h1>
          </div>

          <a
            href={`https://www.youtube.com/watch?v=${youtubeId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open in YouTube</span>
          </a>
        </header>

        <iframe
          src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&playsinline=1&rel=0&modestbranding=1`}
          // @ts-expect-error credentialless is standard in Chromium to isolate Google account cookies
          credentialless=""
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
          allowFullScreen
          title={title}
          className="h-full w-full border-0 outline-none"
        />
      </div>
    );
  }

  const playedPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const bufferedPct = duration > 0 ? (buffered / duration) * 100 : 0;
  const qualityLabel =
    selectedQuality === 'auto'
      ? 'Auto'
      : qualities.find((q) => q.id === selectedQuality)?.label || 'Auto';

  return (
    <div
      ref={containerRef}
      onMouseMove={revealControls}
      onPointerDown={revealControls}
      onClick={togglePlay}
      style={{touchAction: 'manipulation'}}
      className="relative h-[100dvh] min-h-[320px] w-full select-none overflow-hidden bg-black text-white"
    >
      <video
        ref={videoRef}
        playsInline
        preload="auto"
        className="absolute inset-0 h-full w-full bg-black object-contain object-center"
      />

      {(loading || buffering) && !error && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-black/40">
          <div className="h-8 w-8 animate-spin rounded-full border-[5px] border-[#3f3f3f] border-r-[#777] border-t-[#dedede]" />
        </div>
      )}

      {error && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-50 grid place-items-center bg-black px-5"
        >
          <div className="max-w-md text-center">
            <p className="text-base font-semibold">Video unavailable</p>
            <p className="mt-2 text-sm text-white/55">{error}</p>
            <div className="mt-5 flex justify-center gap-2">
              <button
                type="button"
                onClick={onBack}
                className="rounded-md bg-white/10 px-4 py-2 text-sm hover:bg-white/15"
              >
                Go back
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setRetrySeed((s) => s + 1);
                }}
                className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className={`absolute inset-0 z-30 flex flex-col justify-between ${
          controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <header
          onClick={(e) => e.stopPropagation()}
          className={`flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent p-4 pt-[max(16px,env(safe-area-inset-top))] transition-all duration-200 lg:p-6 ${
            controlsVisible
              ? 'translate-y-0 opacity-100'
              : '-translate-y-3 opacity-0'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="Go back"
              onClick={onBack}
              className="grid h-10 w-10 shrink-0 place-items-center text-white transition-transform hover:scale-105"
            >
              <ArrowLeft className="h-7 w-7" strokeWidth={1.6} />
            </button>
            <span className="truncate text-sm font-medium sm:text-base">
              {title}
            </span>
          </div>

          <div ref={moreRef} className="relative">
            <button
              type="button"
              aria-label="More options"
              onClick={() => {
                setMoreOpen((v) => !v);
                setSettingsOpen(false);
                setSettingsTab('main');
              }}
              className="grid h-9 w-9 place-items-center text-white transition-transform hover:scale-105"
            >
              <EllipsisVertical className="h-6 w-6" />
            </button>
            {moreOpen && (
              <div className="nt-player-menu absolute right-0 top-11 z-50 w-[min(240px,calc(100vw-24px))] rounded-lg bg-[#23232a]/95 p-1.5 shadow-2xl backdrop-blur-md">
                {isSafeHttpUrl(url) && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium hover:bg-white/10"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Open Stream Link</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </header>

        <div
          onClick={(e) => e.stopPropagation()}
          className={`bg-gradient-to-t from-black/85 via-black/45 to-transparent transition-all duration-200 ${
            controlsVisible
              ? 'translate-y-0 opacity-100'
              : 'translate-y-3 opacity-0'
          }`}
        >
          <div className="px-4 pb-1 flex items-center justify-between text-xs text-white/85 tabular-nums">
            <span>{formatClock(currentTime)}</span>
            <span>{formatClock(duration)}</span>
          </div>

          <div className="px-4 py-1.5">
            <div className="relative h-1 w-full">
              <input
                type="range"
                aria-label="Seek"
                min={0}
                max={duration || 1}
                step={0.1}
                value={currentTime}
                onChange={(e) => {
                  const val = Number(e.currentTarget.value);
                  if (videoRef.current) videoRef.current.currentTime = val;
                  setCurrentTime(val);
                }}
                style={
                  {
                    '--played': `${Math.min(100, Math.max(0, playedPct))}%`,
                    '--buffered': `${Math.min(
                      100,
                      Math.max(playedPct, bufferedPct),
                    )}%`,
                  } as Record<string, string>
                }
                className="nt-player-progress absolute inset-0 block h-1 w-full cursor-pointer appearance-none rounded-full"
              />
            </div>
          </div>

          <div className="flex items-center justify-between px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-2">
            <div className="flex flex-1 items-center space-x-1 pl-1 sm:space-x-3">
              <button
                type="button"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="grid h-10 w-10 shrink-0 place-items-center text-white transition-transform hover:scale-105"
              >
                {playing ? (
                  <Pause className="h-8 w-8 fill-white" strokeWidth={1.5} />
                ) : (
                  <Play className="h-8 w-8 fill-white" strokeWidth={1.5} />
                )}
              </button>

              <button
                type="button"
                aria-label="Rewind 10 seconds"
                onClick={() => seekBy(-10)}
                className="relative grid h-10 w-10 shrink-0 place-items-center text-white transition-transform hover:scale-110 active:scale-90"
              >
                <RotateCcw className="h-8 w-8" strokeWidth={1.7} />
                <span className="pointer-events-none absolute text-[9px] font-bold">
                  10
                </span>
              </button>

              <button
                type="button"
                aria-label="Forward 10 seconds"
                onClick={() => seekBy(10)}
                className="relative grid h-10 w-10 shrink-0 place-items-center text-white transition-transform hover:scale-110 active:scale-90"
              >
                <RotateCw className="h-8 w-8" strokeWidth={1.7} />
                <span className="pointer-events-none absolute text-[9px] font-bold">
                  10
                </span>
              </button>

              <div className="group flex max-w-[130px] items-center">
                <button
                  type="button"
                  aria-label={volume === 0 ? 'Unmute' : 'Mute'}
                  onClick={toggleMute}
                  className="grid h-10 w-10 shrink-0 place-items-center text-white"
                >
                  {volume === 0 ? (
                    <VolumeX className="h-7 w-7" strokeWidth={2} />
                  ) : (
                    <Volume2 className="h-7 w-7 fill-white" strokeWidth={1.5} />
                  )}
                </button>
                <input
                  aria-label="Volume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  onChange={(e) => {
                    const next = Number(e.currentTarget.value);
                    setVolume(next);
                    if (next > 0) prevVolumeRef.current = next;
                  }}
                  className="h-1 w-0 cursor-pointer appearance-none rounded-lg bg-white opacity-0 transition-all duration-300 group-hover:w-20 group-hover:opacity-100"
                />
              </div>
            </div>

            <div className="flex flex-1 items-center justify-end space-x-2 sm:space-x-3">
              <div ref={settingsRef} className="relative">
                <button
                  type="button"
                  aria-label="Player settings"
                  onClick={() => {
                    setSettingsOpen((v) => !v);
                    setMoreOpen(false);
                    setSettingsTab('main');
                  }}
                  className="grid h-10 w-10 shrink-0 place-items-center text-white transition-transform hover:scale-110"
                >
                  <Settings className="h-7 w-7" strokeWidth={1.5} />
                </button>

                {settingsOpen && (
                  <div className="nt-player-menu absolute bottom-12 right-0 z-50 max-h-[min(70vh,430px)] w-[min(270px,calc(100vw-24px))] overflow-y-auto rounded-lg bg-[#23232a]/95 p-1.5 shadow-2xl backdrop-blur-md">
                    {settingsTab === 'main' && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => setSettingsTab('speed')}
                          className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-white/10"
                        >
                          <RotateCw className="h-5 w-5 shrink-0" />
                          <span>Speed</span>
                          <span className="ml-auto text-xs text-[#d9d9da]">
                            {speed === 1 ? 'Normal' : `${speed}x`}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettingsTab('quality')}
                          className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium hover:bg-white/10"
                        >
                          <span className="grid h-6 w-7 shrink-0 place-items-center rounded border border-current text-[9px] font-bold">
                            HD
                          </span>
                          <span>Quality</span>
                          <span className="ml-auto text-xs text-[#d9d9da]">
                            {qualityLabel}
                          </span>
                        </button>
                      </div>
                    )}

                    {settingsTab === 'speed' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setSettingsTab('main')}
                          className="mb-1 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-semibold hover:bg-white/10"
                        >
                          <ArrowLeft className="h-5 w-5" />
                          <span>Speed</span>
                        </button>
                        <div className="h-px bg-[#31313a]" />
                        {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => handleSpeedChange(s)}
                            className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-sm hover:bg-white/10"
                          >
                            <span>{s === 1 ? 'Normal' : `${s}x`}</span>
                            <RadioDot selected={speed === s} />
                          </button>
                        ))}
                      </div>
                    )}

                    {settingsTab === 'quality' && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setSettingsTab('main')}
                          className="mb-1 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-semibold hover:bg-white/10"
                        >
                          <ArrowLeft className="h-5 w-5" />
                          <span>Quality</span>
                        </button>
                        <div className="h-px bg-[#31313a]" />
                        <button
                          type="button"
                          onClick={() => handleQualityChange('auto')}
                          className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-sm hover:bg-white/10"
                        >
                          <span>Auto</span>
                          <RadioDot selected={selectedQuality === 'auto'} />
                        </button>
                        {[...qualities].reverse().map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => handleQualityChange(q.id)}
                            className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-sm hover:bg-white/10"
                          >
                            <span>{q.label}</span>
                            <RadioDot selected={selectedQuality === q.id} />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                onClick={toggleFullscreen}
                className="grid h-9 w-9 shrink-0 place-items-center text-white transition-transform hover:scale-105"
              >
                {fullscreen ? (
                  <Minimize className="h-6 w-6" strokeWidth={2} />
                ) : (
                  <Maximize className="h-6 w-6" strokeWidth={2} />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
