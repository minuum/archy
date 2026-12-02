import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";

const COVER_FILES: Record<string, { file: string; mime: string; outName: string }> = {
  album: {
    file: "Original Ceremony/KakaoTalk_Photo_2026-11-13-22-12-14.jpeg",
    mime: "image/jpeg",
    outName: "Original_Ceremony_Album_Cover.jpeg",
  },
  poster: {
    file: "Original Ceremony/cover_poster.jpg",
    mime: "image/jpeg",
    outName: "Original_Ceremony_Poster_Cover.jpg",
  },
  banner: {
    file: "Original Ceremony/cover_logo.png",
    mime: "image/png",
    outName: "Original_Ceremony_Banner.png",
  },
};

export async function GET(req: NextRequest) {
  const variant = req.nextUrl.searchParams.get("variant") ?? "album";
  const entry = COVER_FILES[variant] ?? COVER_FILES.album;
  const filePath = path.resolve(process.cwd(), entry.file);

  if (!fs.existsSync(filePath)) {
    return new Response("Cover image not found", { status: 404 });
  }

  const stat = fs.statSync(filePath);
  const stream = fs.createReadStream(filePath);
  const isDownload = req.nextUrl.searchParams.get("download") === "1";

  const headers: Record<string, string> = {
    "Content-Type": entry.mime,
    "Content-Length": String(stat.size),
    "Cache-Control": "public, max-age=3600",
  };

  if (isDownload) {
    headers["Content-Disposition"] = `attachment; filename="${entry.outName}"`;
  }

  return new Response(stream as unknown as ReadableStream, {
    status: 200,
    headers,
  });
}

