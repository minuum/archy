import { NextRequest, NextResponse } from "next/server";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getFirebaseStorageBucket } from "@/lib/firebaseAdmin";

const execFileAsync = promisify(execFile);

const YTDLP_BIN = fs.existsSync("/Users/minu/.local/bin/yt-dlp")
  ? "/Users/minu/.local/bin/yt-dlp"
  : "yt-dlp";
const FFMPEG_BIN = fs.existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

const DOWNLOAD_DIR = path.resolve(
  process.cwd(),
  "Original Ceremony/youtube_downloads"
);
const STORAGE_PREFIX = "original-ceremony/youtube/";

function hasExtractorBins(): boolean {
  try {
    execFileSync(YTDLP_BIN, ["--version"], { stdio: "ignore" });
    execFileSync(FFMPEG_BIN, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function cleanYoutubeUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    u.searchParams.delete("list");
    u.searchParams.delete("start_radio");
    u.searchParams.delete("index");
    return u.toString();
  } catch {
    return rawUrl.trim();
  }
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function isYoutubeUrl(rawUrl: string): boolean {
  return /(?:youtu\.be|youtube\.com)/i.test(rawUrl);
}

function hasFfmpegBin(): boolean {
  try {
    execFileSync(FFMPEG_BIN, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function fetchYoutubeOEmbedTitle(rawUrl: string): Promise<string> {
  try {
    const clean = cleanYoutubeUrl(rawUrl);
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(clean)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return "";
    const json = (await res.json()) as { title?: string };
    return json.title?.trim() || "";
  } catch {
    return "";
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      url?: string;
      title?: string;
      metaOnly?: boolean;
    };
    const rawUrl = body.url?.trim();
    if (!rawUrl) {
      return NextResponse.json(
        { error: "유튜브 또는 오디오 파일 링크를 입력해주세요." },
        { status: 400 }
      );
    }

    const isYt = isYoutubeUrl(rawUrl);
    const youtubeTitle = isYt ? await fetchYoutubeOEmbedTitle(rawUrl) : "";

    if (body.metaOnly) {
      return NextResponse.json({ ok: true, youtubeTitle });
    }

    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

    const resolvedTitle = body.title?.trim() || youtubeTitle || "";
    const baseName = resolvedTitle
      ? sanitizeFilename(resolvedTitle)
      : `track_${Date.now()}`;
    const finalMp3 = path.join(DOWNLOAD_DIR, `${baseName}.mp3`);

    if (isYt) {
      const cleanUrl = cleanYoutubeUrl(rawUrl);
      const outTemplate = path.join(DOWNLOAD_DIR, `${baseName}.%(ext)s`);

      let cookiesPath: string | null = null;
      const rawCookies = process.env.YOUTUBE_COOKIES?.trim();
      if (rawCookies) {
        const decoded = rawCookies.includes("# Netscape") || rawCookies.includes(".youtube.com")
          ? rawCookies
          : Buffer.from(rawCookies, "base64").toString("utf8");
        cookiesPath = path.join(os.tmpdir(), `archy_yt_cookies_${Date.now()}.txt`);
        fs.writeFileSync(cookiesPath, decoded, "utf8");
      }

      const args = [
        "--no-playlist",
        "--js-runtimes",
        "node",
        "--extractor-args",
        "youtube:player_client=android_vr,tv_embedded,web",
        ...(cookiesPath ? ["--cookies", cookiesPath] : []),
        ...(FFMPEG_BIN.startsWith("/") ? ["--ffmpeg-location", FFMPEG_BIN] : []),
        "-f",
        "bestaudio/best",
        "-x",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "0",
        "--postprocessor-args",
        "ffmpeg:-b:a 320k -ar 48000",
        "--embed-thumbnail",
        "--add-metadata",
        "-o",
        outTemplate,
        "--force-overwrites",
        cleanUrl,
      ];

      try {
        await execFileAsync(YTDLP_BIN, args, { timeout: 120_000 });
      } catch (ytErr) {
        const msg = ytErr instanceof Error ? ytErr.message : String(ytErr);
        if (/429|403|Too Many Requests|Sign in to confirm/i.test(msg)) {
          return NextResponse.json(
            {
              error:
                "유튜브가 클라우드 서버(Render) IP를 일시 차단(403/429)했습니다. 집 맥(localhost:3000)에서 추출하거나 '폰 파일 업로드'를 이용해 주세요.",
              youtubeTitle,
            },
            { status: 502 }
          );
        }
        throw ytErr;
      } finally {
        if (cookiesPath && fs.existsSync(cookiesPath)) {
          fs.unlinkSync(cookiesPath);
        }
      }
    } else {
      // Direct audio URL (e.g. Notion S3 audio/file block or .mp3/.wav/.m4a link)
      const res = await fetch(rawUrl);
      if (!res.ok) {
        return NextResponse.json(
          { error: `오디오 파일 다운로드 실패 (HTTP ${res.status})` },
          { status: 400 }
        );
      }
      const arrayBuf = await res.arrayBuffer();
      const tmpInput = path.join(DOWNLOAD_DIR, `${baseName}.tmp_${Date.now()}`);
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
    }

    if (!fs.existsSync(finalMp3)) {
      return NextResponse.json(
        { error: "MP3 변환 결과 파일을 찾을 수 없습니다." },
        { status: 500 }
      );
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
      youtubeTitle,
      sizeBytes: stat.size,
      uploadedToFirebase,
      localPath: `Original Ceremony/youtube_downloads/${filename}`,
      streamUrl: `/api/original-ceremony/youtube?file=${encodeURIComponent(filename)}`,
      downloadUrl: `/api/original-ceremony/youtube?file=${encodeURIComponent(filename)}&download=1`,
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "유튜브 다운로드 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const file = req.nextUrl.searchParams.get("file");
  const bucket = getFirebaseStorageBucket();

  if (!file) {
    const canExtract = hasExtractorBins();
    const fileSet = new Set<string>();

    if (fs.existsSync(DOWNLOAD_DIR)) {
      for (const f of fs.readdirSync(DOWNLOAD_DIR)) {
        if (f.toLowerCase().endsWith(".mp3")) fileSet.add(f);
      }
    }

    if (bucket) {
      try {
        const [remoteFiles] = await bucket.getFiles({ prefix: STORAGE_PREFIX });
        for (const rf of remoteFiles) {
          const name = path.basename(rf.name);
          if (name.toLowerCase().endsWith(".mp3")) fileSet.add(name);
        }
      } catch {
        // ignore storage list failure and fall back to local list
      }
    }

    return NextResponse.json({
      files: Array.from(fileSet).sort(),
      canExtract,
      firebaseConnected: Boolean(bucket),
    });
  }

  const safeFile = path.basename(file);
  const filePath = path.join(DOWNLOAD_DIR, safeFile);
  const isDownload = req.nextUrl.searchParams.get("download") === "1";
  const range = req.headers.get("range");

  // 1) Serve from local disk if present
  if (fs.existsSync(filePath)) {
    const stat = fs.statSync(filePath);
    const fileSize = stat.size;

    if (range && !isDownload) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
        const chunkSize = end - start + 1;
        const stream = fs.createReadStream(filePath, { start, end });
        return new Response(stream as unknown as ReadableStream, {
          status: 206,
          headers: {
            "Content-Range": `bytes ${start}-${end}/${fileSize}`,
            "Accept-Ranges": "bytes",
            "Content-Length": String(chunkSize),
            "Content-Type": "audio/mpeg",
            "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
          },
        });
      }
    }

    const stream = fs.createReadStream(filePath);
    const headers: Record<string, string> = {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(fileSize),
      "Accept-Ranges": "bytes",
      "Cache-Control": isDownload
        ? "no-store"
        : "public, max-age=86400, stale-while-revalidate=604800",
    };
    if (isDownload) {
      headers["Content-Disposition"] =
        `attachment; filename*=UTF-8''${encodeURIComponent(safeFile)}`;
    }
    return new Response(stream as unknown as ReadableStream, {
      status: 200,
      headers,
    });
  }

  // 2) Fallback: stream from Firebase Storage (single metadata lookup)
  if (bucket) {
    try {
      const remoteFile = bucket.file(`${STORAGE_PREFIX}${safeFile}`);
      const [meta] = await remoteFile.getMetadata();
      const fileSize = Number(meta.size || 0);

      if (range && !isDownload && fileSize > 0) {
        const match = /bytes=(\d+)-(\d*)/.exec(range);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
          const chunkSize = end - start + 1;
          const stream = remoteFile.createReadStream({ start, end });
          return new Response(stream as unknown as ReadableStream, {
            status: 206,
            headers: {
              "Content-Range": `bytes ${start}-${end}/${fileSize}`,
              "Accept-Ranges": "bytes",
              "Content-Length": String(chunkSize),
              "Content-Type": "audio/mpeg",
              "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
            },
          });
        }
      }

      const stream = remoteFile.createReadStream();
      const headers: Record<string, string> = {
        "Content-Type": "audio/mpeg",
        "Accept-Ranges": "bytes",
        "Cache-Control": isDownload
          ? "no-store"
          : "public, max-age=86400, stale-while-revalidate=604800",
      };
      if (fileSize > 0) headers["Content-Length"] = String(fileSize);
      if (isDownload) {
        headers["Content-Disposition"] =
          `attachment; filename*=UTF-8''${encodeURIComponent(safeFile)}`;
      }
      return new Response(stream as unknown as ReadableStream, {
        status: 200,
        headers,
      });
    } catch {
      // file does not exist in Firebase Storage
    }
  }

  return new Response("File not found", { status: 404 });
}
