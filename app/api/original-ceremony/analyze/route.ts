import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { analyzeAudioFile, hasFfmpegForAnalysis } from "@/lib/audioAnalyzer";
import { getFirebaseStorageBucket } from "@/lib/firebaseAdmin";
import { ORIGINAL_CEREMONY_TRACKS } from "@/lib/originalCeremonyData";

const DOWNLOAD_DIR = path.resolve(
  process.cwd(),
  "Original Ceremony/youtube_downloads"
);
const STORAGE_PREFIX = "original-ceremony/youtube/";

export async function POST(req: NextRequest) {
  try {
    if (!hasFfmpegForAnalysis()) {
      return NextResponse.json(
        { error: "서버에 ffmpeg가 없어 키/BPM 분석을 실행할 수 없습니다." },
        { status: 500 }
      );
    }

    const body = (await req.json()) as { file?: string; slug?: string };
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
      return NextResponse.json({ ok: true, ...result });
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
