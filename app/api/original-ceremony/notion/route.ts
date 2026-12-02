import { NextRequest, NextResponse } from "next/server";

interface ParsedTrackCandidate {
  title: string;
  artistsLine: string;
  genre: string;
  bpm: number;
  musicKey: string;
  lyrics: string;
}

function extractNotionPageId(input: string): string | null {
  const cleaned = input.trim();
  // Match 32-hex ID (with or without hyphens)
  const hyphenMatch = cleaned.match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i
  );
  if (hyphenMatch) return hyphenMatch[1].toLowerCase();

  const hexMatch = cleaned.match(/([0-9a-f]{32})/i);
  if (!hexMatch) return null;
  const h = hexMatch[1].toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function parseLinesToTracks(pageTitle: string, lines: string[]): ParsedTrackCandidate[] {
  const tracks: ParsedTrackCandidate[] = [];
  let current: ParsedTrackCandidate | null = null;

  const trackHeaderRe = /^(?:\d{1,2}[.)]\s*|#\d+\s+)(.+)$/;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      if (current && current.lyrics) current.lyrics += "\n";
      continue;
    }

    const headerMatch = trimmed.match(trackHeaderRe);
    if (headerMatch && trimmed.length < 100) {
      if (current) {
        current.lyrics = current.lyrics.trim();
        tracks.push(current);
      }
      const rest = headerMatch[1].trim();
      // Try splitting "Title - Artists" or "Title (Artists)"
      const dashParts = rest.split(/\s+[-—|]\s+/);
      const title = dashParts[0]?.trim() || rest;
      const artistsLine = dashParts[1]?.trim() || "EIN";
      current = {
        title,
        artistsLine,
        genre: "Hip-Hop / Electronic",
        bpm: 120,
        musicKey: "-",
        lyrics: "",
      };
    } else if (current) {
      current.lyrics += (current.lyrics ? "\n" : "") + trimmed;
    }
  }

  if (current) {
    current.lyrics = current.lyrics.trim();
    tracks.push(current);
  }

  if (tracks.length === 0 && lines.some((l) => l.trim())) {
    tracks.push({
      title: pageTitle || "Untitled Notion Track",
      artistsLine: "EIN",
      genre: "Hip-Hop / Electronic",
      bpm: 120,
      musicKey: "-",
      lyrics: lines.join("\n").trim(),
    });
  }

  return tracks;
}

function richTextToPlain(richText: unknown): string {
  if (!Array.isArray(richText)) return "";
  return richText
    .map((chunk) => {
      if (Array.isArray(chunk) && typeof chunk[0] === "string") return chunk[0];
      if (chunk && typeof chunk === "object" && "plain_text" in chunk) {
        return String((chunk as { plain_text?: unknown }).plain_text ?? "");
      }
      return "";
    })
    .join("");
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { url?: string; rawText?: string };

    if (body.rawText && body.rawText.trim()) {
      const lines = body.rawText.split(/\r?\n/);
      const tracks = parseLinesToTracks("Notion Import", lines);
      return NextResponse.json({
        source: "text",
        pageTitle: "Notion Import",
        tracks,
        rawLines: lines,
      });
    }

    const url = body.url?.trim();
    if (!url) {
      return NextResponse.json(
        { error: "노션 링크(URL) 또는 텍스트를 입력해주세요." },
        { status: 400 }
      );
    }

    const pageId = extractNotionPageId(url);
    if (!pageId) {
      return NextResponse.json(
        { error: "올바른 노션 페이지 URL/ID를 찾을 수 없습니다." },
        { status: 400 }
      );
    }

    // 1) Official Notion API if NOTION_TOKEN is set
    const token = process.env.NOTION_TOKEN || process.env.NOTION_API_KEY;
    if (token) {
      const [pageRes, blocksRes] = await Promise.all([
        fetch(`https://api.notion.com/v1/pages/${pageId}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Notion-Version": "2022-06-28",
          },
        }),
        fetch(`https://api.notion.com/v1/blocks/${pageId}/children?page_size=100`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "Notion-Version": "2022-06-28",
          },
        }),
      ]);

      if (pageRes.ok && blocksRes.ok) {
        const pageJson = (await pageRes.json()) as {
          properties?: Record<string, { type?: string; title?: unknown[] }>;
        };
        const blocksJson = (await blocksRes.json()) as {
          results?: Array<{ type: string; [key: string]: unknown }>;
        };

        let pageTitle = "Notion Page";
        for (const prop of Object.values(pageJson.properties ?? {})) {
          if (prop?.type === "title" && Array.isArray(prop.title)) {
            pageTitle = richTextToPlain(prop.title) || pageTitle;
            break;
          }
        }

        const lines: string[] = [];
        for (const block of blocksJson.results ?? []) {
          const content = block[block.type] as { rich_text?: unknown[] } | undefined;
          if (content?.rich_text) {
            lines.push(richTextToPlain(content.rich_text));
          }
        }

        return NextResponse.json({
          source: "notion-api",
          pageTitle,
          tracks: parseLinesToTracks(pageTitle, lines),
          rawLines: lines,
        });
      }
    }

    // 2) Fallback: Public Notion page via loadPageChunk
    const chunkRes = await fetch("https://www.notion.so/api/v3/loadPageChunk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageId,
        limit: 100,
        cursor: { stack: [] },
        chunkNumber: 0,
        verticalColumns: false,
      }),
    });

    if (!chunkRes.ok) {
      return NextResponse.json(
        {
          error:
            "비공개 노션 페이지이거나 직접 접근이 차단되었습니다. 노션에서 '웹에 게시'를 켜거나, 아래 텍스트 붙여넣기 / 채팅으로 링크를 전달해 주세요.",
        },
        { status: 403 }
      );
    }

    const chunkJson = (await chunkRes.json()) as {
      recordMap?: {
        block?: Record<
          string,
          {
            value?: {
              type?: string;
              properties?: { title?: unknown[] };
            };
          }
        >;
      };
    };

    const blocks = chunkJson.recordMap?.block ?? {};
    const rootVal = blocks[pageId]?.value;
    if (!rootVal) {
      return NextResponse.json(
        {
          error:
            "비공개 노션 페이지입니다. 노션에서 '웹에 게시'를 켜거나, 채팅으로 노션 링크를 주시면 바로 불러와 드릴게요.",
        },
        { status: 403 }
      );
    }

    const pageTitle = richTextToPlain(rootVal.properties?.title) || "Notion Page";
    const lines: string[] = [];
    for (const [id, entry] of Object.entries(blocks)) {
      if (id === pageId) continue;
      const val = entry?.value;
      if (!val?.properties?.title) continue;
      const text = richTextToPlain(val.properties.title);
      if (text) lines.push(text);
    }

    return NextResponse.json({
      source: "notion-public",
      pageTitle,
      tracks: parseLinesToTracks(pageTitle, lines),
      rawLines: lines,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "노션 파싱 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
