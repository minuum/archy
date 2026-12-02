import { NextRequest, NextResponse } from "next/server";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { getFirebaseStorageBucket } from "@/lib/firebaseAdmin";

const execFileAsync = promisify(execFile);

const FFMPEG_BIN = fs.existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

const DOWNLOAD_DIR = path.resolve(
  process.cwd(),
  "Original Ceremony/youtube_downloads"
);
const STORAGE_PREFIX = "original-ceremony/youtube/";

function hasFfmpegBin(): boolean {
  try {
    execFileSync(FFMPEG_BIN, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const rawTitle = formData.get("title");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "업로드할 오디오 파일을 선택해주세요." },
        { status: 400 }
      );
    }

    const originalName = file.name || `upload_${Date.now()}.mp3`;
    const baseFromName = originalName.replace(/\.[^.]+$/, "");
    const titleStr =
      typeof rawTitle === "string" && rawTitle.trim()
        ? rawTitle.trim()
        : baseFromName;
    const baseName = sanitizeFilename(titleStr) || `upload_${Date.now()}`;

    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    const finalMp3 = path.join(DOWNLOAD_DIR, `${baseName}.mp3`);
    const tmpInput = path.join(
      DOWNLOAD_DIR,
      `${baseName}.upload_tmp_${Date.now()}${path.extname(originalName) || ".bin"}`
    );

    const arrayBuf = await file.arrayBuffer();
    fs.writeFileSync(tmpInput, Buffer.from(arrayBuf));

    try {
      if (hasFfmpegBin()) {
        await execFileAsync(
          FFMPEG_BIN,
          ["-y", "-i", tmpInput, "-vn", "-b:a", "320k", "-ar", "48000", finalMp3],
          { timeout: 120_000 }
        );
        fs.unlinkSync(tmpInput);
      } else {
        fs.renameSync(tmpInput, finalMp3);
      }
    } catch (convErr) {
      if (fs.existsSync(tmpInput)) fs.unlinkSync(tmpInput);
      throw convErr;
    }

    const filename = `${baseName}.mp3`;
    const stat = fs.statSync(finalMp3);

    let uploadedToFirebase = false;
    const bucket = getFirebaseStorageBucket();
    if (bucket) {
      await bucket.upload(finalMp3, {
        destination: `${STORAGE_PREFIX}${filename}`,
        metadata: {
          contentType: "audio/mpeg",
          cacheControl: "public, max-age=31536000",
        },
      });
      uploadedToFirebase = true;
    }

    return NextResponse.json({
      ok: true,
      filename,
      title: titleStr,
      sizeBytes: stat.size,
      uploadedToFirebase,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "파일 업로드 중 오류가 발생했습니다.",
      },
      { status: 500 }
    );
  }
}
