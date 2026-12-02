"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  X,
  Youtube,
} from "lucide-react";
import {
  ORIGINAL_CEREMONY_PLAYLIST,
  ORIGINAL_CEREMONY_TRACKS,
  type CeremonyTrack,
} from "@/lib/originalCeremonyData";
import {
  INITIAL_NOTION_TRACKS,
  type NotionTrackItem,
} from "@/lib/notionTracksData";
import { CopyFieldButton } from "./CopyFieldButton";

const NOTION_STORAGE_KEY = "oc_notion_tracklist_v1";
const AB_LOOP_STORAGE_KEY = "archy_ab_loops_v1";

interface AbLoopSetting {
  a: number | null;
  b: number | null;
  enabled: boolean;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface SoundCloudPlaylistClientProps {
  epId?: string;
  epTitle?: string;
  initialTab?: "ceremony" | "notion";
  showBackToHub?: boolean;
}

export default function SoundCloudPlaylistClient({
  epId,
  epTitle,
  initialTab = "notion",
  showBackToHub = true,
}: SoundCloudPlaylistClientProps = {}) {
  const uid = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastLoadedSrcRef = useRef<string>("");
  const storageKey =
    epId && epId !== "next-ep" ? `archy_ep_tracks_${epId}` : NOTION_STORAGE_KEY;
  const seedDefaultTracks = !epId || epId === "next-ep";

  const isEpMode = Boolean(epId);
  const [resolvedEpTitle, setResolvedEpTitle] = useState<string>(epTitle || "EP Workspace");
  const [resolvedEpSubtitle, setResolvedEpSubtitle] = useState<string>(
    "노션 · 유튜브 320k · 오디오 파일 세팅 워크스페이스"
  );

  const [activeTab, setActiveTab] = useState<"ceremony" | "notion">(initialTab);

  // Ceremony 7 tracks state
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const [playingAudio, setPlayingAudio] = useState<{
    source: "ceremony" | "notion";
    index: number;
    title: string;
    artistsLine: string;
    src: string;
    fallbackDur: number;
  } | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [coverVariant, setCoverVariant] = useState<"album" | "poster" | "banner">("album");
  const [showPlaylistKit, setShowPlaylistKit] = useState(false);

  // Notion editable tracklist state
  const [notionTracks, setNotionTracks] = useState<NotionTrackItem[]>(
    seedDefaultTracks ? INITIAL_NOTION_TRACKS : []
  );
  const [notionOpenIdx, setNotionOpenIdx] = useState<number | null>(0);
  const [downloadedFiles, setDownloadedFiles] = useState<string[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  const [ytStatusMsg, setYtStatusMsg] = useState<string | null>(null);
  const [canExtract, setCanExtract] = useState(true);
  const [abLoops, setAbLoops] = useState<Record<string, AbLoopSetting>>({});

  // Notion / YouTube / Audio import bar
  const [importUrl, setImportUrl] = useState("");
  const [importTitle, setImportTitle] = useState("");
  const [importArtists, setImportArtists] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const totalDurationSec = ORIGINAL_CEREMONY_TRACKS.reduce(
    (acc, t) => acc + t.durationSec,
    0
  );

  // Load saved Notion tracks from localStorage + scan already downloaded YT MP3s
  useEffect(() => {
    try {
      const epsRaw = localStorage.getItem("archy_eps_v1");
      if (epsRaw && epId) {
        const epsList = JSON.parse(epsRaw) as Array<{
          id: string;
          title?: string;
          subtitle?: string;
        }>;
        const found = epsList.find((e) => e.id === epId);
        if (found?.title) setResolvedEpTitle(found.title);
        if (found?.subtitle) setResolvedEpSubtitle(found.subtitle);
      }
    } catch {
      // ignore
    }

    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as NotionTrackItem[];
        if (Array.isArray(parsed) && (parsed.length > 0 || !seedDefaultTracks)) {
          setNotionTracks(parsed);
        }
      }
    } catch {
      // ignore invalid storage
    }

    try {
      const savedLoops = localStorage.getItem(AB_LOOP_STORAGE_KEY);
      if (savedLoops) {
        const parsedLoops = JSON.parse(savedLoops) as Record<string, AbLoopSetting>;
        if (parsedLoops && typeof parsedLoops === "object") {
          setAbLoops(parsedLoops);
        }
      }
    } catch {
      // ignore
    }

    fetch("/api/original-ceremony/youtube")
      .then((r) => r.json())
      .then((d: { files?: string[]; canExtract?: boolean }) => {
        if (Array.isArray(d.files)) setDownloadedFiles(d.files);
        if (typeof d.canExtract === "boolean") setCanExtract(d.canExtract);
      })
      .catch(() => {});
  }, [storageKey, seedDefaultTracks]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(notionTracks));
    } catch {
      // ignore quota
    }
  }, [notionTracks, storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(AB_LOOP_STORAGE_KEY, JSON.stringify(abLoops));
    } catch {
      // ignore
    }
  }, [abLoops]);

  const currentTrackKey = playingAudio
    ? `${playingAudio.source}:${playingAudio.src}`
    : "";
  const currentLoop: AbLoopSetting | undefined = currentTrackKey
    ? abLoops[currentTrackKey]
    : undefined;

  const getPlayableNotionIndices = () =>
    notionTracks
      .map((t, idx) => (getMatchedDownloadedFile(t) ? idx : -1))
      .filter((idx) => idx >= 0);

  const playTrackByIndex = (source: "notion" | "ceremony", idx: number) => {
    if (source === "notion") {
      const t = notionTracks[idx];
      const file = t ? getMatchedDownloadedFile(t) : undefined;
      if (!t || !file) return;
      const src = `/api/original-ceremony/youtube?file=${encodeURIComponent(file)}`;
      setNotionOpenIdx(idx);
      setPlayingAudio({
        source: "notion",
        index: idx,
        title: t.title,
        artistsLine: t.artistsLine,
        src,
        fallbackDur: 180,
      });
      setIsPlaying(true);
    } else {
      const t = ORIGINAL_CEREMONY_TRACKS[idx];
      if (!t) return;
      setOpenIdx(idx);
      setPlayingAudio({
        source: "ceremony",
        index: idx,
        title: t.title,
        artistsLine: t.artistsLine,
        src: `/api/original-ceremony/audio/${t.slug}`,
        fallbackDur: t.durationSec,
      });
      setIsPlaying(true);
    }
  };

  const playNextTrack = () => {
    const useNotion =
      playingAudio?.source === "notion" ||
      (!playingAudio && (isEpMode || activeTab === "notion"));

    if (useNotion) {
      const playable = getPlayableNotionIndices();
      if (playable.length === 0) {
        setIsPlaying(false);
        return;
      }
      const curPos = playingAudio ? playable.indexOf(playingAudio.index) : -1;
      const nextIdx = playable[(curPos + 1) % playable.length];
      playTrackByIndex("notion", nextIdx);
      return;
    }

    const cur = playingAudio?.source === "ceremony" ? playingAudio.index : -1;
    const nextIdx = (cur + 1) % ORIGINAL_CEREMONY_TRACKS.length;
    playTrackByIndex("ceremony", nextIdx);
  };

  const playPrevTrack = () => {
    const useNotion =
      playingAudio?.source === "notion" ||
      (!playingAudio && (isEpMode || activeTab === "notion"));

    if (useNotion) {
      const playable = getPlayableNotionIndices();
      if (playable.length === 0) return;
      const curPos = playingAudio ? playable.indexOf(playingAudio.index) : 0;
      const prevIdx = playable[(curPos - 1 + playable.length) % playable.length];
      playTrackByIndex("notion", prevIdx);
      return;
    }

    const cur = playingAudio?.source === "ceremony" ? playingAudio.index : 0;
    const prevIdx =
      (cur - 1 + ORIGINAL_CEREMONY_TRACKS.length) % ORIGINAL_CEREMONY_TRACKS.length;
    playTrackByIndex("ceremony", prevIdx);
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => {
      const now = audio.currentTime;
      setCurrentTime(now);
      if (
        currentLoop?.enabled &&
        currentLoop.a !== null &&
        currentLoop.b !== null &&
        currentLoop.b > currentLoop.a
      ) {
        if (now >= currentLoop.b || now < currentLoop.a - 0.5) {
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
      playNextTrack();
    };

    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended", onEnded);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended", onEnded);
    };
  });

  const playNextRef = useRef<() => void>(() => {});
  const playPrevRef = useRef<() => void>(() => {});
  playNextRef.current = playNextTrack;
  playPrevRef.current = playPrevTrack;

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!playingAudio) return;

    const coverPath = isEpMode
      ? "/covers/next-ep-cover.jpg"
      : "/api/original-ceremony/cover?variant=album";
    const coverAbs = new URL(coverPath, window.location.origin).href;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: playingAudio.title,
        artist: playingAudio.artistsLine,
        album: isEpMode ? resolvedEpTitle : ORIGINAL_CEREMONY_PLAYLIST.title,
        artwork: [
          { src: coverAbs, sizes: "512x512", type: "image/jpeg" },
          { src: coverAbs, sizes: "256x256", type: "image/jpeg" },
        ],
      });
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    } catch {
      // ignore metadata error
    }

    const safeHandle = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // ignore unsupported action
      }
    };

    safeHandle("play", () => setIsPlaying(true));
    safeHandle("pause", () => setIsPlaying(false));
    safeHandle("previoustrack", () => playPrevRef.current());
    safeHandle("nexttrack", () => playNextRef.current());
    safeHandle("seekbackward", (details) => {
      if (!audioRef.current) return;
      const offset = details.seekOffset || 10;
      const next = Math.max(0, audioRef.current.currentTime - offset);
      audioRef.current.currentTime = next;
      setCurrentTime(next);
    });
    safeHandle("seekforward", (details) => {
      if (!audioRef.current) return;
      const offset = details.seekOffset || 10;
      const next = Math.min(
        audioRef.current.duration || playingAudio.fallbackDur,
        audioRef.current.currentTime + offset
      );
      audioRef.current.currentTime = next;
      setCurrentTime(next);
    });
    safeHandle("seekto", (details) => {
      if (typeof details.seekTime === "number" && audioRef.current) {
        audioRef.current.currentTime = details.seekTime;
        setCurrentTime(details.seekTime);
      }
    });
  }, [playingAudio, isPlaying, isEpMode, resolvedEpTitle]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!playingAudio || !duration || !Number.isFinite(duration)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.min(currentTime, duration),
      });
    } catch {
      // ignore
    }
  }, [playingAudio, duration, currentTime]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !playingAudio) return;
    if (lastLoadedSrcRef.current !== playingAudio.src) {
      lastLoadedSrcRef.current = playingAudio.src;
      audio.src = playingAudio.src;
      audio.load();
    }
    if (isPlaying) {
      void audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  }, [playingAudio, isPlaying]);

  const togglePlayCeremony = (idx: number) => {
    const t = ORIGINAL_CEREMONY_TRACKS[idx];
    const src = `/api/original-ceremony/audio/${t.slug}`;
    if (playingAudio?.source === "ceremony" && playingAudio.index === idx) {
      setIsPlaying((p) => !p);
    } else {
      setPlayingAudio({
        source: "ceremony",
        index: idx,
        title: t.title,
        artistsLine: t.artistsLine,
        src,
        fallbackDur: t.durationSec,
      });
      setIsPlaying(true);
    }
  };

  const getMatchedDownloadedFile = (track: NotionTrackItem): string | undefined => {
    if (track.downloadedFile && downloadedFiles.includes(track.downloadedFile)) {
      return track.downloadedFile;
    }
    const safeTitle = track.title.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim();
    return downloadedFiles.find((f) => f === `${safeTitle}.mp3`);
  };

  const togglePlayNotion = (idx: number) => {
    const t = notionTracks[idx];
    const file = getMatchedDownloadedFile(t);
    if (!file) return;
    const src = `/api/original-ceremony/youtube?file=${encodeURIComponent(file)}`;
    if (playingAudio?.source === "notion" && playingAudio.index === idx) {
      setIsPlaying((p) => !p);
    } else {
      setPlayingAudio({
        source: "notion",
        index: idx,
        title: t.title,
        artistsLine: t.artistsLine,
        src,
        fallbackDur: 180,
      });
      setIsPlaying(true);
    }
  };

  const handleDownloadYoutubeMp3 = async (track: NotionTrackItem, overrideUrl?: string) => {
    const targetUrl = (overrideUrl || track.youtubeUrl || track.audioUrl || "").trim();
    if (!targetUrl) return;
    setDownloadingIds((prev) => ({ ...prev, [track.id]: true }));
    setYtStatusMsg(`"${track.title}" 320kbps MP3 저장 중...`);
    try {
      const res = await fetch("/api/original-ceremony/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          title: track.title,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        filename?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.filename) {
        throw new Error(data.error || "다운로드 실패");
      }
      setDownloadedFiles((prev) =>
        prev.includes(data.filename!) ? prev : [...prev, data.filename!]
      );
      setNotionTracks((prev) =>
        prev.map((item) =>
          item.id === track.id ? { ...item, downloadedFile: data.filename } : item
        )
      );
      setYtStatusMsg(`"${track.title}" 320kbps MP3 저장 완료! (${data.filename})`);
    } catch (err) {
      setYtStatusMsg(
        `오류 (${track.title}): ${err instanceof Error ? err.message : "추출 실패"}`
      );
    } finally {
      setDownloadingIds((prev) => ({ ...prev, [track.id]: false }));
    }
  };

  const handleBatchDownloadAll = async () => {
    for (const track of notionTracks) {
      if ((track.youtubeUrl.trim() || track.audioUrl?.trim()) && !getMatchedDownloadedFile(track)) {
        await handleDownloadYoutubeMp3(track);
      }
    }
  };

  const moveNotionTrack = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= notionTracks.length) return;
    setNotionTracks((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setNotionOpenIdx(target);
  };

  const updateNotionTrack = (id: string, patch: Partial<NotionTrackItem>) => {
    setNotionTracks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, ...patch } : t))
    );
  };

  const removeNotionTrack = (idx: number) => {
    setNotionTracks((prev) => prev.filter((_, i) => i !== idx));
    setNotionOpenIdx(null);
  };

  const addBlankNotionTrack = () => {
    const newId = `custom-${Date.now()}`;
    const nextNum = notionTracks.length + 1;
    setNotionTracks((prev) => [
      ...prev,
      {
        id: newId,
        slug: `n${String(nextNum).padStart(2, "0")}`,
        title: `새 트랙 ${nextNum}`,
        artistsLine: "EIN",
        genre: "Hip-Hop",
        bpm: 120,
        musicKey: "-",
        youtubeUrl: "",
        notionUrl: "",
        lyrics: "",
      },
    ]);
    setNotionOpenIdx(notionTracks.length);
  };

  const handleImportLink = async () => {
    const val = importUrl.trim();
    if (!val) return;
    setImporting(true);
    setImportError(null);

    try {
      // If it's a direct YouTube link, add it straight as a track (and extract if title given or ready)
      if (/youtu\.?be|youtube\.com/i.test(val)) {
        const newId = `yt-${Date.now()}`;
        const nextNum = notionTracks.length + 1;
        const newTrack: NotionTrackItem = {
          id: newId,
          slug: `n${String(nextNum).padStart(2, "0")}`,
          title: importTitle.trim() || `YouTube Track ${nextNum}`,
          artistsLine: importArtists.trim() || "EIN",
          genre: "Hip-Hop / Type Beat",
          bpm: 120,
          musicKey: "-",
          youtubeUrl: val,
          audioUrl: "",
          notionUrl: "",
          lyrics: "",
        };
        setNotionTracks((prev) => [...prev, newTrack]);
        setNotionOpenIdx(notionTracks.length);
        setImportUrl("");
        setImportTitle("");
        setImportArtists("");
        if (canExtract) {
          void handleDownloadYoutubeMp3(newTrack, val);
        }
        return;
      }

      // Direct audio URL (.mp3, .wav, .m4a, etc.)
      if (
        /\.(mp3|wav|m4a|aac|flac|ogg)(\?|$)/i.test(val) ||
        /prod-files-secure\.s3\./i.test(val)
      ) {
        const newId = `audio-${Date.now()}`;
        const nextNum = notionTracks.length + 1;
        const newTrack: NotionTrackItem = {
          id: newId,
          slug: `n${String(nextNum).padStart(2, "0")}`,
          title: importTitle.trim() || `Audio Track ${nextNum}`,
          artistsLine: importArtists.trim() || "EIN",
          genre: "Hip-Hop / Type Beat",
          bpm: 120,
          musicKey: "-",
          youtubeUrl: "",
          audioUrl: val,
          notionUrl: "",
          lyrics: "",
        };
        setNotionTracks((prev) => [...prev, newTrack]);
        setNotionOpenIdx(notionTracks.length);
        setImportUrl("");
        setImportTitle("");
        setImportArtists("");
        void handleDownloadYoutubeMp3(newTrack, val);
        return;
      }

      // Otherwise treat as Notion URL
      const res = await fetch("/api/original-ceremony/notion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: val }),
      });
      const data = (await res.json()) as {
        pageTitle?: string;
        tracks?: Array<{
          title: string;
          artistsLine: string;
          genre: string;
          bpm: number;
          musicKey: string;
          lyrics: string;
          youtubeUrl?: string;
          audioUrl?: string;
        }>;
        rawLines?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "노션 페이지를 불러오지 못했습니다.");
      }

      const firstYt = (data.rawLines ?? []).find((l) =>
        /https?:\/\/(www\.)?(youtu\.be|youtube\.com)/i.test(l)
      );
      const added: NotionTrackItem[] = (data.tracks ?? []).map((t, i) => ({
        id: `notion-${Date.now()}-${i}`,
        slug: `n${String(notionTracks.length + i + 1).padStart(2, "0")}`,
        title: (i === 0 && importTitle.trim()) || t.title || data.pageTitle || "Notion Track",
        artistsLine: (i === 0 && importArtists.trim()) || t.artistsLine || "EIN",
        genre: t.genre || "Hip-Hop",
        bpm: t.bpm || 120,
        musicKey: t.musicKey || "-",
        youtubeUrl: t.youtubeUrl || firstYt || "",
        audioUrl: t.audioUrl || "",
        notionUrl: val,
        lyrics: t.lyrics || "",
      }));

      if (added.length > 0) {
        setNotionTracks((prev) => [...prev, ...added]);
        setNotionOpenIdx(notionTracks.length);
        for (const item of added) {
          if (item.audioUrl) {
            void handleDownloadYoutubeMp3(item, item.audioUrl);
          }
        }
      }
      setImportUrl("");
      setImportTitle("");
      setImportArtists("");
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "불러오기 실패");
    } finally {
      setImporting(false);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = val;
    }
    setCurrentTime(val);
  };

  const setLoopA = () => {
    if (!currentTrackKey) return;
    const t = audioRef.current ? audioRef.current.currentTime : currentTime;
    setAbLoops((prev) => {
      const existing = prev[currentTrackKey];
      const resetB = existing?.b !== null && existing?.b !== undefined && existing.b <= t;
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
      const valid = t > aVal + 0.3;
      return {
        ...prev,
        [currentTrackKey]: {
          a: aVal,
          b: t,
          enabled: valid,
        },
      };
    });
  };

  const toggleLoopEnabled = () => {
    if (!currentTrackKey || !currentLoop || currentLoop.a === null || currentLoop.b === null) return;
    if (currentLoop.b <= currentLoop.a) return;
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
    if (audioRef.current) {
      audioRef.current.currentTime = currentLoop.a;
    }
    setCurrentTime(currentLoop.a);
    setIsPlaying(true);
  };

  const currentPlayerTrack: CeremonyTrack = ORIGINAL_CEREMONY_TRACKS[0];

  return (
    <div className="min-h-screen bg-[#121212] text-white pb-28">
      <audio ref={audioRef} preload="metadata" playsInline />

      {/* Top Header: Spotify-style Atmospheric EP Hero OR Original Ceremony Hero */}
      {isEpMode ? (
        <header className="relative overflow-hidden bg-gradient-to-b from-[#542820]/70 via-[#1b1a26]/90 to-[#121212]">
          <div className="mx-auto max-w-5xl px-4 pt-6 pb-8 sm:px-6">
            {showBackToHub && (
              <div className="mb-5">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 rounded-full bg-black/40 px-3.5 py-1.5 text-xs font-semibold text-zinc-200 ring-1 ring-white/10 backdrop-blur transition hover:bg-black/60 hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  archy 홈
                </Link>
              </div>
            )}

            <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
              <div className="relative h-44 w-44 shrink-0 overflow-hidden rounded-lg bg-[#242424] shadow-[0_16px_48px_rgba(0,0,0,0.65)] sm:h-48 sm:w-48">
                <img
                  src="/covers/next-ep-cover.jpg"
                  alt={resolvedEpTitle}
                  className="h-full w-full object-cover"
                />
                <a
                  href="/covers/next-ep-cover.jpg"
                  download={`${resolvedEpTitle.replace(/[\\/:*?"<>|]/g, "_")}_cover.jpg`}
                  className="absolute bottom-2.5 right-2.5 rounded-full bg-black/75 p-2 text-zinc-200 backdrop-blur transition hover:bg-[#1DB954] hover:text-black"
                  title="임시 앨범 커버 다운로드"
                >
                  <Download className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-widest text-white/90">
                    EP Workspace
                  </span>
                </div>
                <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                  {resolvedEpTitle}
                </h1>
                <p className="text-xs text-[#b3b3b3] sm:text-sm">
                  {resolvedEpSubtitle}
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (playingAudio?.source === "notion") {
                        setIsPlaying((p) => !p);
                        return;
                      }
                      const firstPlayable = notionTracks.findIndex((t) =>
                        Boolean(getMatchedDownloadedFile(t))
                      );
                      if (firstPlayable >= 0) playTrackByIndex("notion", firstPlayable);
                    }}
                    aria-label={isPlaying ? "일시정지" : "재생"}
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1DB954] text-black shadow-xl transition hover:scale-105 hover:bg-[#1ed760]"
                  >
                    {isPlaying && playingAudio?.source === "notion" ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : (
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    )}
                  </button>
                  <span className="text-xs font-semibold text-zinc-300">
                    EIN · <span className="font-mono">{notionTracks.length}</span> songs
                  </span>
                </div>
              </div>
            </div>
          </div>
        </header>
      ) : (
        <header className="relative overflow-hidden bg-gradient-to-b from-[#3b2a1e]/75 via-[#181818]/90 to-[#121212]">
        <div className="mx-auto max-w-5xl px-6 py-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            {/* Cover Art */}
            <div className="relative h-44 w-44 shrink-0 overflow-hidden rounded-lg border border-zinc-700/80 bg-zinc-900 shadow-2xl">
              <img
                src={`/api/original-ceremony/cover?variant=${coverVariant}`}
                alt="Original Ceremony Cover"
                className="h-full w-full object-cover"
              />
              <div className="absolute bottom-2 right-2 flex gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setCoverVariant((v) =>
                      v === "album" ? "poster" : v === "poster" ? "banner" : "album"
                    )
                  }
                  className="rounded bg-black/75 px-2 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur hover:bg-[#ff5500] hover:text-white"
                  title="커버 이미지 전환"
                >
                  <ImageIcon className="mr-1 inline h-3 w-3" />
                  {coverVariant === "album"
                    ? "앨범커버"
                    : coverVariant === "poster"
                      ? "포스터"
                      : "로고"}
                </button>
                <a
                  href={`/api/original-ceremony/cover?variant=${coverVariant}&download=1`}
                  className="rounded bg-black/75 px-2 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur hover:bg-[#ff5500] hover:text-white"
                  title="커버 이미지 다운로드"
                >
                  <Download className="h-3 w-3" />
                </a>
              </div>
            </div>

            {/* Playlist Title & Meta */}
            <div className="space-y-3">
              {showBackToHub && (
                <div>
                  <Link
                    href="/"
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-900/80 px-3 py-1 text-xs font-medium text-zinc-300 transition hover:border-[#ff5500] hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    archy 메인 허브
                  </Link>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <span className="rounded bg-[#ff5500]/20 px-2 py-0.5 text-[#ff6a1a]">
                  {epTitle ? `archy EP · ${epTitle}` : "einarch · SoundCloud & Archive"}
                </span>
                <span>·</span>
                <span>{ORIGINAL_CEREMONY_TRACKS.length} Ceremony</span>
                <span>·</span>
                <span>{notionTracks.length} Notion</span>
                <span>·</span>
                <span>{formatTime(totalDurationSec)}</span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => togglePlayCeremony(0)}
                  aria-label={isPlaying ? "일시정지" : "전체 재생"}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ff5500] text-white shadow-lg transition hover:bg-[#ff6a1a]"
                >
                  {isPlaying ? (
                    <Pause className="h-5 w-5 fill-current" />
                  ) : (
                    <Play className="ml-0.5 h-5 w-5 fill-current" />
                  )}
                </button>
                <div>
                  <div className="flex items-center gap-2">
                    <h1
                      id={`${uid}-playlist-title`}
                      className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
                    >
                      {epTitle || ORIGINAL_CEREMONY_PLAYLIST.title}
                    </h1>
                    <CopyFieldButton
                      targetId={`${uid}-playlist-title`}
                      label="제목 복사"
                    />
                  </div>
                  <p className="text-sm font-medium text-zinc-400">
                    EIN &amp; 외침 20주년 · {ORIGINAL_CEREMONY_PLAYLIST.subtitle}
                  </p>
                </div>
              </div>

              {/* Tabs + Playlist Kit */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveTab("notion")}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    activeTab === "notion"
                      ? "bg-[#ff5500] text-white"
                      : "border border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:text-white"
                  }`}
                >
                  노션 트랙리스트 &amp; 유튜브 320k ({notionTracks.length}곡)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("ceremony")}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    activeTab === "ceremony"
                      ? "bg-[#ff5500] text-white"
                      : "border border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:text-white"
                  }`}
                >
                  Original Ceremony 본편 ({ORIGINAL_CEREMONY_TRACKS.length}곡)
                </button>
                <button
                  type="button"
                  onClick={() => setShowPlaylistKit((s) => !s)}
                  className="rounded-md border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#ff5500] hover:text-white"
                >
                  {showPlaylistKit ? "설명/태그 닫기" : "플레이리스트 설명/태그"}
                </button>
              </div>
            </div>
          </div>

          {showPlaylistKit && (
            <div className="mt-6 grid gap-4 rounded-xl border border-zinc-800 bg-zinc-900/90 p-4 md:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Playlist Description
                  </span>
                  <CopyFieldButton targetId={`${uid}-pl-desc`} label="설명 복사" />
                </div>
                <pre
                  id={`${uid}-pl-desc`}
                  className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-sans text-xs leading-relaxed text-zinc-300"
                >
                  {ORIGINAL_CEREMONY_PLAYLIST.description}
                </pre>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Playlist Tags
                  </span>
                  <CopyFieldButton targetId={`${uid}-pl-tags`} label="태그 복사" />
                </div>
                <div
                  id={`${uid}-pl-tags`}
                  className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-300"
                >
                  {ORIGINAL_CEREMONY_PLAYLIST.tags}
                </div>
              </div>
            </div>
          )}
        </div>
      </header>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-6 py-8">
        {activeTab === "notion" ? (
          <div className="space-y-5">
            {/* Import & Batch Toolbar */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                  <Link2 className="h-4 w-4 text-[#ff6a1a]" />
                  노션 / 유튜브 링크 추가 &amp; 트랙리스트 편집
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!canExtract}
                    onClick={handleBatchDownloadAll}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#ff5500] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#ff6a1a] disabled:opacity-40 disabled:cursor-not-allowed"
                    title={
                      canExtract
                        ? "유튜브 320k MP3 일괄 추출"
                        : "서버에 yt-dlp/ffmpeg가 없어 추출이 비활성화되었습니다"
                    }
                  >
                    <Youtube className="h-3.5 w-3.5" />
                    {canExtract
                      ? "전체 미다운로드 곡 320k MP3 추출"
                      : "유튜브 추출 (Docker/로컬 전용)"}
                  </button>
                  <button
                    type="button"
                    onClick={addBlankNotionTrack}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#ff5500]"
                  >
                    <Plus className="h-3.5 w-3.5" />곡 추가
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNotionTracks(INITIAL_NOTION_TRACKS);
                      localStorage.removeItem(NOTION_STORAGE_KEY);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-400 hover:text-white"
                    title="초기 6곡으로 되돌리기"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    초기화
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="유튜브 / 노션 페이지 / 오디오(.mp3) 링크 붙여넣기..."
                  className="min-h-[42px] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none sm:text-xs"
                />
                <input
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  placeholder="트랙 제목 (선택)"
                  className="min-h-[42px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none sm:w-44 sm:text-xs"
                />
                <input
                  type="text"
                  value={importArtists}
                  onChange={(e) => setImportArtists(e.target.value)}
                  placeholder="아티스트 (기본 EIN)"
                  className="min-h-[42px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none sm:w-36 sm:text-xs"
                />
                <button
                  type="button"
                  disabled={importing || !importUrl.trim()}
                  onClick={handleImportLink}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-bold text-white hover:border-[#ff5500] hover:bg-[#ff5500] disabled:opacity-40"
                >
                  {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  추가 &amp; 저장
                </button>
              </div>

              {importError && (
                <p className="text-xs text-rose-400">{importError}</p>
              )}
              {ytStatusMsg && (
                <p className="text-xs font-medium text-emerald-400">{ytStatusMsg}</p>
              )}
            </div>

            {/* Editable Notion Tracklist */}
            <div className="space-y-2.5">
              {notionTracks.map((track, idx) => {
                const isOpen = notionOpenIdx === idx;
                const matchedFile = getMatchedDownloadedFile(track);
                const isDownloading = !!downloadingIds[track.id];
                const isThisPlaying =
                  playingAudio?.source === "notion" &&
                  playingAudio.index === idx &&
                  isPlaying;
                const trackUid = `${uid}-n-${track.id}`;
                const scDesc = `${track.title} — ${track.artistsLine}${
                  track.lyrics ? `\n\n${track.lyrics}` : ""
                }`;

                return (
                  <div
                    key={track.id}
                    className={`overflow-hidden rounded-xl border transition-colors ${
                      isOpen
                        ? "border-[#ff5500]/60 bg-zinc-900/90"
                        : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                    }`}
                  >
                    {/* Header Row */}
                    <div className="flex items-center gap-2.5 px-4 py-3.5">
                      <button
                        type="button"
                        disabled={!matchedFile}
                        onClick={() => togglePlayNotion(idx)}
                        aria-label={`${track.title} 재생`}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                          isThisPlaying
                            ? "bg-[#ff5500] text-white"
                            : matchedFile
                              ? "bg-zinc-800 text-zinc-200 hover:bg-[#ff5500] hover:text-white"
                              : "bg-zinc-900 text-zinc-600 cursor-not-allowed"
                        }`}
                        title={
                          matchedFile
                            ? "웹에서 바로 재생"
                            : "먼저 320k MP3 추출을 눌러주세요"
                        }
                      >
                        {isThisPlaying ? (
                          <Pause className="h-4 w-4 fill-current" />
                        ) : (
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        )}
                      </button>

                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setNotionOpenIdx(isOpen ? null : idx)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-zinc-500">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span className="truncate font-semibold text-white">
                              {track.title}
                            </span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                              {track.genre}
                            </span>
                            {matchedFile ? (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                                320k MP3 준비됨
                              </span>
                            ) : (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                                유튜브 미추출
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-zinc-400">
                            {track.artistsLine}
                            {track.lyrics
                              ? ` · "${track.lyrics.split("\n")[0]}"`
                              : " · 메모 없음"}
                          </p>
                        </div>

                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                            isOpen ? "rotate-180 text-[#ff6a1a]" : ""
                          }`}
                        />
                      </button>

                      {/* Reorder + YT Download + File Download */}
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveNotionTrack(idx, -1)}
                          disabled={idx === 0}
                          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                          title="위로 이동"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveNotionTrack(idx, 1)}
                          disabled={idx === notionTracks.length - 1}
                          className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white disabled:opacity-30"
                          title="아래로 이동"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={
                            isDownloading ||
                            (!track.youtubeUrl.trim() && !track.audioUrl?.trim()) ||
                            (!!track.youtubeUrl.trim() && !canExtract && !track.audioUrl?.trim())
                          }
                          onClick={() => handleDownloadYoutubeMp3(track)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 hover:border-[#ff5500] hover:bg-[#ff5500] hover:text-white disabled:opacity-40"
                          title={
                            track.youtubeUrl.trim()
                              ? "유튜브에서 초고음질 320kbps MP3 추출"
                              : "오디오 링크를 320kbps MP3로 저장"
                          }
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : track.youtubeUrl.trim() ? (
                            <Youtube className="h-3.5 w-3.5 text-rose-400" />
                          ) : (
                            <Music className="h-3.5 w-3.5 text-[#ff6a1a]" />
                          )}
                          <span>
                            {matchedFile
                              ? "재저장"
                              : track.youtubeUrl.trim()
                                ? "320k 추출"
                                : "오디오 저장"}
                          </span>
                        </button>

                        {matchedFile && (
                          <a
                            href={`/api/original-ceremony/youtube?file=${encodeURIComponent(
                              matchedFile
                            )}&download=1`}
                            className="rounded-md border border-emerald-700/60 bg-emerald-900/30 p-1.5 text-emerald-300 hover:bg-emerald-700 hover:text-white"
                            title="추출된 320kbps MP3 다운로드"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Inline Dropdown Editor + Copy Kit */}
                    {isOpen && (
                      <div className="space-y-4 border-t border-zinc-800 bg-zinc-950/60 px-4 py-4 sm:px-6">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Track Title
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-title`} />
                            </div>
                            <input
                              id={`${trackUid}-title`}
                              type="text"
                              value={track.title}
                              onChange={(e) =>
                                updateNotionTrack(track.id, { title: e.target.value })
                              }
                              className="w-full bg-transparent text-sm font-semibold text-white focus:outline-none"
                            />
                          </div>

                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Artists
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-artists`} />
                            </div>
                            <input
                              id={`${trackUid}-artists`}
                              type="text"
                              value={track.artistsLine}
                              onChange={(e) =>
                                updateNotionTrack(track.id, {
                                  artistsLine: e.target.value,
                                })
                              }
                              className="w-full bg-transparent text-sm font-semibold text-white focus:outline-none"
                            />
                          </div>

                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Genre
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-genre`} />
                            </div>
                            <input
                              id={`${trackUid}-genre`}
                              type="text"
                              value={track.genre}
                              onChange={(e) =>
                                updateNotionTrack(track.id, { genre: e.target.value })
                              }
                              className="w-full bg-transparent text-sm text-zinc-200 focus:outline-none"
                            />
                          </div>

                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                BPM / Key
                              </span>
                              <button
                                type="button"
                                onClick={() => removeNotionTrack(idx)}
                                className="text-[11px] text-rose-400 hover:text-rose-300 inline-flex items-center gap-0.5"
                              >
                                <Trash2 className="h-3 w-3" /> 삭제
                              </button>
                            </div>
                            <div className="flex gap-2">
                              <input
                                type="number"
                                value={track.bpm}
                                onChange={(e) =>
                                  updateNotionTrack(track.id, {
                                    bpm: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-16 bg-transparent font-mono text-xs text-zinc-200 focus:outline-none"
                              />
                              <input
                                type="text"
                                value={track.musicKey}
                                onChange={(e) =>
                                  updateNotionTrack(track.id, {
                                    musicKey: e.target.value,
                                  })
                                }
                                placeholder="Key"
                                className="w-full bg-transparent font-mono text-xs text-zinc-200 focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        {/* YouTube, Audio File & Notion Links */}
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                            <Youtube className="h-4 w-4 shrink-0 text-rose-400" />
                            <input
                              type="url"
                              value={track.youtubeUrl}
                              onChange={(e) =>
                                updateNotionTrack(track.id, {
                                  youtubeUrl: e.target.value,
                                })
                              }
                              placeholder="유튜브 URL"
                              className="min-w-0 flex-1 bg-transparent text-xs text-zinc-200 focus:outline-none"
                            />
                            {track.youtubeUrl && (
                              <a
                                href={track.youtubeUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-zinc-400 hover:text-white"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>

                          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                            <Music className="h-4 w-4 shrink-0 text-[#ff6a1a]" />
                            <input
                              type="url"
                              value={track.audioUrl ?? ""}
                              onChange={(e) =>
                                updateNotionTrack(track.id, {
                                  audioUrl: e.target.value,
                                })
                              }
                              placeholder="오디오 파일 URL (노션/MP3)"
                              className="min-w-0 flex-1 bg-transparent text-xs text-zinc-200 focus:outline-none"
                            />
                            {track.audioUrl && (
                              <a
                                href={track.audioUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-zinc-400 hover:text-white"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>

                          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                            <Link2 className="h-4 w-4 shrink-0 text-zinc-400" />
                            <input
                              type="url"
                              value={track.notionUrl}
                              onChange={(e) =>
                                updateNotionTrack(track.id, {
                                  notionUrl: e.target.value,
                                })
                              }
                              placeholder="노션 URL"
                              className="min-w-0 flex-1 bg-transparent text-xs text-zinc-400 focus:outline-none"
                            />
                            {track.notionUrl && (
                              <a
                                href={track.notionUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-zinc-400 hover:text-white"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>

                        {/* Editable Lyrics / Memo + Copyable SoundCloud Description */}
                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="space-y-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              메모 / 가사 편집
                            </span>
                            <textarea
                              rows={6}
                              value={track.lyrics}
                              onChange={(e) =>
                                updateNotionTrack(track.id, { lyrics: e.target.value })
                              }
                              placeholder="가사나 작업 메모를 자유롭게 수정하세요..."
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm leading-relaxed text-zinc-200 focus:border-[#ff5500] focus:outline-none"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                                사클 설명란 복붙 미리보기
                              </span>
                              <CopyFieldButton
                                targetId={`${trackUid}-desc`}
                                label="복사"
                              />
                            </div>
                            <pre
                              id={`${trackUid}-desc`}
                              className="h-[154px] overflow-y-auto whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-sans text-sm leading-relaxed text-zinc-300"
                            >
                              {scDesc}
                            </pre>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Original Ceremony 7 Tracks Tab */
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-400">
                Original Ceremony Tracks ({ORIGINAL_CEREMONY_TRACKS.length})
              </h2>
              <span className="text-xs text-zinc-500">
                각 곡을 클릭하면 복붙 정보가 바로 펼쳐집니다
              </span>
            </div>

            <div className="space-y-2.5">
              {ORIGINAL_CEREMONY_TRACKS.map((track, idx) => {
                const isOpen = openIdx === idx;
                const isThisPlaying =
                  playingAudio?.source === "ceremony" &&
                  playingAudio.index === idx &&
                  isPlaying;
                const trackUid = `${uid}-t-${track.slug}`;
                const scDescription = `Original Ceremony — Track ${track.slug}. ${track.title}\nPerformed by ${track.artistsLine}\n\n${track.lyrics}`;

                return (
                  <div
                    key={track.slug}
                    className={`overflow-hidden rounded-xl border transition-colors ${
                      isOpen
                        ? "border-[#ff5500]/60 bg-zinc-900/90"
                        : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center gap-3 px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => togglePlayCeremony(idx)}
                        aria-label={`${track.title} ${
                          isThisPlaying ? "일시정지" : "재생"
                        }`}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${
                          isThisPlaying
                            ? "bg-[#ff5500] text-white"
                            : "bg-zinc-800 text-zinc-300 hover:bg-[#ff5500] hover:text-white"
                        }`}
                      >
                        {isThisPlaying ? (
                          <Pause className="h-4 w-4 fill-current" />
                        ) : (
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        )}
                      </button>

                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenIdx(isOpen ? null : idx)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-zinc-500">
                              {track.slug}
                            </span>
                            <span className="truncate font-semibold text-white">
                              {track.title}
                            </span>
                            <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                              {track.genre}
                            </span>
                          </div>
                          <p className="truncate text-xs text-zinc-400">
                            {track.artistsLine}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          <div className="hidden text-right sm:block">
                            <div className="font-mono text-xs text-zinc-300">
                              {formatTime(track.durationSec)}
                            </div>
                            <div className="font-mono text-[10px] text-zinc-500">
                              {Math.round(track.bpm)} BPM · {track.musicKey}
                            </div>
                          </div>
                          <ChevronDown
                            className={`h-4 w-4 text-zinc-400 transition-transform duration-200 ${
                              isOpen ? "rotate-180 text-[#ff6a1a]" : ""
                            }`}
                          />
                        </div>
                      </button>

                      <a
                        href={`/api/original-ceremony/audio/${track.slug}?download=1`}
                        aria-label={`${track.title} MP3 다운로드`}
                        className="shrink-0 rounded-md border border-zinc-700 bg-zinc-800 p-2 text-zinc-300 hover:border-[#ff5500] hover:text-white"
                        title="MP3 다운로드"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </div>

                    {isOpen && (
                      <div className="space-y-4 border-t border-zinc-800 bg-zinc-950/60 px-4 py-4 sm:px-6">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Track Title
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-title`} />
                            </div>
                            <div
                              id={`${trackUid}-title`}
                              className="text-sm font-semibold text-white"
                            >
                              {track.title}
                            </div>
                          </div>

                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Artists (EIN 선행)
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-artists`} />
                            </div>
                            <div
                              id={`${trackUid}-artists`}
                              className="text-sm font-semibold text-white"
                            >
                              {track.artistsLine}
                            </div>
                          </div>

                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Genre &amp; Spec
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-genre`} />
                            </div>
                            <div
                              id={`${trackUid}-genre`}
                              className="text-sm text-zinc-200"
                            >
                              {track.genre}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                              {track.bpm} BPM · {track.musicKey} ·{" "}
                              {track.lufs !== null
                                ? `${track.lufs} LUFS`
                                : "LUFS -"}
                            </div>
                          </div>

                          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                            <div className="mb-1 flex items-center justify-between">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                                Tags
                              </span>
                              <CopyFieldButton targetId={`${trackUid}-tags`} />
                            </div>
                            <div
                              id={`${trackUid}-tags`}
                              className="text-xs leading-relaxed text-zinc-300"
                            >
                              {track.tags}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                              Description + 가사 (사클 설명란 복붙)
                            </span>
                            <CopyFieldButton
                              targetId={`${trackUid}-desc`}
                              label="전체 설명 + 가사 복사"
                            />
                          </div>
                          <pre
                            id={`${trackUid}-desc`}
                            className="max-h-96 overflow-y-auto whitespace-pre-wrap rounded-xl border border-zinc-800 bg-zinc-950 p-4 font-sans text-sm leading-relaxed text-zinc-200"
                          >
                            {scDescription}
                          </pre>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Sticky Audio Player Bar + A-B Loop */}
      <footer className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#000000]/95 px-3 py-2.5 backdrop-blur-lg sm:px-6 sm:py-3">
        <div className="mx-auto max-w-5xl space-y-2">
          {/* A-B Loop Controls Bar (for recording & practice) */}
          {playingAudio && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={setLoopA}
                  className={`rounded-full px-2.5 py-1 font-bold transition ${
                    currentLoop?.a !== null && currentLoop?.a !== undefined
                      ? "bg-white/15 text-[#1DB954]"
                      : "bg-white/10 text-zinc-300 hover:bg-white/20"
                  }`}
                >
                  {currentLoop?.a !== null && currentLoop?.a !== undefined
                    ? `A ${formatTime(currentLoop.a)}`
                    : "A 시작 지정"}
                </button>
                <button
                  type="button"
                  onClick={setLoopB}
                  className={`rounded-full px-2.5 py-1 font-bold transition ${
                    currentLoop?.b !== null && currentLoop?.b !== undefined
                      ? "bg-white/15 text-[#1DB954]"
                      : "bg-white/10 text-zinc-300 hover:bg-white/20"
                  }`}
                >
                  {currentLoop?.b !== null && currentLoop?.b !== undefined
                    ? `B ${formatTime(currentLoop.b)}`
                    : "B 끝 지정"}
                </button>
                {currentLoop?.a !== null &&
                  currentLoop?.a !== undefined &&
                  currentLoop?.b !== null &&
                  currentLoop?.b !== undefined &&
                  currentLoop.b > currentLoop.a && (
                    <button
                      type="button"
                      onClick={toggleLoopEnabled}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-bold transition ${
                        currentLoop.enabled
                          ? "bg-[#1DB954] text-black"
                          : "bg-white/10 text-zinc-300 hover:bg-white/20"
                      }`}
                    >
                      <Repeat className="h-3 w-3" />
                      {currentLoop.enabled ? "구간 반복 ON" : "구간 반복 OFF"}
                    </button>
                  )}
                {currentLoop?.a !== null && currentLoop?.a !== undefined && (
                  <button
                    type="button"
                    onClick={jumpToLoopA}
                    className="rounded-full bg-white/10 px-2.5 py-1 font-semibold text-zinc-200 hover:bg-white/20"
                  >
                    A로 이동
                  </button>
                )}
                {currentLoop && (
                  <button
                    type="button"
                    onClick={clearLoop}
                    aria-label="구간 해제"
                    className="rounded-full p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                    title="구간 반복 해제"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <span className="hidden text-[10px] text-[#727272] sm:inline">
                곡별 구간 설정 자동 저장
              </span>
            </div>
          )}

          <div className="flex items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={playPrevTrack}
                aria-label="이전 곡"
                className="p-2 text-[#b3b3b3] hover:text-white"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (playingAudio) {
                    setIsPlaying((p) => !p);
                  } else {
                    playNextTrack();
                  }
                }}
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
                onClick={playNextTrack}
                aria-label="다음 곡"
                className="p-2 text-[#b3b3b3] hover:text-white"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="truncate font-semibold text-white">
                  {playingAudio
                    ? `${playingAudio.title} — ${playingAudio.artistsLine}`
                    : `${currentPlayerTrack.slug}. ${currentPlayerTrack.title} — ${currentPlayerTrack.artistsLine}`}
                </span>
                <span className="shrink-0 font-mono text-[#b3b3b3]">
                  {formatTime(currentTime)} /{" "}
                  {formatTime(
                    duration || playingAudio?.fallbackDur || currentPlayerTrack.durationSec
                  )}
                </span>
              </div>
              <div className="relative flex items-center">
                {currentLoop?.a !== null &&
                  currentLoop?.a !== undefined &&
                  currentLoop?.b !== null &&
                  currentLoop?.b !== undefined &&
                  (duration || playingAudio?.fallbackDur || 0) > 0 && (
                    <div
                      className="pointer-events-none absolute h-1 rounded-full bg-[#1DB954]/50"
                      style={{
                        left: `${Math.min(
                          100,
                          (currentLoop.a / (duration || playingAudio?.fallbackDur || 1)) * 100
                        )}%`,
                        width: `${Math.max(
                          0,
                          Math.min(
                            100,
                            ((currentLoop.b - currentLoop.a) /
                              (duration || playingAudio?.fallbackDur || 1)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  )}
                <input
                  type="range"
                  min={0}
                  max={
                    duration || playingAudio?.fallbackDur || currentPlayerTrack.durationSec
                  }
                  value={currentTime}
                  onChange={handleSeek}
                  aria-label="재생 위치"
                  className="relative z-10 h-1.5 w-full cursor-pointer accent-[#1DB954]"
                />
              </div>
            </div>

            <Volume2 className="hidden h-4 w-4 shrink-0 text-[#b3b3b3] sm:block" />
          </div>
        </div>
      </footer>
    </div>
  );
}
