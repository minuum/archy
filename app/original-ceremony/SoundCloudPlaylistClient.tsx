"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  HardDriveDownload,
  Image as ImageIcon,
  Layers,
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
  Star,
  Trash2,
  Upload,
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
  type TrackVersion,
} from "@/lib/notionTracksData";
import { analyzeAudioInBrowser } from "@/lib/browserAudioAnalyzer";
import { CopyFieldButton } from "./CopyFieldButton";
import {
  useGlobalPlayer,
  type GlobalTrackItem,
} from "@/components/GlobalPlayerProvider";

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

function formatNowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function expandMentionTokens(text: string, trackSec: number): string {
  let out = text;
  if (/@now\b/i.test(out)) {
    out = out.replace(/@now\b/gi, formatNowStamp());
  }
  if (/@pos\b/i.test(out)) {
    out = out.replace(/@pos\b/gi, `[${formatTime(trackSec)}]`);
  }
  return out;
}

async function safeReadJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(`서버 응답이 비어 있습니다 (HTTP ${res.status})`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`서버 응답 파싱 오류 (HTTP ${res.status})`);
  }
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const versionFileInputRef = useRef<HTMLInputElement | null>(null);
  const versionTargetTrackIdRef = useRef<string | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const draggingHandleRef = useRef<"a" | "b" | null>(null);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const {
    playingAudio,
    isPlaying,
    setIsPlaying,
    currentTime,
    duration,
    playbackRate,
    setPlaybackRate,
    abLoops,
    setAbLoops,
    currentLoop,
    showExpandedPlayer,
    setShowExpandedPlayer,
    playTrack,
    togglePlayTrack,
    playNext: playNextTrack,
    playPrev: playPrevTrack,
    seekTo,
    setLoopA,
    setLoopB,
    toggleLoopEnabled,
    clearLoop,
    jumpToLoopA,
    nudgeLoopPoint,
    registerExpandedRenderer,
  } = useGlobalPlayer();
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
  const [coverVariant, setCoverVariant] = useState<"album" | "poster" | "banner">("album");
  const [showPlaylistKit, setShowPlaylistKit] = useState(false);

  // Notion editable tracklist state
  const [notionTracks, setNotionTracks] = useState<NotionTrackItem[]>(
    seedDefaultTracks ? INITIAL_NOTION_TRACKS : []
  );
  const [notionOpenIdx, setNotionOpenIdx] = useState<number | null>(0);
  const [downloadedFiles, setDownloadedFiles] = useState<string[]>([]);
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  const [analyzingIds, setAnalyzingIds] = useState<Record<string, boolean>>({});
  const [offlineCachedSrcs, setOfflineCachedSrcs] = useState<Record<string, boolean>>({});
  const [offlineBusySrcs, setOfflineBusySrcs] = useState<Record<string, boolean>>({});
  const [ytStatusMsg, setYtStatusMsg] = useState<string | null>(null);
  const [canExtract, setCanExtract] = useState(true);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [ceremonyNotes, setCeremonyNotes] = useState<Record<string, string>>({});
  const [cloudSyncStatus, setCloudSyncStatus] = useState<"idle" | "syncing" | "synced">("idle");
  const hasHydratedCloudRef = useRef(false);
  const waveformCacheRef = useRef<Map<string, number[]>>(new Map());
  const epSyncKey = epId || "next-ep";

  useEffect(() => {
    registerExpandedRenderer(() => null);
    return () => registerExpandedRenderer(null);
  }, [registerExpandedRenderer]);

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
          const initialFileById = new Map(
            INITIAL_NOTION_TRACKS.map((t) => [t.id, t.downloadedFile])
          );
          setNotionTracks(
            parsed.map((t) =>
              t.downloadedFile
                ? t
                : { ...t, downloadedFile: initialFileById.get(t.id) }
            )
          );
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
      const savedNotes = localStorage.getItem("archy_ceremony_notes_v1");
      if (savedNotes) {
        const parsedNotes = JSON.parse(savedNotes) as Record<string, string>;
        if (parsedNotes && typeof parsedNotes === "object") {
          setCeremonyNotes(parsedNotes);
        }
      }
    } catch {
      // ignore
    }

    // Scan already-cached offline audio files
    if (typeof window !== "undefined" && "caches" in window) {
      caches
        .open("archy-offline-audio-v1")
        .then((cache) => cache.keys())
        .then((reqs) => {
          const map: Record<string, boolean> = {};
          for (const req of reqs) {
            const u = new URL(req.url);
            map[`${u.pathname}${u.search}`] = true;
          }
          setOfflineCachedSrcs(map);
        })
        .catch(() => {});
    }

    fetch("/api/original-ceremony/youtube")
      .then((r) => r.json())
      .then((d: { files?: string[]; canExtract?: boolean }) => {
        if (Array.isArray(d.files)) setDownloadedFiles(d.files);
        if (typeof d.canExtract === "boolean") setCanExtract(d.canExtract);
      })
      .catch(() => {});

    // Hydrate from Firebase Cloud Sync so PC & Mobile always share the exact same lyrics & tracks
    const pullFromCloud = () => {
      fetch("/api/original-ceremony/sync", { cache: "no-store" })
        .then((r) => r.json())
        .then(
          (d: {
            ok?: boolean;
            state?: {
              eps?: Array<{ id: string; title?: string; subtitle?: string }>;
              epTracks?: Record<string, NotionTrackItem[]>;
              abLoops?: Record<string, AbLoopSetting>;
              ceremonyNotes?: Record<string, string>;
            } | null;
          }) => {
            const st = d.state;
            const cloudTracks = st?.epTracks?.[epSyncKey];

            if (st && Array.isArray(cloudTracks) && (cloudTracks.length > 0 || !seedDefaultTracks)) {
              if (Array.isArray(st.eps)) {
                try {
                  localStorage.setItem("archy_eps_v1", JSON.stringify(st.eps));
                } catch {}
                if (epId) {
                  const found = st.eps.find((e) => e.id === epId);
                  if (found?.title) setResolvedEpTitle(found.title);
                  if (found?.subtitle) setResolvedEpSubtitle(found.subtitle);
                }
              }
              const initialFileById = new Map(
                INITIAL_NOTION_TRACKS.map((t) => [t.id, t.downloadedFile])
              );
              let localExisting: NotionTrackItem[] = [];
              try {
                const rawLocal = localStorage.getItem(storageKey);
                if (rawLocal) {
                  localExisting = JSON.parse(rawLocal) as NotionTrackItem[];
                  localStorage.setItem(`${storageKey}_backup`, rawLocal);
                }
              } catch {}
              const localById = new Map(localExisting.map((t) => [t.id, t]));
              let preferredVersions: Record<string, string> = {};
              try {
                const prefRaw = localStorage.getItem("archy_preferred_versions_v1");
                if (prefRaw) preferredVersions = JSON.parse(prefRaw) as Record<string, string>;
              } catch {}
              const DEFAULT_KARMA_LYRICS = "What Else\nWhat Else\nWhat Else\nWhat Else";

              const normalized = cloudTracks.map((t) => {
                const localMatch = localById.get(t.id);
                const cloudIsDefault =
                  !t.lyrics?.trim() || t.lyrics.trim() === DEFAULT_KARMA_LYRICS;
                const localHasCustom =
                  localMatch?.lyrics?.trim() &&
                  localMatch.lyrics.trim() !== DEFAULT_KARMA_LYRICS;

                const wantedVerId =
                  preferredVersions[t.id] || localMatch?.activeVersionId;
                const matchedVer =
                  wantedVerId && Array.isArray(t.versions)
                    ? t.versions.find((v) => v.id === wantedVerId)
                    : undefined;

                return {
                  ...t,
                  downloadedFile:
                    matchedVer?.downloadedFile ||
                    t.downloadedFile ||
                    initialFileById.get(t.id),
                  activeVersionId: matchedVer ? matchedVer.id : t.activeVersionId,
                  youtubeUrl: matchedVer ? (matchedVer.youtubeUrl ?? t.youtubeUrl) : t.youtubeUrl,
                  audioUrl: matchedVer ? (matchedVer.audioUrl ?? t.audioUrl) : t.audioUrl,
                  bpm: matchedVer ? matchedVer.bpm : t.bpm,
                  musicKey: matchedVer ? matchedVer.musicKey : t.musicKey,
                  lyrics: matchedVer
                    ? matchedVer.lyrics
                    : cloudIsDefault && localHasCustom
                      ? localMatch!.lyrics
                      : t.lyrics,
                };
              });
              setNotionTracks(normalized);
              try {
                localStorage.setItem(storageKey, JSON.stringify(normalized));
              } catch {}

              if (st.abLoops && typeof st.abLoops === "object") {
                setAbLoops(st.abLoops);
                try {
                  localStorage.setItem(AB_LOOP_STORAGE_KEY, JSON.stringify(st.abLoops));
                } catch {}
              }
              if (st.ceremonyNotes && typeof st.ceremonyNotes === "object") {
                setCeremonyNotes(st.ceremonyNotes);
                try {
                  localStorage.setItem(
                    "archy_ceremony_notes_v1",
                    JSON.stringify(st.ceremonyNotes)
                  );
                } catch {}
              }
              setCloudSyncStatus("synced");
            } else {
              // Cloud doesn't have this EP yet — automatically seed cloud from this device's localStorage
              let localTracks = seedDefaultTracks ? INITIAL_NOTION_TRACKS : [];
              try {
                const raw = localStorage.getItem(storageKey);
                if (raw) {
                  const parsed = JSON.parse(raw) as NotionTrackItem[];
                  if (Array.isArray(parsed) && parsed.length > 0) localTracks = parsed;
                }
              } catch {}
              let localLoops: Record<string, AbLoopSetting> = {};
              try {
                const rawLoops = localStorage.getItem(AB_LOOP_STORAGE_KEY);
                if (rawLoops) localLoops = JSON.parse(rawLoops) as Record<string, AbLoopSetting>;
              } catch {}
              let localNotes: Record<string, string> = {};
              try {
                const rawNotes = localStorage.getItem("archy_ceremony_notes_v1");
                if (rawNotes) localNotes = JSON.parse(rawNotes) as Record<string, string>;
              } catch {}

              void fetch("/api/original-ceremony/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  epTracks: { [epSyncKey]: localTracks },
                  abLoops: localLoops,
                  ceremonyNotes: localNotes,
                }),
              })
                .then((r) => {
                  if (r.ok) setCloudSyncStatus("synced");
                })
                .catch(() => {});
            }
            hasHydratedCloudRef.current = true;
          }
        )
        .catch(() => {
          hasHydratedCloudRef.current = true;
        });
    };

    pullFromCloud();
    const onVisible = () => {
      if (document.visibilityState === "visible") pullFromCloud();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [storageKey, seedDefaultTracks, epId, epSyncKey]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(notionTracks));
    } catch {
      // ignore quota
    }
  }, [notionTracks, storageKey]);

  useEffect(() => {
    if (!hasHydratedCloudRef.current) return;
    setCloudSyncStatus("syncing");
    const timer = setTimeout(() => {
      void fetch("/api/original-ceremony/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          epTracks: { [epSyncKey]: notionTracks },
          abLoops,
          ceremonyNotes,
        }),
      })
        .then((r) => {
          if (r.ok) setCloudSyncStatus("synced");
        })
        .catch(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [notionTracks, abLoops, ceremonyNotes, epSyncKey]);

  const currentTrackKey = playingAudio
    ? `${playingAudio.source}:${playingAudio.src}`
    : "";

  const buildNotionQueue = (tracksOverride?: NotionTrackItem[]): GlobalTrackItem[] =>
    (tracksOverride ?? notionTracks)
      .map((t, idx) => {
        const file = getMatchedDownloadedFile(t);
        if (!file) return null;
        return {
          source: "notion" as const,
          index: idx,
          title: t.title,
          artistsLine: t.artistsLine,
          src: `/api/original-ceremony/youtube?file=${encodeURIComponent(file)}`,
          fallbackDur: 180,
          coverSrc: "/covers/next-ep-cover.jpg",
          albumTitle: isEpMode ? resolvedEpTitle : ORIGINAL_CEREMONY_PLAYLIST.title,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

  const buildCeremonyQueue = (): GlobalTrackItem[] =>
    ORIGINAL_CEREMONY_TRACKS.map((t, idx) => ({
      source: "ceremony" as const,
      index: idx,
      title: t.title,
      artistsLine: t.artistsLine,
      src: `/api/original-ceremony/audio/${t.slug}`,
      fallbackDur: t.durationSec,
      coverSrc: "/api/original-ceremony/cover?variant=album",
      albumTitle: ORIGINAL_CEREMONY_PLAYLIST.title,
    }));

  const playTrackByIndex = (source: "notion" | "ceremony", idx: number) => {
    if (source === "notion") {
      const q = buildNotionQueue();
      const item = q.find((x) => x.index === idx);
      if (!item) return;
      setNotionOpenIdx(idx);
      playTrack(item, q);
    } else {
      const q = buildCeremonyQueue();
      const item = q[idx];
      if (!item) return;
      setOpenIdx(idx);
      playTrack(item, q);
    }
  };

  // Decode real audio waveform peaks for the expanded practice/recording studio
  useEffect(() => {
    if (!showExpandedPlayer || !playingAudio?.src) return;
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
        const channel = audioBuf.getChannelData(0);
        const bars = 72;
        const blockSize = Math.max(1, Math.floor(channel.length / bars));
        const peaks: number[] = [];
        for (let i = 0; i < bars; i++) {
          let max = 0;
          const start = i * blockSize;
          const step = Math.max(1, Math.floor(blockSize / 64));
          for (let j = 0; j < blockSize; j += step) {
            const v = Math.abs(channel[start + j] || 0);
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
        // Fallback flat-ish aesthetic waveform if decode fails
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

  const togglePlayCeremony = (idx: number) => {
    const q = buildCeremonyQueue();
    const item = q[idx];
    if (!item) return;
    togglePlayTrack(item, q);
  };

  const getMatchedDownloadedFile = (track: NotionTrackItem): string | undefined => {
    const safeTitle = track.title.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim();
    const matched = downloadedFiles.find((f) => f === `${safeTitle}.mp3`);
    if (matched) return matched;
    if (track.downloadedFile) {
      if (downloadedFiles.length === 0 || downloadedFiles.includes(track.downloadedFile)) {
        return track.downloadedFile;
      }
      return track.downloadedFile;
    }
    return undefined;
  };

  const togglePlayNotion = (idx: number) => {
    const q = buildNotionQueue();
    const item = q.find((x) => x.index === idx);
    if (!item) return;
    togglePlayTrack(item, q);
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
      const data = await safeReadJson<{
        ok?: boolean;
        filename?: string;
        error?: string;
      }>(res);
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
      void handleAnalyzeNotionTrack(track, data.filename);
    } catch (err) {
      setYtStatusMsg(
        `오류 (${track.title}): ${err instanceof Error ? err.message : "추출 실패"}`
      );
    } finally {
      setDownloadingIds((prev) => ({ ...prev, [track.id]: false }));
    }
  };

  const handleAnalyzeNotionTrack = async (
    track: NotionTrackItem,
    fileOverride?: string,
    force = false
  ) => {
    const file = fileOverride || getMatchedDownloadedFile(track);
    if (!file) return;
    setAnalyzingIds((prev) => ({ ...prev, [track.id]: true }));
    setYtStatusMsg(`"${track.title}" 브라우저 WASM 키 / BPM 분석 중...`);
    try {
      let data: {
        musicKey?: string;
        camelot?: string;
        altKey?: string;
        bpm?: number;
        confidence?: number;
        engine?: string;
      };

      try {
        const audioUrl = `/api/original-ceremony/youtube?file=${encodeURIComponent(file)}`;
        data = await analyzeAudioInBrowser(audioUrl);
      } catch {
        // Fallback to server-side Essentia analyzer if browser Web Audio / WASM fails
        const res = await fetch("/api/original-ceremony/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file, force }),
        });
        const serverData = await safeReadJson<{
          ok?: boolean;
          musicKey?: string;
          camelot?: string;
          altKey?: string;
          bpm?: number;
          confidence?: number;
          error?: string;
        }>(res);
        if (!res.ok || !serverData.ok) {
          throw new Error(serverData.error || "분석 실패");
        }
        data = { ...serverData, engine: "server" };
      }

      const formattedKey =
        data.musicKey && data.camelot && data.camelot !== "-"
          ? `${data.musicKey} (${data.camelot})`
          : data.musicKey || track.musicKey;
      setNotionTracks((prev) =>
        prev.map((item) =>
          item.id === track.id
            ? {
                ...item,
                musicKey: formattedKey,
                altKey: data.altKey || item.altKey,
                bpm: data.bpm || item.bpm,
              }
            : item
        )
      );
      setYtStatusMsg(
        `"${track.title}" 분석 완료 → ${formattedKey}${data.altKey ? ` (Alt: ${data.altKey})` : ""} · ${data.bpm} BPM (신뢰도 ${data.confidence ?? 0}%${data.engine === "browser-wasm" ? " · Tunebat식 WASM" : ""})`
      );
    } catch (err) {
      setYtStatusMsg(
        `분석 오류 (${track.title}): ${err instanceof Error ? err.message : "실패"}`
      );
    } finally {
      setAnalyzingIds((prev) => ({ ...prev, [track.id]: false }));
    }
  };

  const handleUploadAudioFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validFiles = Array.from(files).filter(
      (f) =>
        f.type.startsWith("audio/") ||
        /\.(mp3|wav|m4a|aac|flac|ogg|webm|opus)$/i.test(f.name)
    );
    if (validFiles.length === 0) {
      setImportError("MP3, WAV, M4A 등 오디오 파일만 추가할 수 있습니다.");
      return;
    }
    setUploadingFiles(true);
    setImportError(null);

    try {
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        const customTitle =
          validFiles.length === 1 && importTitle.trim() ? importTitle.trim() : "";
        const displayTitle =
          customTitle || file.name.replace(/\.[^.]+$/, "") || `Track ${notionTracks.length + i + 1}`;
        setYtStatusMsg(`"${displayTitle}" 업로드 & 320kbps MP3 변환 중...`);

        const fd = new FormData();
        fd.append("file", file);
        if (customTitle) fd.append("title", customTitle);

        const res = await fetch("/api/original-ceremony/upload", {
          method: "POST",
          body: fd,
        });
        const data = await safeReadJson<{
          ok?: boolean;
          filename?: string;
          title?: string;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok || !data.filename) {
          throw new Error(data.error || "업로드 실패");
        }

        const newTrack: NotionTrackItem = {
          id: `upload-${Date.now()}-${i}`,
          slug: `n${String(notionTracks.length + i + 1).padStart(2, "0")}`,
          title: data.title || displayTitle,
          artistsLine: importArtists.trim() || "EIN",
          genre: "Hip-Hop / Type Beat",
          bpm: 120,
          musicKey: "-",
          youtubeUrl: "",
          audioUrl: "",
          notionUrl: "",
          lyrics: "",
          downloadedFile: data.filename,
        };

        setDownloadedFiles((prev) =>
          prev.includes(data.filename!) ? prev : [...prev, data.filename!]
        );
        setNotionTracks((prev) => [...prev, newTrack]);
        setNotionOpenIdx(notionTracks.length + i);
        setYtStatusMsg(`"${newTrack.title}" 업로드 완료! 키/BPM 분석 중...`);
        void handleAnalyzeNotionTrack(newTrack, data.filename);
      }
      setImportTitle("");
      setImportArtists("");
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "파일 업로드 실패");
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleOfflineSave = async (src: string, title: string) => {
    if (typeof window === "undefined" || !("caches" in window)) {
      setYtStatusMsg("이 브라우저에서는 오프라인 저장(Cache API)을 지원하지 않습니다.");
      return;
    }
    const absUrl = new URL(src, window.location.origin).href;
    setOfflineBusySrcs((prev) => ({ ...prev, [src]: true }));
    try {
      const cache = await caches.open("archy-offline-audio-v1");
      if (offlineCachedSrcs[src]) {
        await cache.delete(absUrl);
        setOfflineCachedSrcs((prev) => {
          const next = { ...prev };
          delete next[src];
          return next;
        });
        setYtStatusMsg(`"${title}" 오프라인 캐시 삭제됨`);
      } else {
        setYtStatusMsg(`"${title}" 오프라인 음원 저장 중...`);
        const res = await fetch(absUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await cache.put(absUrl, res);
        setOfflineCachedSrcs((prev) => ({ ...prev, [src]: true }));
        setYtStatusMsg(`"${title}" 오프라인 저장 완료! (비행기 모드에서도 재생 가능)`);
      }
    } catch (err) {
      setYtStatusMsg(
        `오프라인 저장 오류 (${title}): ${err instanceof Error ? err.message : "실패"}`
      );
    } finally {
      setOfflineBusySrcs((prev) => ({ ...prev, [src]: false }));
    }
  };

  const handleBatchOfflineSaveAll = async () => {
    if (typeof window === "undefined" || !("caches" in window)) return;
    for (const track of notionTracks) {
      const file = getMatchedDownloadedFile(track);
      if (!file) continue;
      const src = `/api/original-ceremony/youtube?file=${encodeURIComponent(file)}`;
      if (!offlineCachedSrcs[src]) {
        await toggleOfflineSave(src, track.title);
      }
    }
  };

  const handleBatchAnalyzeAll = async () => {
    const targets = notionTracks.filter((track) => {
      const file = getMatchedDownloadedFile(track);
      if (!file) return false;
      const hasKey = Boolean(track.musicKey && track.musicKey.trim() !== "-" && track.musicKey.trim() !== "");
      const hasBpm = Boolean(track.bpm && track.bpm > 0);
      return !(hasKey && hasBpm);
    });
    if (targets.length === 0) {
      setYtStatusMsg("모든 곡의 키 / BPM이 이미 저장되어 있습니다. (재측정은 각 곡의 키/BPM 버튼을 눌러주세요)");
      return;
    }
    for (const track of targets) {
      const file = getMatchedDownloadedFile(track);
      if (file) {
        await handleAnalyzeNotionTrack(track, file, false);
      }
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

  const getEnsureVersions = (t: NotionTrackItem): { versions: TrackVersion[]; activeId: string } => {
    if (t.versions && t.versions.length > 0) {
      return {
        versions: t.versions,
        activeId: t.activeVersionId || t.versions[0].id,
      };
    }
    const v1: TrackVersion = {
      id: `v1-${t.id}`,
      label: "v1 · 메인",
      downloadedFile: t.downloadedFile,
      youtubeUrl: t.youtubeUrl,
      audioUrl: t.audioUrl,
      lyrics: t.lyrics,
      bpm: t.bpm,
      musicKey: t.musicKey,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    return { versions: [v1], activeId: v1.id };
  };

  const updateNotionTrack = (id: string, patch: Partial<NotionTrackItem>) => {
    setNotionTracks((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const next: NotionTrackItem = { ...t, ...patch };
        if (next.versions && next.versions.length > 0) {
          const activeId = next.activeVersionId || next.versions[0].id;
          next.versions = next.versions.map((v) =>
            v.id === activeId
              ? {
                  ...v,
                  downloadedFile:
                    patch.downloadedFile !== undefined
                      ? patch.downloadedFile
                      : v.downloadedFile,
                  youtubeUrl:
                    patch.youtubeUrl !== undefined ? patch.youtubeUrl : v.youtubeUrl,
                  audioUrl:
                    patch.audioUrl !== undefined ? patch.audioUrl : v.audioUrl,
                  lyrics: patch.lyrics !== undefined ? patch.lyrics : v.lyrics,
                  bpm: patch.bpm !== undefined ? patch.bpm : v.bpm,
                  musicKey:
                    patch.musicKey !== undefined ? patch.musicKey : v.musicKey,
                }
              : v
          );
        }
        return next;
      })
    );
  };

  const selectTrackVersion = (trackId: string, versionId: string) => {
    const trackIdx = notionTracks.findIndex((t) => t.id === trackId);
    if (trackIdx < 0) return;
    const track = notionTracks[trackIdx];
    const { versions } = getEnsureVersions(track);
    const targetVer = versions.find((v) => v.id === versionId);
    if (!targetVer) return;

    try {
      const prefRaw = localStorage.getItem("archy_preferred_versions_v1");
      const pref = prefRaw ? (JSON.parse(prefRaw) as Record<string, string>) : {};
      pref[trackId] = targetVer.id;
      localStorage.setItem("archy_preferred_versions_v1", JSON.stringify(pref));
    } catch {}

    const nextTracks = notionTracks.map((t) => {
      if (t.id !== trackId) return t;
      return {
        ...t,
        versions,
        activeVersionId: targetVer.id,
        downloadedFile: targetVer.downloadedFile,
        youtubeUrl: targetVer.youtubeUrl ?? "",
        audioUrl: targetVer.audioUrl ?? "",
        lyrics: targetVer.lyrics,
        bpm: targetVer.bpm,
        musicKey: targetVer.musicKey,
      };
    });
    setNotionTracks(nextTracks);

    if (
      playingAudio?.source === "notion" &&
      playingAudio.index === trackIdx &&
      targetVer.downloadedFile
    ) {
      const q = buildNotionQueue(nextTracks);
      playTrack(
        {
          source: "notion",
          index: trackIdx,
          title: track.title,
          artistsLine: track.artistsLine,
          src: `/api/original-ceremony/youtube?file=${encodeURIComponent(
            targetVer.downloadedFile
          )}`,
          fallbackDur: 180,
          coverSrc: "/covers/next-ep-cover.jpg",
          albumTitle: isEpMode ? resolvedEpTitle : ORIGINAL_CEREMONY_PLAYLIST.title,
        },
        q
      );
    }
    setYtStatusMsg(`"${track.title}" 메인 버전 → [${targetVer.label}] 전환됨`);
  };

  const duplicateAsNewVersion = (trackId: string) => {
    const track = notionTracks.find((t) => t.id === trackId);
    if (!track) return;
    const { versions } = getEnsureVersions(track);
    const nextIdx = versions.length + 1;
    const newVer: TrackVersion = {
      id: `v${nextIdx}-${Date.now()}`,
      label: `v${nextIdx} · 수정`,
      downloadedFile: track.downloadedFile,
      youtubeUrl: track.youtubeUrl,
      audioUrl: track.audioUrl,
      lyrics: track.lyrics,
      bpm: track.bpm,
      musicKey: track.musicKey,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    const nextVersions = [...versions, newVer];
    setNotionTracks((prev) =>
      prev.map((t) =>
        t.id === trackId
          ? { ...t, versions: nextVersions, activeVersionId: newVer.id }
          : t
      )
    );
    setYtStatusMsg(`"${track.title}" 새 버전 [${newVer.label}] 생성됨`);
  };

  const renameTrackVersion = (trackId: string, versionId: string, label: string) => {
    setNotionTracks((prev) =>
      prev.map((t) => {
        if (t.id !== trackId) return t;
        const { versions, activeId } = getEnsureVersions(t);
        return {
          ...t,
          activeVersionId: activeId,
          versions: versions.map((v) => (v.id === versionId ? { ...v, label } : v)),
        };
      })
    );
  };

  const deleteTrackVersion = (trackId: string, versionId: string) => {
    const trackIdx = notionTracks.findIndex((t) => t.id === trackId);
    if (trackIdx < 0) return;
    const track = notionTracks[trackIdx];
    const { versions, activeId } = getEnsureVersions(track);
    if (versions.length <= 1) return;
    const remaining = versions.filter((v) => v.id !== versionId);
    const nextActive =
      activeId === versionId
        ? remaining[remaining.length - 1]
        : remaining.find((v) => v.id === activeId) || remaining[0];

    setNotionTracks((prev) =>
      prev.map((t) =>
        t.id === trackId
          ? {
              ...t,
              versions: remaining,
              activeVersionId: nextActive.id,
              downloadedFile: nextActive.downloadedFile,
              youtubeUrl: nextActive.youtubeUrl ?? "",
              audioUrl: nextActive.audioUrl ?? "",
              lyrics: nextActive.lyrics,
              bpm: nextActive.bpm,
              musicKey: nextActive.musicKey,
            }
          : t
      )
    );
  };

  const handleUploadNewTrackVersionFile = async (files: FileList | null) => {
    const trackId = versionTargetTrackIdRef.current;
    if (!files || files.length === 0 || !trackId) return;
    const file = files[0];
    const trackIdx = notionTracks.findIndex((t) => t.id === trackId);
    if (trackIdx < 0) return;
    const track = notionTracks[trackIdx];
    const { versions } = getEnsureVersions(track);
    const nextIdx = versions.length + 1;
    const verLabel = `v${nextIdx} · ${file.name.replace(/\.[^.]+$/, "").slice(0, 18)}`;

    setUploadingFiles(true);
    setYtStatusMsg(`"${track.title}" [${verLabel}] 업로드 & 320k 변환 중...`);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("title", `${track.title}_v${nextIdx}_${Date.now().toString().slice(-4)}`);

      const res = await fetch("/api/original-ceremony/upload", {
        method: "POST",
        body: fd,
      });
      const data = await safeReadJson<{
        ok?: boolean;
        filename?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok || !data.filename) {
        throw new Error(data.error || "버전 업로드 실패");
      }

      let musicKey = track.musicKey;
      let bpm = track.bpm;
      try {
        const anRes = await fetch("/api/original-ceremony/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: data.filename }),
        });
        const anData = await safeReadJson<{
          ok?: boolean;
          musicKey?: string;
          camelot?: string;
          bpm?: number;
        }>(anRes);
        if (anRes.ok && anData.ok) {
          musicKey =
            anData.musicKey && anData.camelot && anData.camelot !== "-"
              ? `${anData.musicKey} (${anData.camelot})`
              : anData.musicKey || musicKey;
          if (anData.bpm) bpm = anData.bpm;
        }
      } catch {
        // ignore analysis error
      }

      const newVer: TrackVersion = {
        id: `v${nextIdx}-${Date.now()}`,
        label: verLabel,
        downloadedFile: data.filename,
        youtubeUrl: "",
        audioUrl: "",
        lyrics: track.lyrics,
        bpm,
        musicKey,
        createdAt: new Date().toISOString().slice(0, 10),
      };

      setDownloadedFiles((prev) =>
        prev.includes(data.filename!) ? prev : [...prev, data.filename!]
      );
      setNotionTracks((prev) =>
        prev.map((t) =>
          t.id === trackId
            ? {
                ...t,
                versions: [...versions, newVer],
                activeVersionId: newVer.id,
                downloadedFile: newVer.downloadedFile,
                lyrics: newVer.lyrics,
                bpm: newVer.bpm,
                musicKey: newVer.musicKey,
              }
            : t
        )
      );

      if (playingAudio?.source === "notion" && playingAudio.index === trackIdx) {
        const q = buildNotionQueue();
        playTrack(
          {
            source: "notion",
            index: trackIdx,
            title: track.title,
            artistsLine: track.artistsLine,
            src: `/api/original-ceremony/youtube?file=${encodeURIComponent(
              data.filename
            )}`,
            fallbackDur: 180,
            coverSrc: "/covers/next-ep-cover.jpg",
            albumTitle: isEpMode ? resolvedEpTitle : ORIGINAL_CEREMONY_PLAYLIST.title,
          },
          q
        );
      }
      setYtStatusMsg(`"${track.title}" 새 메인 버전 [${verLabel}] 적용 완료!`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "버전 업로드 실패");
    } finally {
      setUploadingFiles(false);
      if (versionFileInputRef.current) versionFileInputRef.current.value = "";
    }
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
        let fetchedYtTitle = "";
        try {
          const metaRes = await fetch("/api/original-ceremony/youtube", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: val, metaOnly: true }),
          });
          const metaData = await safeReadJson<{ youtubeTitle?: string }>(metaRes);
          if (metaData.youtubeTitle) fetchedYtTitle = metaData.youtubeTitle;
        } catch {}

        const newId = `yt-${Date.now()}`;
        const nextNum = notionTracks.length + 1;
        const newTrack: NotionTrackItem = {
          id: newId,
          slug: `n${String(nextNum).padStart(2, "0")}`,
          title: importTitle.trim() || fetchedYtTitle || `YouTube Track ${nextNum}`,
          artistsLine: importArtists.trim() || "EIN",
          genre: "Hip-Hop / Type Beat",
          bpm: 120,
          musicKey: "-",
          youtubeUrl: val,
          youtubeTitle: fetchedYtTitle || undefined,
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
      const data = await safeReadJson<{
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
      }>(res);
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

  const updateLoopPointFromClientX = (point: "a" | "b", clientX: number) => {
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
        const nextA = Math.max(0, Math.min(maxA, targetSec));
        return {
          ...prev,
          [currentTrackKey]: { ...cur, a: nextA },
        };
      }
      const minB = cur.a !== null ? Math.min(total, cur.a + 0.5) : 0.5;
      const nextB = Math.max(minB, Math.min(total, targetSec));
      return {
        ...prev,
        [currentTrackKey]: { ...cur, b: nextB },
      };
    });
  };

  return (
    <div className="min-h-screen bg-[#121212] text-white pb-28">
      <input
        ref={versionFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg"
        className="hidden"
        onChange={(e) => void handleUploadNewTrackVersionFile(e.target.files)}
      />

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
                      if (firstPlayable >= 0) {
                        playTrackByIndex("notion", firstPlayable);
                      } else {
                        setYtStatusMsg("재생할 음원이 없습니다. 아래 트랙의 '320k 추출' 또는 '오디오 저장'을 먼저 눌러주세요.");
                      }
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
                  className="rounded bg-black/75 px-2 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur hover:bg-[#1DB954] hover:text-black"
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
                  className="rounded bg-black/75 px-2 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur hover:bg-[#1DB954] hover:text-black"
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
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-900/80 px-3 py-1 text-xs font-medium text-zinc-300 transition hover:border-[#1DB954] hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    archy 메인 허브
                  </Link>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <span className="rounded bg-[#1DB954]/20 px-2 py-0.5 text-[#1ed760]">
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
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#1DB954] text-black shadow-lg transition hover:bg-[#1ed760]"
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
                      ? "bg-[#1DB954] text-black"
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
                      ? "bg-[#1DB954] text-black"
                      : "border border-zinc-700 bg-zinc-800/80 text-zinc-300 hover:text-white"
                  }`}
                >
                  Original Ceremony 본편 ({ORIGINAL_CEREMONY_TRACKS.length}곡)
                </button>
                <button
                  type="button"
                  onClick={() => setShowPlaylistKit((s) => !s)}
                  className="rounded-md border border-zinc-700 bg-zinc-800/80 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#1DB954] hover:text-white"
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
          <div
            className="space-y-5"
            onDragEnter={(e) => {
              if (e.dataTransfer?.types?.includes("Files")) {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingFiles(true);
              }
            }}
            onDragOver={(e) => {
              if (e.dataTransfer?.types?.includes("Files")) {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingFiles(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setIsDraggingFiles(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingFiles(false);
              if (e.dataTransfer?.files?.length) {
                void handleUploadAudioFiles(e.dataTransfer.files);
              }
            }}
          >
            {/* Import & Batch Toolbar */}
            <div
              className={`rounded-xl border p-4 space-y-3 transition ${
                isDraggingFiles
                  ? "border-dashed border-[#1DB954] bg-[#1DB954]/10 shadow-[0_0_0_2px_rgba(29,185,84,0.25)]"
                  : "border-zinc-800 bg-zinc-900/70"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                  <Link2 className="h-4 w-4 text-[#1ed760]" />
                  노션 / 유튜브 링크 추가 &amp; 트랙리스트 편집
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!canExtract}
                    onClick={handleBatchDownloadAll}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1DB954] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1ed760] disabled:opacity-40 disabled:cursor-not-allowed"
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
                    onClick={handleBatchAnalyzeAll}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#1DB954] hover:text-white"
                    title="저장된 MP3의 키(Key)와 BPM을 한 번에 측정"
                  >
                    <Activity className="h-3.5 w-3.5 text-[#1DB954]" />
                    전체 키/BPM 측정
                  </button>
                  <button
                    type="button"
                    onClick={handleBatchOfflineSaveAll}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#1DB954] hover:text-[#1DB954]"
                    title="모든 곡을 기기에 오프라인 저장 (인터넷 없이 재생 가능)"
                  >
                    <HardDriveDownload className="h-3.5 w-3.5 text-[#1DB954]" />
                    전체 오프라인 저장
                  </button>
                  <button
                    type="button"
                    onClick={addBlankNotionTrack}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 hover:border-[#1DB954]"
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
                  className="min-h-[42px] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#1DB954] focus:outline-none sm:text-xs"
                />
                <input
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  placeholder="트랙 제목 (선택)"
                  className="min-h-[42px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#1DB954] focus:outline-none sm:w-44 sm:text-xs"
                />
                <input
                  type="text"
                  value={importArtists}
                  onChange={(e) => setImportArtists(e.target.value)}
                  placeholder="아티스트 (기본 EIN)"
                  className="min-h-[42px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#1DB954] focus:outline-none sm:w-36 sm:text-xs"
                />
                <button
                  type="button"
                  disabled={importing || !importUrl.trim()}
                  onClick={handleImportLink}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-bold text-white hover:border-[#1DB954] hover:bg-[#1DB954] hover:text-black disabled:opacity-40"
                >
                  {importing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  추가 &amp; 저장
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleUploadAudioFiles(e.target.files)}
                />
                <button
                  type="button"
                  disabled={uploadingFiles}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#1DB954] px-4 py-2 text-xs font-bold text-black hover:bg-[#1ed760] disabled:opacity-40"
                >
                  {uploadingFiles ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  폰 파일 업로드
                </button>
              </div>

              <div
                onClick={() => !uploadingFiles && fileInputRef.current?.click()}
                className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs transition ${
                  isDraggingFiles
                    ? "border-[#1DB954] bg-[#1DB954]/15 font-bold text-[#1ed760]"
                    : "border-zinc-700/80 bg-zinc-950/60 text-zinc-400 hover:border-[#1DB954]/70 hover:text-zinc-200"
                }`}
              >
                <Upload className="h-3.5 w-3.5 text-[#1DB954]" />
                <span>
                  {isDraggingFiles
                    ? "여기에 파일을 놓으면 바로 업로드 & 키/BPM 분석됩니다!"
                    : "MP3 · WAV · M4A 파일을 여기에 드래그 앤 드롭하거나 클릭해 추가"}
                </span>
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
                        ? "border-[#1DB954]/60 bg-zinc-900/90"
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
                            ? "bg-[#1DB954] text-black"
                            : matchedFile
                              ? "bg-zinc-800 text-zinc-200 hover:bg-[#1DB954] hover:text-black"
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
                            isOpen ? "rotate-180 text-[#1ed760]" : ""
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
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-bold text-zinc-200 hover:border-[#1DB954] hover:bg-[#1DB954] hover:text-black disabled:opacity-40"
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
                            <Music className="h-3.5 w-3.5 text-[#1ed760]" />
                          )}
                          <span>
                            {matchedFile
                              ? "재저장"
                              : track.youtubeUrl.trim()
                                ? "320k 추출"
                                : "오디오 저장"}
                          </span>
                        </button>

                        {matchedFile && (() => {
                          const trackSrc = `/api/original-ceremony/youtube?file=${encodeURIComponent(
                            matchedFile
                          )}`;
                          const isOfflineSaved = !!offlineCachedSrcs[trackSrc];
                          const isOfflineBusy = !!offlineBusySrcs[trackSrc];
                          return (
                          <>
                            <button
                              type="button"
                              disabled={isOfflineBusy}
                              onClick={() => void toggleOfflineSave(trackSrc, track.title)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-bold transition ${
                                isOfflineSaved
                                  ? "border-[#1DB954]/60 bg-[#1DB954]/20 text-[#1DB954]"
                                  : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:border-[#1DB954] hover:text-[#1DB954]"
                              }`}
                              title={
                                isOfflineSaved
                                  ? "오프라인 저장됨 (클릭 시 삭제)"
                                  : "기기에 오프라인 저장"
                              }
                            >
                              {isOfflineBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : isOfflineSaved ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <HardDriveDownload className="h-3.5 w-3.5" />
                              )}
                              <span className="hidden sm:inline">
                                {isOfflineSaved ? "오프라인" : "저장"}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={!!analyzingIds[track.id]}
                              onClick={() => handleAnalyzeNotionTrack(track, matchedFile, true)}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-[11px] font-bold text-zinc-200 hover:border-[#1DB954] hover:text-[#1DB954] disabled:opacity-40"
                              title="오디오 키(Key) & BPM 측정"
                            >
                              {analyzingIds[track.id] ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Activity className="h-3.5 w-3.5 text-[#1DB954]" />
                              )}
                              <span className="hidden sm:inline">키/BPM</span>
                            </button>
                            <a
                              href={`/api/original-ceremony/youtube?file=${encodeURIComponent(
                                matchedFile
                              )}&download=1`}
                              className="rounded-md border border-emerald-700/60 bg-emerald-900/30 p-1.5 text-emerald-300 hover:bg-emerald-700 hover:text-white"
                              title="추출된 320kbps MP3 다운로드"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Inline Dropdown Editor + Copy Kit */}
                    {isOpen && (
                      <div className="space-y-4 border-t border-zinc-800 bg-zinc-950/60 px-4 py-4 sm:px-6">
                        {/* Demo / Main Version Manager */}
                        {(() => {
                          const { versions, activeId } = getEnsureVersions(track);
                          const activeVer = versions.find((v) => v.id === activeId) || versions[0];
                          return (
                            <div className="rounded-xl border border-white/10 bg-[#181818] p-3 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-200">
                                  <Layers className="h-3.5 w-3.5 text-[#1DB954]" />
                                  <span>데모 · 메인 버전 ({versions.length})</span>
                                  <span className="text-[11px] font-normal text-zinc-400">
                                    선택한 버전이 메인 재생·가사로 연동됩니다
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={uploadingFiles}
                                    onClick={() => {
                                      versionTargetTrackIdRef.current = track.id;
                                      versionFileInputRef.current?.click();
                                    }}
                                    className="inline-flex items-center gap-1 rounded-full bg-[#1DB954] px-2.5 py-1 text-[11px] font-bold text-black hover:bg-[#1ed760] disabled:opacity-40"
                                  >
                                    <Upload className="h-3 w-3" />
                                    새 데모 MP3 추가
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => duplicateAsNewVersion(track.id)}
                                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/20"
                                  >
                                    <Copy className="h-3 w-3" />
                                    가사 복제 버전
                                  </button>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {versions.map((ver) => {
                                  const isCurrent = ver.id === activeId;
                                  return (
                                    <div
                                      key={ver.id}
                                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                                        isCurrent
                                          ? "bg-[#1DB954]/20 text-[#1DB954] ring-1 ring-[#1DB954]/60"
                                          : "bg-white/5 text-zinc-300 hover:bg-white/10"
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => selectTrackVersion(track.id, ver.id)}
                                        className="inline-flex items-center gap-1"
                                        title="이 버전을 메인으로 선택"
                                      >
                                        {isCurrent && <Star className="h-3 w-3 fill-current" />}
                                        <span>{ver.label}</span>
                                      </button>
                                      {versions.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() => deleteTrackVersion(track.id, ver.id)}
                                          className="ml-0.5 text-zinc-500 hover:text-rose-400"
                                          title="버전 삭제"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>

                              {activeVer && (
                                <div className="flex items-center gap-2 pt-0.5">
                                  <span className="text-[11px] text-zinc-400 shrink-0">
                                    현재 버전명:
                                  </span>
                                  <input
                                    type="text"
                                    value={activeVer.label}
                                    onChange={(e) =>
                                      renameTrackVersion(track.id, activeVer.id, e.target.value)
                                    }
                                    className="min-w-0 flex-1 rounded bg-[#242424] px-2.5 py-1 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#1DB954]"
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })()}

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
                            {track.altKey && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateNotionTrack(track.id, {
                                    musicKey: track.altKey,
                                    altKey: track.musicKey,
                                  })
                                }
                                title="Alt Key와 교체"
                                className="mt-1.5 inline-flex items-center gap-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400 transition hover:bg-zinc-800 hover:text-emerald-300"
                              >
                                Alt: {track.altKey} ⇄
                              </button>
                            )}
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
                          {track.youtubeTitle && (
                            <p className="sm:col-span-3 text-[11px] text-zinc-400 px-1">
                              유튜브 원제목: <span className="text-zinc-200">{track.youtubeTitle}</span>
                            </p>
                          )}

                          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2">
                            <Music className="h-4 w-4 shrink-0 text-[#1ed760]" />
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
                              rows={10}
                              value={track.lyrics}
                              onChange={(e) =>
                                updateNotionTrack(track.id, { lyrics: e.target.value })
                              }
                              placeholder="가사나 작업 메모를 자유롭게 수정하세요..."
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm leading-relaxed text-zinc-200 focus:border-[#1DB954] focus:outline-none"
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
                        ? "border-[#1DB954]/60 bg-zinc-900/90"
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
                            ? "bg-[#1DB954] text-black"
                            : "bg-zinc-800 text-zinc-300 hover:bg-[#1DB954] hover:text-black"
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
                              isOpen ? "rotate-180 text-[#1ed760]" : ""
                            }`}
                          />
                        </div>
                      </button>

                      <a
                        href={`/api/original-ceremony/audio/${track.slug}?download=1`}
                        aria-label={`${track.title} MP3 다운로드`}
                        className="shrink-0 rounded-md border border-zinc-700 bg-zinc-800 p-2 text-zinc-300 hover:border-[#1DB954] hover:text-white"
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

      {/* Expanded Spotify Now-Playing & Waveform Practice Studio + Lyrics Notepad */}
      {showExpandedPlayer && playingAudio && (
        <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-gradient-to-b from-[#3d1e19] via-[#121212] to-[#000000] px-4 py-5 text-white sm:px-8">
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5">
            {/* Top Bar */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowExpandedPlayer(false)}
                className="rounded-full bg-white/10 p-2 text-zinc-200 hover:bg-white/20"
                aria-label="닫기"
              >
                <ChevronDown className="h-5 w-5" />
              </button>
              <div className="text-center">
                <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                  {isEpMode ? resolvedEpTitle : ORIGINAL_CEREMONY_PLAYLIST.title}
                </p>
                <p className="text-xs font-semibold text-white">
                  연습 · 녹음 구간 스튜디오
                </p>
              </div>
              <span className="w-9" />
            </div>

            <div className="grid flex-1 grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
              {/* Left Column: Cover, Waveform, A-B Loop, Transport */}
              <div className="flex flex-col justify-between gap-5 lg:col-span-7">
                {/* Cover + Track Info */}
                <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
                  <img
                    src={
                      isEpMode
                        ? "/covers/next-ep-cover.jpg"
                        : "/api/original-ceremony/cover?variant=album"
                    }
                    alt={playingAudio.title}
                    className="h-32 w-32 shrink-0 rounded-xl object-cover shadow-[0_16px_48px_rgba(0,0,0,0.7)] sm:h-36 sm:w-36"
                  />
              <div className="min-w-0 space-y-1">
                <h2 className="truncate text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  {playingAudio.title}
                </h2>
                <p className="text-sm font-medium text-[#b3b3b3]">
                  {playingAudio.artistsLine}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2 sm:justify-start">
                  {[0.75, 0.9, 1, 1.1].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setPlaybackRate(spd)}
                      className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        playbackRate === spd
                          ? "bg-[#1DB954] text-black"
                          : "bg-white/10 text-zinc-300 hover:bg-white/20"
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Interactive Waveform Scrubber with A-B Loop Highlight */}
            <div className="space-y-2 rounded-2xl bg-black/40 p-4 ring-1 ring-white/10">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#b3b3b3]">
                <span>파형 터치로 이동 · A/B 핸들 드래그로 구간 조절</span>
                <span className="font-mono">
                  {formatTime(currentTime)} /{" "}
                  {formatTime(duration || playingAudio.fallbackDur)}
                </span>
              </div>

              <div
                ref={waveformRef}
                className="relative flex h-28 cursor-pointer touch-none select-none items-center gap-[2px] overflow-visible rounded-xl bg-white/5 px-2"
                onPointerMove={(e) => {
                  if (!draggingHandleRef.current) return;
                  updateLoopPointFromClientX(draggingHandleRef.current, e.clientX);
                }}
                onPointerUp={() => {
                  draggingHandleRef.current = null;
                }}
                onPointerCancel={() => {
                  draggingHandleRef.current = null;
                }}
                onClick={(e) => {
                  if (draggingHandleRef.current) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(
                    0,
                    Math.min(1, (e.clientX - rect.left) / rect.width)
                  );
                  const total = duration || playingAudio.fallbackDur || 180;
                  seekTo(ratio * total);
                }}
              >
                {(() => {
                  const total = duration || playingAudio.fallbackDur || 1;
                  const bars =
                    waveformPeaks.length > 0
                      ? waveformPeaks
                      : Array.from({ length: 72 }, () => 0.3);
                  const hasLoop =
                    currentLoop?.a !== null &&
                    currentLoop?.a !== undefined &&
                    currentLoop?.b !== null &&
                    currentLoop?.b !== undefined &&
                    currentLoop.b > currentLoop.a;
                  const aRatio =
                    currentLoop?.a !== null && currentLoop?.a !== undefined
                      ? currentLoop.a / total
                      : null;
                  const bRatio =
                    currentLoop?.b !== null && currentLoop?.b !== undefined
                      ? currentLoop.b / total
                      : null;

                  return (
                    <>
                      {hasLoop && aRatio !== null && bRatio !== null && (
                        <div
                          className="pointer-events-none absolute inset-y-0 rounded-lg bg-[#1DB954]/20 border-x-2 border-[#1DB954]"
                          style={{
                            left: `${aRatio * 100}%`,
                            width: `${Math.max(0, (bRatio - aRatio) * 100)}%`,
                          }}
                        />
                      )}
                      {aRatio !== null && (
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            draggingHandleRef.current = "a";
                            e.currentTarget.setPointerCapture(e.pointerId);
                          }}
                          onPointerMove={(e) => {
                            if (draggingHandleRef.current !== "a") return;
                            e.stopPropagation();
                            updateLoopPointFromClientX("a", e.clientX);
                          }}
                          onPointerUp={(e) => {
                            e.stopPropagation();
                            draggingHandleRef.current = null;
                          }}
                          onClick={(e) => e.stopPropagation()}
                          style={{ left: `${aRatio * 100}%` }}
                          className="absolute top-0 bottom-0 z-20 -translate-x-1/2 flex w-6 cursor-ew-resize items-start justify-center pt-1"
                          title="드래그해서 A 시작 위치 조절"
                        >
                          <span className="rounded bg-[#1DB954] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-black shadow-md">
                            A
                          </span>
                        </button>
                      )}
                      {bRatio !== null && (
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            draggingHandleRef.current = "b";
                            e.currentTarget.setPointerCapture(e.pointerId);
                          }}
                          onPointerMove={(e) => {
                            if (draggingHandleRef.current !== "b") return;
                            e.stopPropagation();
                            updateLoopPointFromClientX("b", e.clientX);
                          }}
                          onPointerUp={(e) => {
                            e.stopPropagation();
                            draggingHandleRef.current = null;
                          }}
                          onClick={(e) => e.stopPropagation()}
                          style={{ left: `${bRatio * 100}%` }}
                          className="absolute top-0 bottom-0 z-20 -translate-x-1/2 flex w-6 cursor-ew-resize items-end justify-center pb-1"
                          title="드래그해서 B 끝 위치 조절"
                        >
                          <span className="rounded bg-[#1DB954] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-black shadow-md">
                            B
                          </span>
                        </button>
                      )}
                      {bars.map((amp, i) => {
                        const barRatio = i / bars.length;
                        const played = barRatio <= currentTime / total;
                        const inLoop =
                          hasLoop &&
                          aRatio !== null &&
                          bRatio !== null &&
                          barRatio >= aRatio &&
                          barRatio <= bRatio;
                        return (
                          <div
                            key={i}
                            className={`relative z-10 flex-1 rounded-full transition-colors ${
                              played
                                ? "bg-[#1DB954]"
                                : inLoop
                                  ? "bg-[#1DB954]/55"
                                  : "bg-white/25"
                            }`}
                            style={{ height: `${Math.round(amp * 82)}%` }}
                          />
                        );
                      })}
                    </>
                  );
                })()}
              </div>

              {/* A-B Loop Fine Control Grid */}
              <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl bg-white/5 p-2">
                  <button
                    type="button"
                    onClick={setLoopA}
                    className="flex-1 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-bold text-white hover:bg-[#1DB954] hover:text-black"
                  >
                    {currentLoop?.a !== null && currentLoop?.a !== undefined
                      ? `A: ${formatTime(currentLoop.a)}`
                      : "A 시작 찍기"}
                  </button>
                  {currentLoop?.a !== null && currentLoop?.a !== undefined && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("a", -5)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        -5s
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("a", -1)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        -1s
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("a", 1)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        +1s
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("a", 5)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        +5s
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl bg-white/5 p-2">
                  <button
                    type="button"
                    onClick={setLoopB}
                    className="flex-1 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-bold text-white hover:bg-[#1DB954] hover:text-black"
                  >
                    {currentLoop?.b !== null && currentLoop?.b !== undefined
                      ? `B: ${formatTime(currentLoop.b)}`
                      : "B 끝 찍기"}
                  </button>
                  {currentLoop?.b !== null && currentLoop?.b !== undefined && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("b", -5)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        -5s
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("b", -1)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        -1s
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("b", 1)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        +1s
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeLoopPoint("b", 5)}
                        className="rounded bg-white/10 px-2 py-2 font-mono text-[10px] font-bold hover:bg-white/20"
                      >
                        +5s
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {currentLoop?.a !== null &&
                  currentLoop?.a !== undefined &&
                  currentLoop?.b !== null &&
                  currentLoop?.b !== undefined &&
                  currentLoop.b > currentLoop.a && (
                    <button
                      type="button"
                      onClick={toggleLoopEnabled}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-bold transition ${
                        currentLoop.enabled
                          ? "bg-[#1DB954] text-black"
                          : "bg-white/10 text-white hover:bg-white/20"
                      }`}
                    >
                      <Repeat className="h-3.5 w-3.5" />
                      {currentLoop.enabled ? "구간 반복 ON" : "구간 반복 OFF"}
                    </button>
                  )}
                {currentLoop?.a !== null && currentLoop?.a !== undefined && (
                  <button
                    type="button"
                    onClick={jumpToLoopA}
                    className="min-h-[40px] rounded-full bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/20"
                  >
                    A로 바로 점프
                  </button>
                )}
                {currentLoop && (
                  <button
                    type="button"
                    onClick={clearLoop}
                    className="min-h-[40px] rounded-full bg-white/10 px-4 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
                  >
                    구간 해제
                  </button>
                )}
              </div>
            </div>

                {/* Big Transport Controls */}
                <div className="flex items-center justify-center gap-8 pb-2">
                  <button
                    type="button"
                    onClick={playPrevTrack}
                    aria-label="이전 곡"
                    className="p-3 text-zinc-200 hover:text-white"
                  >
                    <SkipBack className="h-7 w-7 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    aria-label={isPlaying ? "일시정지" : "재생"}
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-[#1DB954] text-black shadow-2xl transition hover:scale-105 hover:bg-[#1ed760]"
                  >
                    {isPlaying ? (
                      <Pause className="h-7 w-7 fill-current" />
                    ) : (
                      <Play className="ml-1 h-7 w-7 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={playNextTrack}
                    aria-label="다음 곡"
                    className="p-3 text-zinc-200 hover:text-white"
                  >
                    <SkipForward className="h-7 w-7 fill-current" />
                  </button>
                </div>
              </div>

              {/* Right Column: Live Lyrics Notepad */}
              <div className="flex min-h-[520px] flex-col rounded-2xl bg-black/45 p-4 ring-1 ring-white/10 lg:col-span-5 lg:min-h-[580px]">
                {(() => {
                  const activeNotion =
                    playingAudio.source === "notion"
                      ? notionTracks[playingAudio.index]
                      : undefined;
                  const activeCeremony =
                    playingAudio.source === "ceremony"
                      ? ORIGINAL_CEREMONY_TRACKS[playingAudio.index]
                      : undefined;
                  const lyricsValue = activeNotion
                    ? activeNotion.lyrics
                    : activeCeremony
                      ? (ceremonyNotes[activeCeremony.slug] ?? activeCeremony.lyrics)
                      : "";

                  return (
                    <>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-white">
                            가사 · 메모장
                          </span>
                          <span className="rounded-full bg-[#1DB954]/15 px-2 py-0.5 text-[10px] font-semibold text-[#1DB954]">
                            {cloudSyncStatus === "syncing"
                              ? "클라우드 저장 중..."
                              : cloudSyncStatus === "synced"
                                ? "클라우드 동기화됨"
                                : "자동 저장"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const stamp = `${formatNowStamp()} `;
                              const nextVal = lyricsValue
                                ? `${lyricsValue}${lyricsValue.endsWith("\n") ? "" : "\n"}${stamp}`
                                : stamp;
                              if (activeNotion) {
                                updateNotionTrack(activeNotion.id, { lyrics: nextVal });
                              } else if (activeCeremony) {
                                setCeremonyNotes((prev) => {
                                  const next = { ...prev, [activeCeremony.slug]: nextVal };
                                  try {
                                    localStorage.setItem(
                                      "archy_ceremony_notes_v1",
                                      JSON.stringify(next)
                                    );
                                  } catch {}
                                  return next;
                                });
                              }
                            }}
                            className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-[10px] font-bold text-zinc-200 hover:bg-[#1DB954] hover:text-black"
                            title="현재 날짜·시간 찍기 (@now)"
                          >
                            @now
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const stamp = `[${formatTime(currentTime)}] `;
                              const nextVal = lyricsValue
                                ? `${lyricsValue}${lyricsValue.endsWith("\n") ? "" : "\n"}${stamp}`
                                : stamp;
                              if (activeNotion) {
                                updateNotionTrack(activeNotion.id, { lyrics: nextVal });
                              } else if (activeCeremony) {
                                setCeremonyNotes((prev) => {
                                  const next = { ...prev, [activeCeremony.slug]: nextVal };
                                  try {
                                    localStorage.setItem(
                                      "archy_ceremony_notes_v1",
                                      JSON.stringify(next)
                                    );
                                  } catch {}
                                  return next;
                                });
                              }
                            }}
                            className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-[10px] font-bold text-[#1DB954] hover:bg-[#1DB954] hover:text-black"
                            title="현재 곡 재생 위치 찍기 (@pos)"
                          >
                            @pos [{formatTime(currentTime)}]
                          </button>
                          <CopyFieldButton
                            targetId={`${uid}-studio-lyrics`}
                            label="가사 복사"
                          />
                        </div>
                      </div>

                      {activeNotion && (() => {
                        const { versions, activeId } = getEnsureVersions(activeNotion);
                        return (
                          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                            {versions.map((ver) => {
                              const isCurrent = ver.id === activeId;
                              return (
                                <button
                                  key={ver.id}
                                  type="button"
                                  onClick={() => selectTrackVersion(activeNotion.id, ver.id)}
                                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                                    isCurrent
                                      ? "bg-[#1DB954] text-black"
                                      : "bg-white/10 text-zinc-300 hover:bg-white/20"
                                  }`}
                                >
                                  {isCurrent && <Star className="h-2.5 w-2.5 fill-current" />}
                                  <span>{ver.label}</span>
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              disabled={uploadingFiles}
                              onClick={() => {
                                versionTargetTrackIdRef.current = activeNotion.id;
                                versionFileInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:border-[#1DB954] hover:text-[#1DB954]"
                            >
                              <Plus className="h-3 w-3" />
                              새 데모 파일
                            </button>
                          </div>
                        );
                      })()}

                      <textarea
                        id={`${uid}-studio-lyrics`}
                        value={lyricsValue}
                        onChange={(e) => {
                          const val = expandMentionTokens(e.target.value, currentTime);
                          if (activeNotion) {
                            updateNotionTrack(activeNotion.id, { lyrics: val });
                          } else if (activeCeremony) {
                            setCeremonyNotes((prev) => {
                              const next = { ...prev, [activeCeremony.slug]: val };
                              try {
                                localStorage.setItem(
                                  "archy_ceremony_notes_v1",
                                  JSON.stringify(next)
                                );
                              } catch {
                                // ignore
                              }
                              return next;
                            });
                          }
                        }}
                        placeholder="가사·박자 메모 입력 (@now → 현재 시각, @pos → 곡 재생 위치 자동 변환)"
                        className="min-h-[430px] w-full flex-1 resize-none rounded-xl bg-white/[0.03] p-3.5 text-sm leading-7 text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.06] focus:outline-none focus:ring-1 focus:ring-[#1DB954]"
                      />
                    </>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
