import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { getFirebaseStorageBucket } from "@/lib/firebaseAdmin";

const SYNC_OBJECT_PATH = "original-ceremony/state/archy_sync.json";
const LOCAL_FALLBACK_PATH = path.resolve(
  process.cwd(),
  "Original Ceremony/.archy_sync.json"
);

export interface ArchyCloudState {
  eps?: unknown[];
  epTracks?: Record<string, unknown[]>;
  abLoops?: Record<string, unknown>;
  ceremonyNotes?: Record<string, string>;
  updatedAt?: number;
}

async function readCloudState(): Promise<ArchyCloudState | null> {
  const bucket = getFirebaseStorageBucket();
  if (bucket) {
    try {
      const file = bucket.file(SYNC_OBJECT_PATH);
      const [buf] = await file.download();
      return JSON.parse(buf.toString("utf8")) as ArchyCloudState;
    } catch {
      return null;
    }
  }

  if (fs.existsSync(LOCAL_FALLBACK_PATH)) {
    try {
      return JSON.parse(
        fs.readFileSync(LOCAL_FALLBACK_PATH, "utf8")
      ) as ArchyCloudState;
    } catch {
      return null;
    }
  }
  return null;
}

async function writeCloudState(state: ArchyCloudState): Promise<boolean> {
  const payload = JSON.stringify(state);
  const bucket = getFirebaseStorageBucket();
  if (bucket) {
    const file = bucket.file(SYNC_OBJECT_PATH);
    await file.save(payload, {
      contentType: "application/json; charset=utf-8",
      metadata: { cacheControl: "no-store" },
    });
    return true;
  }

  fs.mkdirSync(path.dirname(LOCAL_FALLBACK_PATH), { recursive: true });
  fs.writeFileSync(LOCAL_FALLBACK_PATH, payload, "utf8");
  return false;
}

export async function GET() {
  try {
    const state = await readCloudState();
    return NextResponse.json(
      { ok: true, state },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "동기화 상태 조회 실패",
      },
      { status: 500 }
    );
  }
}

const DEFAULT_KARMA_LYRICS = "What Else\nWhat Else\nWhat Else\nWhat Else";

function mergeTrackLists(
  existingList: unknown[] | undefined,
  incomingList: unknown[] | undefined
): unknown[] | undefined {
  if (!incomingList) return existingList;
  if (!existingList) return incomingList;

  const existingById = new Map<string, Record<string, unknown>>();
  for (const item of existingList) {
    if (item && typeof item === "object" && "id" in item) {
      existingById.set(String((item as { id: unknown }).id), item as Record<string, unknown>);
    }
  }

  return incomingList.map((item) => {
    if (!item || typeof item !== "object" || !("id" in item)) return item;
    const inc = item as Record<string, unknown>;
    const prev = existingById.get(String(inc.id));
    if (!prev) return item;

    const prevLyrics = typeof prev.lyrics === "string" ? prev.lyrics.trim() : "";
    const incLyrics = typeof inc.lyrics === "string" ? inc.lyrics.trim() : "";
    if (
      prevLyrics &&
      prevLyrics !== DEFAULT_KARMA_LYRICS &&
      (!incLyrics || incLyrics === DEFAULT_KARMA_LYRICS)
    ) {
      return { ...inc, lyrics: prev.lyrics };
    }
    return item;
  });
}

export async function POST(req: NextRequest) {
  try {
    const incoming = (await req.json()) as ArchyCloudState;
    const existing = (await readCloudState()) ?? {};

    const mergedEpTracks: Record<string, unknown[]> = {
      ...(existing.epTracks ?? {}),
    };
    if (incoming.epTracks) {
      for (const [epId, list] of Object.entries(incoming.epTracks)) {
        mergedEpTracks[epId] =
          mergeTrackLists(existing.epTracks?.[epId], list) ?? list;
      }
    }

    const merged: ArchyCloudState = {
      eps: incoming.eps ?? existing.eps,
      epTracks: mergedEpTracks,
      abLoops: incoming.abLoops ?? existing.abLoops,
      ceremonyNotes: {
        ...(existing.ceremonyNotes ?? {}),
        ...(incoming.ceremonyNotes ?? {}),
      },
      updatedAt: Date.now(),
    };

    const firebaseSaved = await writeCloudState(merged);
    return NextResponse.json({
      ok: true,
      firebaseSaved,
      updatedAt: merged.updatedAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "동기화 저장 실패",
      },
      { status: 500 }
    );
  }
}
