import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { ORIGINAL_CEREMONY_TRACKS } from "@/lib/originalCeremonyData";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const track = ORIGINAL_CEREMONY_TRACKS.find((t) => t.slug === slug);
  if (!track) {
    return new Response("Track not found", { status: 404 });
  }

  const filePath = path.resolve(process.cwd(), track.relativeFile);
  if (!fs.existsSync(filePath)) {
    return new Response("Audio file missing on disk", { status: 404 });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const isDownload = req.nextUrl.searchParams.get("download") === "1";
  const downloadName = encodeURIComponent(
    `${track.slug}. ${track.title} - ${track.artistsLine}.mp3`
  );

  const range = req.headers.get("range");
  if (range && !isDownload) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || start > end) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileSize}` },
        });
      }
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
    headers["Content-Disposition"] = `attachment; filename*=UTF-8''${downloadName}`;
  }

  return new Response(stream as unknown as ReadableStream, {
    status: 200,
    headers,
  });
}

