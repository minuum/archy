import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  analyzeAudioFile,
  hasFfmpegForAnalysis,
  type AudioAnalysisResult,
} from "@/lib/audioAnalyzer";
import { getFirebaseStorageBucket } from "@/lib/firebaseAdmin";
import { ORIGINAL_CEREMONY_TRACKS } from "@/lib/originalCeremonyData";

const DOWNLOAD_DIR = path.resolve(
  process.cwd(),
  "Original Ceremony/youtube_downloads"
);
const STORAGE_PREFIX = "original-ceremony/youtube/";
const CACHE_OBJECT_PATH = "original-ceremony/state/analyze_cache.json";
const LOCAL_CACHE_PATH = path.resolve(
  process.cwd(),
  "Original Ceremony/.archy_analyze_cache.json"
);
const CACHE_VERSION = "v3";

type AnalyzeCacheMap = Record<string, AudioAnalysisResult>;

async function readAnalyzeCache(): Promise<AnalyzeCacheMap> {
  const bucket = getFirebaseStorageBucket();
  if (bucket) {
    try {
      const [buf] = await bucket.file(CACHE_OBJECT_PATH).download();
      return JSON.parse(buf.toString("utf8")) as AnalyzeCacheMap;
    } catch {
      return {};
    }
  }
  if (fs.existsSync(LOCAL_CACHE_PATH)) {
    try {
      return JSON.parse(
        fs.readFileSync(LOCAL_CACHE_PATH, "utf8")
      ) as AnalyzeCacheMap;
    } catch {
      return {};
    }
  }
  return {};
}

async function writeAnalyzeCache(cache: AnalyzeCacheMap): Promise<void> {
  const payload = JSON.stringify(cache);
  const bucket = getFirebaseStorageBucket();
  if (bucket) {
    await bucket.file(CACHE_OBJECT_PATH).save(payload, {
      contentType: "application/json; charset=utf-8",
      metadata: { cacheControl: "no-store" },
    });
    return;
  }
  fs.mkdirSync(path.dirname(LOCAL_CACHE_PATH), { recursive: true });
  fs.writeFileSync(LOCAL_CACHE_PATH, payload, "utf8");
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      file?: string;
      slug?: string;
      force?: boolean;
    };
    const cacheKey = body.slug
      ? `${CACHE_VERSION}:slug:${body.slug}`
      : body.file
        ? `${CACHE_VERSION}:file:${path.basename(body.file)}`
        : null;

    if (cacheKey && !body.force) {
      const cache = await readAnalyzeCache();
      if (cache[cacheKey]) {
        return NextResponse.json({
          ok: true,
          cached: true,
          ...cache[cacheKey],
        });
      }
    }

    if (!hasFfmpegForAnalysis()) {
      return NextResponse.json(
        { error: "서버에 ffmpeg가 없어 키/BPM 분석을 실행할 수 없습니다." },
        { status: 500 }
      );
    }

    let targetPath: string | null = null;
    let tempToDelete: string | null = null;

    if (body.slug) {
      const track = ORIGINAL_CEREMONY_TRACKS.find((t) => t.slug === body.slug);
      if (track) {
        const candidate = path.resolve(
          process.cwd(),
          track.relativeFile
        );
        if (fs.existsSync(candidate)) targetPath = candidate;
      }
    } else if (body.file) {
      const safeFile = path.basename(body.file);
      const localPath = path.join(DOWNLOAD_DIR, safeFile);
      if (fs.existsSync(localPath)) {
        targetPath = localPath;
      } else {
        const bucket = getFirebaseStorageBucket();
        if (bucket) {
          const remoteFile = bucket.file(`${STORAGE_PREFIX}${safeFile}`);
          const [exists] = await remoteFile.exists();
          if (exists) {
            const tmp = path.join(os.tmpdir(), `archy_analyze_${Date.now()}_${safeFile}`);
            await remoteFile.download({ destination: tmp });
            targetPath = tmp;
            tempToDelete = tmp;
          }
        }
      }
    }

    if (!targetPath) {
      return NextResponse.json(
        { error: "분석할 오디오 파일을 찾을 수 없습니다." },
        { status: 404 }
      );
    }

    try {
      const result = analyzeAudioFile(targetPath);
      if (cacheKey) {
        try {
          const cache = await readAnalyzeCache();
          cache[cacheKey] = result;
          await writeAnalyzeCache(cache);
        } catch {
          // ignore cache write failure
        }
      }
      return NextResponse.json({ ok: true, cached: false, ...result });
    } finally {
      if (tempToDelete && fs.existsSync(tempToDelete)) {
        fs.unlinkSync(tempToDelete);
      }
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "키/BPM 분석 중 오류가 발생했습니다.",
      },
      { status: 500 }
    );
  }
}
