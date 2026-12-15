"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from "lucide-react";

export interface GlobalTrackItem {
  source: "ceremony" | "notion";
  index: number;
  title: string;
  artistsLine: string;
  src: string;
  fallbackDur: number;
  coverSrc?: string;
  albumTitle?: string;
}

export interface AbLoopSetting {
  a: number | null;
  b: number | null;
  enabled: boolean;
}

const AB_LOOP_STORAGE_KEY = "archy_ab_loops_v1";

export function formatPlayerTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

interface GlobalPlayerContextValue {
  playingAudio: GlobalTrackItem | null;
  queue: GlobalTrackItem[];
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  abLoops: Record<string, AbLoopSetting>;
  currentLoop: AbLoopSetting | undefined;
  showExpandedPlayer: boolean;
  setShowExpandedPlayer: (v: boolean) => void;
  setPlaybackRate: (r: number) => void;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentTime: (t: number) => void;
  setAbLoops: React.Dispatch<React.SetStateAction<Record<string, AbLoopSetting>>>;
  playTrack: (track: GlobalTrackItem, newQueue?: GlobalTrackItem[]) => void;
  togglePlayTrack: (track: GlobalTrackItem, newQueue?: GlobalTrackItem[]) => void;
  playNext: () => void;
  playPrev: () => void;
  seekTo: (sec: number) => void;
  setLoopA: () => void;
  setLoopB: () => void;
  toggleLoopEnabled: () => void;
  clearLoop: () => void;
  jumpToLoopA: () => void;
  nudgeLoopPoint: (point: "a" | "b", deltaSec: number) => void;
  registerExpandedRenderer: (
    fn: (() => React.ReactNode) | null
  ) => void;
}

const GlobalPlayerContext = createContext<GlobalPlayerContextValue | null>(null);

export function useGlobalPlayer() {
  const ctx = useContext(GlobalPlayerContext);
  if (!ctx) {
    throw new Error("useGlobalPlayer must be used inside GlobalPlayerProvider");
  }
  return ctx;
}

export function GlobalPlayerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastLoadedSrcRef = useRef<string>("");
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const draggingHandleRef = useRef<"a" | "b" | null>(null);
  const waveformCacheRef = useRef<Map<string, number[]>>(new Map());
  const customExpandedRef = useRef<(() => React.ReactNode) | null>(null);
  const [, setExpandedTick] = useState(0);

  const [playingAudio, setPlayingAudio] = useState<GlobalTrackItem | null>(null);
  const [queue, setQueue] = useState<GlobalTrackItem[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [abLoops, setAbLoops] = useState<Record<string, AbLoopSetting>>({});
  const [showExpandedPlayer, setShowExpandedPlayer] = useState(false);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(AB_LOOP_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, AbLoopSetting>;
        if (parsed && typeof parsed === "object") setAbLoops(parsed);
      }
      const lastPlayerRaw = localStorage.getItem("archy_last_player_v1");
      if (lastPlayerRaw) {
        const last = JSON.parse(lastPlayerRaw) as {
          track?: GlobalTrackItem;
          queue?: GlobalTrackItem[];
        };
        if (last?.track?.src) {
          setPlayingAudio(last.track);
          if (Array.isArray(last.queue)) setQueue(last.queue);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(AB_LOOP_STORAGE_KEY, JSON.stringify(abLoops));
    } catch {
      // ignore
    }
  }, [abLoops]);

  useEffect(() => {
    try {
      if (playingAudio) {
        localStorage.setItem(
          "archy_last_player_v1",
          JSON.stringify({ track: playingAudio, queue })
        );
      }
    } catch {
      // ignore
    }
  }, [playingAudio, queue]);

  const currentTrackKey = playingAudio
    ? `${playingAudio.source}:${playingAudio.src}`
    : "";
  const currentLoop = currentTrackKey ? abLoops[currentTrackKey] : undefined;

  const playTrack = useCallback(
    (track: GlobalTrackItem, newQueue?: GlobalTrackItem[]) => {
      if (newQueue) setQueue(newQueue);
      setPlayingAudio(track);
      setIsPlaying(true);
    },
    []
  );

  const togglePlayTrack = useCallback(
    (track: GlobalTrackItem, newQueue?: GlobalTrackItem[]) => {
      if (newQueue) setQueue(newQueue);
      setPlayingAudio((prev) => {
        if (prev && prev.src === track.src && prev.source === track.source) {
          setIsPlaying((p) => !p);
          return prev;
        }
        setIsPlaying(true);
        return track;
      });
    },
    []
  );

  const playNext = useCallback(() => {
    if (queue.length === 0) {
      setIsPlaying(false);
      return;
    }
    const curIdx = playingAudio
      ? queue.findIndex((q) => q.src === playingAudio.src)
      : -1;
    const next = queue[(curIdx + 1) % queue.length];
    if (next) {
      setPlayingAudio(next);
      setIsPlaying(true);
    }
  }, [queue, playingAudio]);

  const playPrev = useCallback(() => {
    if (queue.length === 0) return;
    const curIdx = playingAudio
      ? queue.findIndex((q) => q.src === playingAudio.src)
      : 0;
    const prev = queue[(curIdx - 1 + queue.length) % queue.length];
    if (prev) {
      setPlayingAudio(prev);
      setIsPlaying(true);
    }
  }, [queue, playingAudio]);

  const seekTo = useCallback((sec: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = sec;
    }
    setCurrentTime(sec);
  }, []);

  const playNextRef = useRef(playNext);
  const playPrevRef = useRef(playPrev);
  playNextRef.current = playNext;
  playPrevRef.current = playPrev;

  // Audio events + A-B loop enforcement
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => {
      const now = audio.currentTime;
      setCurrentTime(now);
      if (
        !draggingHandleRef.current &&
        currentLoop?.enabled &&
        currentLoop.a !== null &&
        currentLoop.b !== null &&
        currentLoop.b > currentLoop.a
      ) {
        if (now >= currentLoop.b) {
          audio.currentTime = currentLoop.a;
          setCurrentTime(currentLoop.a);
        }
      }
    };
    const onMeta = () => setDuration(audio.duration || 0);
    const onEnded = () => {
      if (currentLoop?.enabled && currentLoop.a !== null) {
        audio.currentTime = currentLoop.a;
        void audio.play().catch(() => setIsPlaying(false));
        return;
      }
      playNextRef.current();
    };

    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended", onEnded);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended", onEnded);
    };
  }, [currentLoop]);

  // Sync src, playbackRate, play/pause, and next-track prewarming
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playingAudio) return;
    if (lastLoadedSrcRef.current !== playingAudio.src) {
      lastLoadedSrcRef.current = playingAudio.src;
      audio.src = playingAudio.src;
    }
    audio.playbackRate = playbackRate;
    if (isPlaying) {
      void audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }

    if (queue.length > 1) {
      const curIdx = queue.findIndex((q) => q.src === playingAudio.src);
      const next = queue[(curIdx + 1) % queue.length];
      if (next?.src) {
        void fetch(next.src, { headers: { Range: "bytes=0-262143" } }).catch(
          () => {}
        );
      }
    }
  }, [playingAudio, isPlaying, playbackRate, queue]);

  // MediaSession + Android APK Foreground Service bridge
  useEffect(() => {
    if (!playingAudio) return;

    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      const coverPath = playingAudio.coverSrc || "/covers/next-ep-cover.jpg";
      const coverAbs = new URL(coverPath, window.location.origin).href;
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: playingAudio.title,
          artist: playingAudio.artistsLine,
          album: playingAudio.albumTitle || "archy",
          artwork: [
            { src: coverAbs, sizes: "512x512", type: "image/jpeg" },
            { src: coverAbs, sizes: "256x256", type: "image/jpeg" },
          ],
        });
        navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
      } catch {}

      const safeHandle = (
        action: MediaSessionAction,
        handler: MediaSessionActionHandler
      ) => {
        try {
          navigator.mediaSession.setActionHandler(action, handler);
        } catch {}
      };
      safeHandle("play", () => setIsPlaying(true));
      safeHandle("pause", () => setIsPlaying(false));
      safeHandle("previoustrack", () => playPrevRef.current());
      safeHandle("nexttrack", () => playNextRef.current());
      safeHandle("seekto", (d) => {
        if (typeof d.seekTime === "number") seekTo(d.seekTime);
      });
    }

    const win = window as unknown as {
      ArchyAndroidMedia?: {
        updateState?: (t: string, a: string, p: boolean) => void;
        updateStateWithTime?: (
          t: string,
          a: string,
          p: boolean,
          durMs: number,
          posMs: number
        ) => void;
      };
      __archyMediaAction?: (action: string) => void;
    };
    win.__archyMediaAction = (action: string) => {
      if (action === "play") setIsPlaying(true);
      else if (action === "pause") setIsPlaying(false);
      else if (action === "toggle") setIsPlaying((p) => !p);
      else if (action === "next") playNextRef.current();
      else if (action === "prev") playPrevRef.current();
      else if (action.startsWith("seek:")) {
        const sec = Number(action.slice(5));
        if (Number.isFinite(sec)) seekTo(sec);
      }
    };
    const totalMs = Math.round(
      (duration || playingAudio.fallbackDur || 180) * 1000
    );
    const posMs = Math.round(
      (audioRef.current?.currentTime || currentTime || 0) * 1000
    );
    if (win.ArchyAndroidMedia?.updateStateWithTime) {
      win.ArchyAndroidMedia.updateStateWithTime(
        playingAudio.title,
        playingAudio.artistsLine,
        isPlaying,
        totalMs,
        posMs
      );
    } else {
      win.ArchyAndroidMedia?.updateState?.(
        playingAudio.title,
        playingAudio.artistsLine,
        isPlaying
      );
    }
  }, [playingAudio, isPlaying, duration, seekTo]);

  // Waveform decode when default expanded player is open (if no custom renderer)
  useEffect(() => {
    if (!showExpandedPlayer || !playingAudio?.src || customExpandedRef.current)
      return;
    const src = playingAudio.src;
    const cached = waveformCacheRef.current.get(src);
    if (cached) {
      setWaveformPeaks(cached);
      return;
    }
    let cancelled = false;
    setWaveformPeaks([]);
    (async () => {
      try {
        const res = await fetch(src);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const audioBuf = await ctx.decodeAudioData(buf);
        const ch = audioBuf.getChannelData(0);
        const bars = 72;
        const block = Math.max(1, Math.floor(ch.length / bars));
        const peaks: number[] = [];
        for (let i = 0; i < bars; i++) {
          let max = 0;
          const start = i * block;
          const step = Math.max(1, Math.floor(block / 64));
          for (let j = 0; j < block; j += step) {
            const v = Math.abs(ch[start + j] || 0);
            if (v > max) max = v;
          }
          peaks.push(Math.max(0.08, Math.min(1, max)));
        }
        void ctx.close();
        if (!cancelled) {
          waveformCacheRef.current.set(src, peaks);
          setWaveformPeaks(peaks);
        }
      } catch {
        if (!cancelled) {
          setWaveformPeaks(
            Array.from({ length: 72 }, (_, i) =>
              0.22 + 0.55 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.13))
            )
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showExpandedPlayer, playingAudio?.src]);

  const setLoopA = () => {
    if (!currentTrackKey) return;
    const t = audioRef.current ? audioRef.current.currentTime : currentTime;
    setAbLoops((prev) => {
      const existing = prev[currentTrackKey];
      const resetB =
        existing?.b !== null && existing?.b !== undefined && existing.b <= t;
      return {
        ...prev,
        [currentTrackKey]: {
          a: t,
          b: resetB ? null : (existing?.b ?? null),
          enabled: resetB ? false : (existing?.enabled ?? false),
        },
      };
    });
  };

  const setLoopB = () => {
    if (!currentTrackKey) return;
    const t = audioRef.current ? audioRef.current.currentTime : currentTime;
    setAbLoops((prev) => {
      const existing = prev[currentTrackKey];
      const aVal = existing?.a ?? 0;
      return {
        ...prev,
        [currentTrackKey]: { a: aVal, b: t, enabled: t > aVal + 0.3 },
      };
    });
  };

  const toggleLoopEnabled = () => {
    if (
      !currentTrackKey ||
      !currentLoop ||
      currentLoop.a === null ||
      currentLoop.b === null ||
      currentLoop.b <= currentLoop.a
    )
      return;
    setAbLoops((prev) => ({
      ...prev,
      [currentTrackKey]: {
        ...prev[currentTrackKey],
        enabled: !prev[currentTrackKey].enabled,
      },
    }));
  };

  const clearLoop = () => {
    if (!currentTrackKey) return;
    setAbLoops((prev) => {
      const next = { ...prev };
      delete next[currentTrackKey];
      return next;
    });
  };

  const jumpToLoopA = () => {
    if (!currentLoop || currentLoop.a === null) return;
    seekTo(currentLoop.a);
    setIsPlaying(true);
  };

  const nudgeLoopPoint = (point: "a" | "b", deltaSec: number) => {
    if (!currentTrackKey || !currentLoop) return;
    const total = duration || playingAudio?.fallbackDur || 180;
    setAbLoops((prev) => {
      const cur = prev[currentTrackKey];
      if (!cur) return prev;
      if (point === "a" && cur.a !== null) {
        const nextA = Math.max(0, Math.min(total, cur.a + deltaSec));
        const valid = cur.b !== null && cur.b > nextA + 0.3;
        return {
          ...prev,
          [currentTrackKey]: {
            ...cur,
            a: nextA,
            enabled: valid ? cur.enabled : false,
          },
        };
      }
      if (point === "b" && cur.b !== null) {
        const nextB = Math.max(0, Math.min(total, cur.b + deltaSec));
        const valid = cur.a !== null && nextB > cur.a + 0.3;
        return {
          ...prev,
          [currentTrackKey]: {
            ...cur,
            b: nextB,
            enabled: valid ? cur.enabled : false,
          },
        };
      }
      return prev;
    });
  };

  const updateLoopFromX = (point: "a" | "b", clientX: number) => {
    const el = waveformRef.current;
    if (!el || !currentTrackKey) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const total = duration || playingAudio?.fallbackDur || 180;
    const targetSec = ratio * total;
    setAbLoops((prev) => {
      const cur = prev[currentTrackKey] ?? { a: 0, b: total, enabled: true };
      if (point === "a") {
        const maxA = cur.b !== null ? Math.max(0, cur.b - 0.5) : total;
        return {
          ...prev,
          [currentTrackKey]: { ...cur, a: Math.max(0, Math.min(maxA, targetSec)) },
        };
      }
      const minB = cur.a !== null ? Math.min(total, cur.a + 0.5) : 0.5;
      return {
        ...prev,
        [currentTrackKey]: {
          ...cur,
          b: Math.max(minB, Math.min(total, targetSec)),
        },
      };
    });
  };

  const registerExpandedRenderer = useCallback(
    (fn: (() => React.ReactNode) | null) => {
      customExpandedRef.current = fn;
      setExpandedTick((n) => n + 1);
    },
    []
  );

  return (
    <GlobalPlayerContext.Provider
      value={{
        playingAudio,
        queue,
        isPlaying,
        currentTime,
        duration,
        playbackRate,
        abLoops,
        currentLoop,
        showExpandedPlayer,
        setShowExpandedPlayer,
        setPlaybackRate,
        setIsPlaying,
        setCurrentTime,
        setAbLoops,
        playTrack,
        togglePlayTrack,
        playNext,
        playPrev,
        seekTo,
        setLoopA,
        setLoopB,
        toggleLoopEnabled,
        clearLoop,
        jumpToLoopA,
        nudgeLoopPoint,
        registerExpandedRenderer,
      }}
    >
      <audio ref={audioRef} preload="metadata" playsInline />
      {children}

      {/* Global Persistent Bottom Player Bar (never stops across page navigation!) */}
      {playingAudio && (
        <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#000000]/95 px-3 py-2.5 backdrop-blur-lg sm:px-6 sm:py-3">
          <div className="mx-auto max-w-5xl space-y-2">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={playPrev}
                  aria-label="이전 곡"
                  className="p-2 text-[#b3b3b3] hover:text-white"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? "일시정지" : "재생"}
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-black transition hover:scale-105"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={playNext}
                  aria-label="다음 곡"
                  className="p-2 text-[#b3b3b3] hover:text-white"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              <div
                onClick={() => setShowExpandedPlayer(true)}
                className="min-w-0 flex-1 cursor-pointer"
                title="눌러서 파형 & 구간 반복 스튜디오 열기"
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold text-white">
                    <span className="truncate">
                      {playingAudio.title} — {playingAudio.artistsLine}
                    </span>
                    <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#1DB954]" />
                  </span>
                  <span className="shrink-0 font-mono text-[#b3b3b3]">
                    {formatPlayerTime(currentTime)} /{" "}
                    {formatPlayerTime(duration || playingAudio.fallbackDur)}
                  </span>
                </div>
                <div
                  className="relative flex items-center"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="range"
                    min={0}
                    max={duration || playingAudio.fallbackDur}
                    value={currentTime}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    aria-label="재생 위치"
                    className="relative z-10 h-1.5 w-full cursor-pointer accent-[#1DB954]"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowExpandedPlayer(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#1DB954]/50 bg-[#1DB954]/20 px-3 py-1.5 text-[11px] font-bold text-[#1DB954] transition hover:bg-[#1DB954] hover:text-black"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                <span>파형</span>
              </button>

              <Volume2 className="hidden h-4 w-4 shrink-0 text-[#b3b3b3] sm:block" />
            </div>
          </div>
        </footer>
      )}

      {/* Fallback Expanded Player when on Hub (/) or outside SoundCloudPlaylistClient */}
      {showExpandedPlayer &&
        playingAudio &&
        (customExpandedRef.current ? (
          customExpandedRef.current()
        ) : (
          <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-gradient-to-b from-[#3d1e19] via-[#121212] to-[#000000] px-4 py-5 text-white sm:px-8">
            <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-between gap-6">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowExpandedPlayer(false)}
                  className="rounded-full bg-white/10 p-2 text-zinc-200 hover:bg-white/20"
                >
                  <ChevronDown className="h-5 w-5" />
                </button>
                <div className="text-center">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                    {playingAudio.albumTitle || "archy"}
                  </p>
                  <p className="text-xs font-semibold text-white">
                    백그라운드 재생 중
                  </p>
                </div>
                <span className="w-9" />
              </div>

              <div className="flex flex-col items-center gap-4 text-center">
                <img
                  src={playingAudio.coverSrc || "/covers/next-ep-cover.jpg"}
                  alt={playingAudio.title}
                  className="h-40 w-40 rounded-xl object-cover shadow-2xl"
                />
                <div>
                  <h2 className="text-2xl font-extrabold">{playingAudio.title}</h2>
                  <p className="text-sm text-[#b3b3b3]">
                    {playingAudio.artistsLine}
                  </p>
                </div>
              </div>

              <div
                ref={waveformRef}
                className="relative flex h-24 cursor-pointer touch-none select-none items-center gap-[2px] rounded-xl bg-white/5 px-2"
                onPointerMove={(e) => {
                  if (draggingHandleRef.current)
                    updateLoopFromX(draggingHandleRef.current, e.clientX);
                }}
                onPointerUp={() => {
                  draggingHandleRef.current = null;
                }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(
                    0,
                    Math.min(1, (e.clientX - rect.left) / rect.width)
                  );
                  seekTo(ratio * (duration || playingAudio.fallbackDur || 180));
                }}
              >
                {(waveformPeaks.length > 0
                  ? waveformPeaks
                  : Array.from({ length: 72 }, () => 0.3)
                ).map((amp, i) => {
                  const played =
                    i / 72 <=
                    currentTime / (duration || playingAudio.fallbackDur || 1);
                  return (
                    <div
                      key={i}
                      className={`flex-1 rounded-full ${
                        played ? "bg-[#1DB954]" : "bg-white/25"
                      }`}
                      style={{ height: `${Math.round(amp * 82)}%` }}
                    />
                  );
                })}
              </div>

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={setLoopA}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold"
                >
                  {currentLoop?.a !== null && currentLoop?.a !== undefined
                    ? `A ${formatPlayerTime(currentLoop.a)}`
                    : "A 시작"}
                </button>
                <button
                  type="button"
                  onClick={setLoopB}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold"
                >
                  {currentLoop?.b !== null && currentLoop?.b !== undefined
                    ? `B ${formatPlayerTime(currentLoop.b)}`
                    : "B 끝"}
                </button>
                {currentLoop?.a !== null &&
                  currentLoop?.a !== undefined &&
                  currentLoop?.b !== null &&
                  currentLoop?.b !== undefined && (
                    <button
                      type="button"
                      onClick={toggleLoopEnabled}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
                        currentLoop.enabled
                          ? "bg-[#1DB954] text-black"
                          : "bg-white/10 text-white"
                      }`}
                    >
                      <Repeat className="h-3 w-3" />
                      {currentLoop.enabled ? "ON" : "OFF"}
                    </button>
                  )}
                {currentLoop && (
                  <button
                    type="button"
                    onClick={clearLoop}
                    className="rounded-full bg-white/10 p-1.5 text-zinc-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-center gap-8 pb-4">
                <button type="button" onClick={playPrev} className="p-3">
                  <SkipBack className="h-7 w-7 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="flex h-16 w-16 items-center justify-center rounded-full bg-[#1DB954] text-black"
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" />
                  ) : (
                    <Play className="ml-1 h-7 w-7 fill-current" />
                  )}
                </button>
                <button type="button" onClick={playNext} className="p-3">
                  <SkipForward className="h-7 w-7 fill-current" />
                </button>
              </div>
            </div>
          </div>
        ))}
    </GlobalPlayerContext.Provider>
  );
}
