"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Disc3,
  FolderPlus,
  Loader2,
  Music,
  Plus,
  Sparkles,
  Trash2,
  Youtube,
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
  }, []);

  const saveEps = (next: ArchyEpProject[]) => {
    setEps(next);
    try {
      localStorage.setItem(EPS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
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
        const title =
          quickTitle.trim() ||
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
            audioUrl: isDirectAudio ? url : "",
            notionUrl: "",
            lyrics: "",
          },
        ];
      } else {
        // Notion page import
        const res = await fetch("/api/original-ceremony/notion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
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
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "노션 페이지를 불러오지 못했습니다.");
        }
        newTracks = (data.tracks ?? []).map((t, i) => ({
          id: `notion-${Date.now()}-${i}`,
          slug: `n${String(nextNum + i).padStart(2, "0")}`,
          title: (i === 0 && quickTitle.trim()) || t.title || data.pageTitle || "Notion Track",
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

      // Auto-extract / save audio if URL present and server supports it
      for (const t of newTracks) {
        const mediaUrl = t.youtubeUrl || t.audioUrl;
        if (mediaUrl && (canExtract || t.audioUrl)) {
          const exRes = await fetch("/api/original-ceremony/youtube", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: mediaUrl, title: t.title }),
          });
          const exData = (await exRes.json()) as { ok?: boolean; filename?: string };
          if (exRes.ok && exData.ok && exData.filename) {
            t.downloadedFile = exData.filename;
          }
        }
      }

      const updated = [...existing, ...newTracks];
      localStorage.setItem(storageKey, JSON.stringify(updated));
      setTrackCounts((prev) => ({ ...prev, [targetEpId]: updated.length }));
      const epName = eps.find((e) => e.id === targetEpId)?.title || "EP";
      setQuickMsg(
        `"${newTracks.map((t) => t.title).join(", ")}" → [${epName}] 추가 & 저장 완료!`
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
    <div className="min-h-screen bg-[#0d0d0f] text-zinc-100">
      {/* Header */}
      <header className="border-b border-zinc-800/80 bg-gradient-to-b from-[#1f130d] to-[#0d0d0f]">
        <div className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ff5500]/20 px-2.5 py-0.5 text-xs font-bold text-[#ff6a1a]">
                  <Disc3 className="h-3.5 w-3.5" />
                  archy
                </span>
                <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-400">
                  {firebaseConnected ? "Firebase Storage 연결됨" : "로컬/스토리지"}
                </span>
                <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-400">
                  {canExtract ? "yt-dlp 320k 활성" : "추출 비활성"}
                </span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                EIN Music Archive &amp; EP Studio
              </h1>
              <p className="text-xs text-zinc-400 sm:text-sm">
                발매 완료된 앨범 관리부터 새 EP 트랙 세팅, 유튜브 320kbps MP3 추출, 노션 오디오 연동까지 한 곳에서.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#ff5500] px-4 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-[#ff6a1a]"
            >
              <FolderPlus className="h-4 w-4" />
              새 EP / 앨범 만들기
            </button>
          </div>

          {/* Create EP Drawer */}
          {showCreate && (
            <form
              onSubmit={handleCreateEp}
              className="mt-5 grid gap-3 rounded-xl border border-zinc-800 bg-zinc-900/80 p-4 sm:grid-cols-4"
            >
              <input
                type="text"
                required
                value={newEpTitle}
                onChange={(e) => setNewEpTitle(e.target.value)}
                placeholder="EP / 앨범 이름 (예: KaMiTaRiuM 2)"
                className="min-h-[42px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none sm:col-span-2"
              />
              <input
                type="text"
                value={newEpSubtitle}
                onChange={(e) => setNewEpSubtitle(e.target.value)}
                placeholder="한 줄 메모 (선택)"
                className="min-h-[42px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newEpYear}
                  onChange={(e) => setNewEpYear(e.target.value)}
                  placeholder="연도"
                  className="min-h-[42px] w-20 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white focus:border-[#ff5500] focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[42px] flex-1 rounded-lg bg-[#ff5500] px-4 text-sm font-bold text-white hover:bg-[#ff6a1a]"
                >
                  생성
                </button>
              </div>
            </form>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-7 sm:px-6">
        {/* Quick Mobile-Friendly Link Importer */}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-200">
              <Sparkles className="h-4 w-4 text-[#ff6a1a]" />
              빠른 트랙 추가 (유튜브 · 노션 · 오디오 URL)
            </div>
            <select
              value={targetEpId}
              onChange={(e) => setTargetEpId(e.target.value)}
              className="min-h-[36px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 focus:border-[#ff5500] focus:outline-none"
            >
              {eps.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  담을 EP: {ep.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="유튜브 / 노션 페이지 / MP3 링크 붙여넣기..."
              className="min-h-[44px] flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none"
            />
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="곡 제목 (선택)"
              className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none sm:w-44"
            />
            <input
              type="text"
              value={quickArtists}
              onChange={(e) => setQuickArtists(e.target.value)}
              placeholder="아티스트 (기본 EIN)"
              className="min-h-[44px] rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff5500] focus:outline-none sm:w-36"
            />
            <button
              type="button"
              disabled={quickBusy || !quickUrl.trim()}
              onClick={handleQuickAdd}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#ff5500] px-4 text-sm font-bold text-white hover:bg-[#ff6a1a] disabled:opacity-40"
            >
              {quickBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              추가 &amp; 320k 저장
            </button>
          </div>

          {quickErr && <p className="text-xs text-rose-400">{quickErr}</p>}
          {quickMsg && <p className="text-xs font-medium text-emerald-400">{quickMsg}</p>}
        </section>

        {/* Active / Custom EPs */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-400">
              내 EP / 작업실 ({eps.length})
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {eps.map((ep) => {
              const count = trackCounts[ep.id] ?? 0;
              return (
                <div
                  key={ep.id}
                  className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 transition hover:border-zinc-700"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <img
                          src="/covers/next-ep-cover.jpg"
                          alt={ep.title}
                          className="h-12 w-12 shrink-0 rounded-lg border border-zinc-700/80 object-cover shadow"
                        />
                        <div>
                          <h3 className="font-bold text-white">{ep.title}</h3>
                          <p className="text-xs text-zinc-400">{ep.subtitle}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => cycleEpStatus(ep.id)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          ep.status === "Uploaded"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : ep.status === "Ready"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-zinc-800 text-zinc-300"
                        }`}
                        title="클릭해서 상태 변경"
                      >
                        {ep.status}
                      </button>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-zinc-400">
                      <span>EP · {ep.year}</span>
                      <span>·</span>
                      <span>{count} Tracks</span>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-2">
                    <Link
                      href={`/ep/${ep.id}`}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-800 px-4 text-xs font-bold text-white transition hover:bg-[#ff5500]"
                    >
                      워크스페이스 열기
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    {ep.id !== "next-ep" && (
                      <button
                        type="button"
                        onClick={() => deleteEp(ep.id)}
                        className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-zinc-800 px-3 text-zinc-400 hover:border-rose-700 hover:text-rose-400"
                        title="EP 삭제"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Published / Archived Releases */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-400">
            발매 완료 · SoundCloud 아카이브
          </h2>

          <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-900/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <img
                src="/api/original-ceremony/cover?variant=album"
                alt="Original Ceremony"
                className="h-20 w-20 shrink-0 rounded-lg border border-zinc-700 object-cover"
              />
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-white">Original Ceremony</h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    SoundCloud 업로드 완료
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  EIN · EP · 2026-11-14 · {ORIGINAL_CEREMONY_TRACKS.length} Tracks (neighborhood ~ 즐기시지연)
                </p>
              </div>
            </div>

            <Link
              href="/original-ceremony"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-4 text-xs font-bold text-white transition hover:border-[#ff5500] hover:bg-[#ff5500]"
            >
              <Music className="h-4 w-4" />
              Original Ceremony 관리 페이지 열기
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
