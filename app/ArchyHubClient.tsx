"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Disc3,
  FolderPlus,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { INITIAL_NOTION_TRACKS, type NotionTrackItem } from "@/lib/notionTracksData";
import { ORIGINAL_CEREMONY_TRACKS } from "@/lib/originalCeremonyData";

export interface ArchyEpProject {
  id: string;
  title: string;
  subtitle: string;
  year: string;
  status: "Draft" | "Ready" | "Uploaded";
  createdAt: string;
}

const EPS_STORAGE_KEY = "archy_eps_v1";
const NEXT_EP_TRACKS_KEY = "oc_notion_tracklist_v1";

const DEFAULT_EPS: ArchyEpProject[] = [
  {
    id: "next-ep",
    title: "Next EP · 작업곡 아카이브",
    subtitle: "노션 작업곡 + Karma + 유튜브 320k 추출",
    year: "2026",
    status: "Draft",
    createdAt: "2026-12-03",
  },
];

function getEpTracksKey(epId: string): string {
  return epId === "next-ep" ? NEXT_EP_TRACKS_KEY : `archy_ep_tracks_${epId}`;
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

export default function ArchyHubClient() {
  const [eps, setEps] = useState<ArchyEpProject[]>(DEFAULT_EPS);
  const [trackCounts, setTrackCounts] = useState<Record<string, number>>({
    "next-ep": INITIAL_NOTION_TRACKS.length,
  });
  const [canExtract, setCanExtract] = useState(true);
  const [firebaseConnected, setFirebaseConnected] = useState(false);

  // Create EP form
  const [showCreate, setShowCreate] = useState(false);
  const [newEpTitle, setNewEpTitle] = useState("");
  const [newEpSubtitle, setNewEpSubtitle] = useState("");
  const [newEpYear, setNewEpYear] = useState("2026");

  // Quick add track to any EP (mobile-friendly)
  const [targetEpId, setTargetEpId] = useState("next-ep");
  const [quickUrl, setQuickUrl] = useState("");
  const [quickTitle, setQuickTitle] = useState("");
  const [quickArtists, setQuickArtists] = useState("");
  const hubFileInputRef = useRef<HTMLInputElement | null>(null);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickMsg, setQuickMsg] = useState<string | null>(null);
  const [quickErr, setQuickErr] = useState<string | null>(null);

  useEffect(() => {
    let loadedEps = DEFAULT_EPS;
    try {
      const saved = localStorage.getItem(EPS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as ArchyEpProject[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          loadedEps = parsed;
          setEps(parsed);
        }
      }
    } catch {
      // ignore
    }

    const counts: Record<string, number> = {};
    for (const ep of loadedEps) {
      try {
        const raw = localStorage.getItem(getEpTracksKey(ep.id));
        if (raw) {
          const arr = JSON.parse(raw) as unknown[];
          if (Array.isArray(arr)) {
            counts[ep.id] = arr.length;
            continue;
          }
        }
      } catch {
        // ignore
      }
      counts[ep.id] = ep.id === "next-ep" ? INITIAL_NOTION_TRACKS.length : 0;
    }
    setTrackCounts(counts);

    fetch("/api/original-ceremony/youtube")
      .then((r) => r.json())
      .then((d: { canExtract?: boolean; firebaseConnected?: boolean }) => {
        if (typeof d.canExtract === "boolean") setCanExtract(d.canExtract);
        if (typeof d.firebaseConnected === "boolean")
          setFirebaseConnected(d.firebaseConnected);
      })
      .catch(() => {});

    const pullHubFromCloud = () => {
      fetch("/api/original-ceremony/sync", { cache: "no-store" })
        .then((r) => r.json())
        .then(
          (d: {
            ok?: boolean;
            state?: {
              eps?: ArchyEpProject[];
              epTracks?: Record<string, NotionTrackItem[]>;
            } | null;
          }) => {
            const st = d.state;
            if (!st || !Array.isArray(st.eps) || st.eps.length === 0) {
              // Seed cloud from localStorage if cloud is empty
              const localEpTracks: Record<string, NotionTrackItem[]> = {};
              for (const ep of loadedEps) {
                try {
                  const raw = localStorage.getItem(getEpTracksKey(ep.id));
                  if (raw) {
                    const parsed = JSON.parse(raw) as NotionTrackItem[];
                    if (Array.isArray(parsed)) localEpTracks[ep.id] = parsed;
                  } else if (ep.id === "next-ep") {
                    localEpTracks[ep.id] = INITIAL_NOTION_TRACKS;
                  }
                } catch {}
              }
              void fetch("/api/original-ceremony/sync", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ eps: loadedEps, epTracks: localEpTracks }),
              }).catch(() => {});
              return;
            }

            setEps(st.eps);
            try {
              localStorage.setItem(EPS_STORAGE_KEY, JSON.stringify(st.eps));
            } catch {}
            if (st.epTracks) {
              const nextCounts: Record<string, number> = {};
              for (const ep of st.eps) {
                const arr = st.epTracks[ep.id];
                if (Array.isArray(arr)) {
                  nextCounts[ep.id] = arr.length;
                  try {
                    localStorage.setItem(getEpTracksKey(ep.id), JSON.stringify(arr));
                  } catch {}
                }
              }
              setTrackCounts((prev) => ({ ...prev, ...nextCounts }));
            }
          }
        )
        .catch(() => {});
    };

    pullHubFromCloud();
    const onVisible = () => {
      if (document.visibilityState === "visible") pullHubFromCloud();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const saveEps = (next: ArchyEpProject[]) => {
    setEps(next);
    try {
      localStorage.setItem(EPS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    void fetch("/api/original-ceremony/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eps: next }),
    }).catch(() => {});
  };

  const handleCreateEp = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newEpTitle.trim();
    if (!title) return;
    const id = `ep-${Date.now()}`;
    const created: ArchyEpProject = {
      id,
      title,
      subtitle: newEpSubtitle.trim() || "새 EP / 앨범 작업 워크스페이스",
      year: newEpYear.trim() || "2026",
      status: "Draft",
      createdAt: new Date().toISOString().slice(0, 10),
    };
    const next = [created, ...eps];
    saveEps(next);
    setTrackCounts((prev) => ({ ...prev, [id]: 0 }));
    setTargetEpId(id);
    setNewEpTitle("");
    setNewEpSubtitle("");
    setShowCreate(false);
  };

  const cycleEpStatus = (id: string) => {
    const order: ArchyEpProject["status"][] = ["Draft", "Ready", "Uploaded"];
    const next = eps.map((ep) => {
      if (ep.id !== id) return ep;
      const idx = order.indexOf(ep.status);
      return { ...ep, status: order[(idx + 1) % order.length] };
    });
    saveEps(next);
  };

  const deleteEp = (id: string) => {
    if (id === "next-ep") return;
    saveEps(eps.filter((ep) => ep.id !== id));
    if (targetEpId === id) setTargetEpId("next-ep");
  };

  const handleQuickFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setQuickBusy(true);
    setQuickMsg(null);
    setQuickErr(null);

    try {
      const storageKey = getEpTracksKey(targetEpId);
      let existing: NotionTrackItem[] = [];
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as NotionTrackItem[];
          if (Array.isArray(parsed)) existing = parsed;
        } else if (targetEpId === "next-ep") {
          existing = INITIAL_NOTION_TRACKS;
        }
      } catch {
        existing = targetEpId === "next-ep" ? INITIAL_NOTION_TRACKS : [];
      }

      const added: NotionTrackItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const customTitle =
          files.length === 1 && quickTitle.trim() ? quickTitle.trim() : "";
        const fd = new FormData();
        fd.append("file", file);
        if (customTitle) fd.append("title", customTitle);

        const res = await fetch("/api/original-ceremony/upload", {
          method: "POST",
          body: fd,
        });
        const data = (await res.json()) as {
          ok?: boolean;
          filename?: string;
          title?: string;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.filename) {
          throw new Error(data.error || "파일 업로드 실패");
        }

        const nextNum = existing.length + added.length + 1;
        let musicKey = "-";
        let bpm = 120;
        try {
          const anRes = await fetch("/api/original-ceremony/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ file: data.filename }),
          });
          const anData = (await anRes.json()) as {
            ok?: boolean;
            musicKey?: string;
            camelot?: string;
            bpm?: number;
          };
          if (anRes.ok && anData.ok) {
            musicKey =
              anData.musicKey && anData.camelot && anData.camelot !== "-"
                ? `${anData.musicKey} (${anData.camelot})`
                : anData.musicKey || "-";
            if (anData.bpm) bpm = anData.bpm;
          }
        } catch {
          // ignore analysis failure
        }

        added.push({
          id: `upload-${Date.now()}-${i}`,
          slug: `n${String(nextNum).padStart(2, "0")}`,
          title:
            data.title ||
            customTitle ||
            file.name.replace(/\.[^.]+$/, "") ||
            `Track ${nextNum}`,
          artistsLine: quickArtists.trim() || "EIN",
          genre: "Hip-Hop / Type Beat",
          bpm,
          musicKey,
          youtubeUrl: "",
          audioUrl: "",
          notionUrl: "",
          lyrics: "",
          downloadedFile: data.filename,
        });
      }

      const updated = [...existing, ...added];
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setTrackCounts((prev) => ({ ...prev, [targetEpId]: updated.length }));
      void fetch("/api/original-ceremony/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ epTracks: { [targetEpId]: updated } }),
      }).catch(() => {});
      const epName = eps.find((e) => e.id === targetEpId)?.title || "EP";
      setQuickMsg(
        `"${added.map((t) => t.title).join(", ")}" → [${epName}] 업로드 & 저장 완료!`
      );
      setQuickTitle("");
      setQuickArtists("");
    } catch (err) {
      setQuickErr(err instanceof Error ? err.message : "업로드 실패");
    } finally {
      setQuickBusy(false);
      if (hubFileInputRef.current) hubFileInputRef.current.value = "";
    }
  };

  const handleQuickAdd = async () => {
    const url = quickUrl.trim();
    if (!url) return;
    setQuickBusy(true);
    setQuickMsg(null);
    setQuickErr(null);

    try {
      const storageKey = getEpTracksKey(targetEpId);
      let existing: NotionTrackItem[] = [];
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as NotionTrackItem[];
          if (Array.isArray(parsed)) existing = parsed;
        } else if (targetEpId === "next-ep") {
          existing = INITIAL_NOTION_TRACKS;
        }
      } catch {
        existing = targetEpId === "next-ep" ? INITIAL_NOTION_TRACKS : [];
      }

      const nextNum = existing.length + 1;
      const isYt = /youtu\.?be|youtube\.com/i.test(url);
      const isDirectAudio =
        /\.(mp3|wav|m4a|aac|flac|ogg)(\?|$)/i.test(url) ||
        /prod-files-secure\.s3\./i.test(url);

      let newTracks: NotionTrackItem[] = [];

      if (isYt || isDirectAudio) {
        let fetchedYtTitle = "";
        if (isYt) {
          try {
            const metaRes = await fetch("/api/original-ceremony/youtube", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url, metaOnly: true }),
            });
            const metaData = await safeReadJson<{ youtubeTitle?: string }>(metaRes);
            if (metaData.youtubeTitle) fetchedYtTitle = metaData.youtubeTitle;
          } catch {}
        }
        const title =
          quickTitle.trim() ||
          fetchedYtTitle ||
          (isYt ? `YouTube Track ${nextNum}` : `Audio Track ${nextNum}`);
        newTracks = [
          {
            id: `${isYt ? "yt" : "audio"}-${Date.now()}`,
            slug: `n${String(nextNum).padStart(2, "0")}`,
            title,
            artistsLine: quickArtists.trim() || "EIN",
            genre: "Hip-Hop / Type Beat",
            bpm: 120,
            musicKey: "-",
            youtubeUrl: isYt ? url : "",
            youtubeTitle: fetchedYtTitle || undefined,
            audioUrl: isDirectAudio ? url : "",
            notionUrl: "",
            lyrics: "",
          },
        ];
      } else {
        const res = await fetch("/api/original-ceremony/notion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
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
          error?: string;
        }>(res);
        if (!res.ok) {
          throw new Error(data.error || "노션 페이지를 불러오지 못했습니다.");
        }
        newTracks = (data.tracks ?? []).map((t, i) => ({
          id: `notion-${Date.now()}-${i}`,
          slug: `n${String(nextNum + i).padStart(2, "0")}`,
          title:
            (i === 0 && quickTitle.trim()) || t.title || data.pageTitle || "Notion Track",
          artistsLine: (i === 0 && quickArtists.trim()) || t.artistsLine || "EIN",
          genre: t.genre || "Hip-Hop",
          bpm: t.bpm || 120,
          musicKey: t.musicKey || "-",
          youtubeUrl: t.youtubeUrl || "",
          audioUrl: t.audioUrl || "",
          notionUrl: url,
          lyrics: t.lyrics || "",
        }));
      }

      if (newTracks.length === 0) {
        throw new Error("추가할 트랙을 찾지 못했습니다.");
      }

      let audioWarning = "";
      for (const t of newTracks) {
        const mediaUrl = t.youtubeUrl || t.audioUrl;
        if (mediaUrl && (canExtract || t.audioUrl)) {
          try {
            const exRes = await fetch("/api/original-ceremony/youtube", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ url: mediaUrl, title: t.title }),
            });
            const exData = await safeReadJson<{
              ok?: boolean;
              filename?: string;
              error?: string;
            }>(exRes);
            if (exRes.ok && exData.ok && exData.filename) {
              t.downloadedFile = exData.filename;
            } else if (exData.error) {
              audioWarning = ` (음원 저장 대기: ${exData.error})`;
            }
          } catch (exErr) {
            audioWarning = ` (음원 저장 실패: ${
              exErr instanceof Error ? exErr.message : "오류"
            })`;
          }
        }
      }

      const updated = [...existing, ...newTracks];
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setTrackCounts((prev) => ({ ...prev, [targetEpId]: updated.length }));
      void fetch("/api/original-ceremony/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ epTracks: { [targetEpId]: updated } }),
      }).catch(() => {});
      const epName = eps.find((e) => e.id === targetEpId)?.title || "EP";
      setQuickMsg(
        `"${newTracks.map((t) => t.title).join(", ")}" → [${epName}] 추가 완료!${audioWarning}`
      );
      setQuickUrl("");
      setQuickTitle("");
      setQuickArtists("");
    } catch (err) {
      setQuickErr(err instanceof Error ? err.message : "추가 실패");
    } finally {
      setQuickBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#121212] text-white pb-28">
      {/* Spotify-style Atmospheric Header */}
      <header className="bg-gradient-to-b from-[#1f422e]/65 via-[#181818]/90 to-[#121212] pt-6 pb-4">
        <div className="mx-auto max-w-6xl px-4 sm:px-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-3 py-1 text-xs font-extrabold tracking-tight text-black">
                  <Disc3 className="h-3.5 w-3.5" />
                  archy
                </span>
                <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur">
                  {firebaseConnected ? "Firebase Cloud Sync" : "Local Archive"}
                </span>
                <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-zinc-200 backdrop-blur">
                  {canExtract ? "320kbps MP3 Ready" : "Player Mode"}
                </span>
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                EIN Music Studio
              </h1>
              <p className="text-xs text-[#b3b3b3] sm:text-sm">
                EP · 싱글 작업실, 유튜브 320kbps MP3 추출, 노션 오디오 연동 및 사운드클라우드 아카이브
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="https://github.com/minuum/archy/releases/latest/download/archy.apk"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-white/15 bg-[#242424] px-5 py-2.5 text-sm font-bold text-white transition hover:border-[#1DB954] hover:text-[#1DB954]"
                title="안드로이드 APK 다운로드"
              >
                APK 다운로드
              </a>
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#1DB954] px-6 py-2.5 text-sm font-bold text-black shadow-xl transition hover:scale-[1.02] hover:bg-[#1ed760]"
              >
                <FolderPlus className="h-4 w-4" />
                새 EP 만들기
              </button>
            </div>
          </div>

          {showCreate && (
            <form
              onSubmit={handleCreateEp}
              className="mt-6 grid gap-3 rounded-2xl bg-[#181818] p-4 ring-1 ring-white/10 sm:grid-cols-4"
            >
              <input
                type="text"
                required
                value={newEpTitle}
                onChange={(e) => setNewEpTitle(e.target.value)}
                placeholder="EP / 앨범 이름 (예: KaMiTaRiuM 2)"
                className="min-h-[44px] rounded-lg bg-[#242424] px-3.5 text-sm text-white placeholder:text-[#727272] focus:outline-none focus:ring-2 focus:ring-[#1DB954] sm:col-span-2"
              />
              <input
                type="text"
                value={newEpSubtitle}
                onChange={(e) => setNewEpSubtitle(e.target.value)}
                placeholder="한 줄 메모 (선택)"
                className="min-h-[44px] rounded-lg bg-[#242424] px-3.5 text-sm text-white placeholder:text-[#727272] focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newEpYear}
                  onChange={(e) => setNewEpYear(e.target.value)}
                  placeholder="연도"
                  className="min-h-[44px] w-20 rounded-lg bg-[#242424] px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                />
                <button
                  type="submit"
                  className="min-h-[44px] flex-1 rounded-full bg-[#1DB954] px-4 text-sm font-bold text-black hover:bg-[#1ed760]"
                >
                  생성
                </button>
              </div>
            </form>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:px-8">
        {/* Quick Mobile-Friendly Link Importer */}
        <section className="rounded-2xl bg-[#181818] p-4 ring-1 ring-white/5 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-200">
              <Sparkles className="h-4 w-4 text-[#1DB954]" />
              빠른 트랙 추가 (유튜브 · 노션 · 오디오 URL)
            </div>
            <select
              value={targetEpId}
              onChange={(e) => setTargetEpId(e.target.value)}
              className="min-h-[36px] rounded-full bg-[#242424] px-3.5 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
            >
              {eps.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  담을 EP: {ep.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="url"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="유튜브 / 노션 페이지 / MP3 링크 붙여넣기..."
              className="min-h-[44px] flex-1 rounded-lg bg-[#242424] px-3.5 text-sm text-white placeholder:text-[#727272] focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
            />
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="곡 제목 (선택)"
              className="min-h-[44px] rounded-lg bg-[#242424] px-3.5 text-sm text-white placeholder:text-[#727272] focus:outline-none focus:ring-2 focus:ring-[#1DB954] sm:w-44"
            />
            <input
              type="text"
              value={quickArtists}
              onChange={(e) => setQuickArtists(e.target.value)}
              placeholder="아티스트 (기본 EIN)"
              className="min-h-[44px] rounded-lg bg-[#242424] px-3.5 text-sm text-white placeholder:text-[#727272] focus:outline-none focus:ring-2 focus:ring-[#1DB954] sm:w-36"
            />
            <button
              type="button"
              disabled={quickBusy || !quickUrl.trim()}
              onClick={handleQuickAdd}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#1DB954] px-5 text-sm font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-40"
            >
              {quickBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              추가 &amp; 저장
            </button>
            <input
              ref={hubFileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg"
              multiple
              className="hidden"
              onChange={(e) => void handleQuickFileUpload(e.target.files)}
            />
            <button
              type="button"
              disabled={quickBusy}
              onClick={() => hubFileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-white/15 bg-[#242424] px-5 text-sm font-bold text-white transition hover:border-[#1DB954] hover:text-[#1DB954] disabled:opacity-40"
            >
              <Upload className="h-4 w-4" />
              폰 파일 업로드
            </button>
          </div>

          {quickErr && <p className="text-xs text-rose-400">{quickErr}</p>}
          {quickMsg && <p className="text-xs font-medium text-[#1DB954]">{quickMsg}</p>}
        </section>

        {/* Active / Custom EPs — Spotify Square Card Grid */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold tracking-tight text-white">
              작업 중인 EP · 프로젝트
            </h2>
            <span className="font-mono text-xs text-[#b3b3b3]">{eps.length} PROJECTS</span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {eps.map((ep) => {
              const count = trackCounts[ep.id] ?? 0;
              return (
                <div
                  key={ep.id}
                  className="group relative flex flex-col rounded-xl bg-[#181818] p-4 transition duration-200 hover:bg-[#282828]"
                >
                  <Link href={`/ep/${ep.id}`} className="block">
                    <div className="relative mb-4 aspect-square w-full overflow-hidden rounded-lg bg-[#242424] shadow-xl">
                      <img
                        src="/covers/next-ep-cover.jpg"
                        alt={ep.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                      />
                      <span className="absolute bottom-2.5 right-2.5 flex h-12 w-12 translate-y-2 items-center justify-center rounded-full bg-[#1DB954] text-black opacity-0 shadow-2xl transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
                        <Play className="ml-0.5 h-5 w-5 fill-current" />
                      </span>
                    </div>
                    <h3 className="truncate text-base font-bold text-white">
                      {ep.title}
                    </h3>
                    <p className="mt-1 line-clamp-1 text-xs text-[#b3b3b3]">
                      {ep.year} · {count}곡 · {ep.subtitle}
                    </p>
                  </Link>

                  <div className="mt-3 flex items-center justify-between pt-2 border-t border-white/5">
                    <button
                      type="button"
                      onClick={() => cycleEpStatus(ep.id)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                        ep.status === "Uploaded"
                          ? "bg-[#1DB954]/20 text-[#1DB954]"
                          : ep.status === "Ready"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-white/10 text-zinc-300"
                      }`}
                      title="클릭해서 상태 변경"
                    >
                      {ep.status}
                    </button>

                    {ep.id !== "next-ep" && (
                      <button
                        type="button"
                        onClick={() => deleteEp(ep.id)}
                        className="rounded-full p-1.5 text-[#b3b3b3] hover:bg-white/10 hover:text-rose-400"
                        title="EP 삭제"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Published / Archived Releases */}
        <section className="space-y-4 pb-8">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold tracking-tight text-white">
              발매 완료 · Discography
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            <Link
              href="/original-ceremony"
              className="group relative flex flex-col rounded-xl bg-[#181818] p-4 transition duration-200 hover:bg-[#282828]"
            >
              <div className="relative mb-4 aspect-square w-full overflow-hidden rounded-lg bg-[#242424] shadow-xl">
                <img
                  src="/api/original-ceremony/cover?variant=album"
                  alt="Original Ceremony"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                />
                <span className="absolute bottom-2.5 right-2.5 flex h-12 w-12 translate-y-2 items-center justify-center rounded-full bg-[#1DB954] text-black opacity-0 shadow-2xl transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100">
                  <Play className="ml-0.5 h-5 w-5 fill-current" />
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-base font-bold text-white">
                  Original Ceremony
                </h3>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1DB954]" />
              </div>
              <p className="mt-1 text-xs text-[#b3b3b3]">
                2026 · EP · {ORIGINAL_CEREMONY_TRACKS.length}곡 · SoundCloud
              </p>
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
