import { NextRequest, NextResponse } from "next/server";

interface ParsedTrackCandidate {
  title: string;
  artistsLine: string;
  genre: string;
  bpm: number;
  musicKey: string;
  lyrics: string;
  youtubeUrl?: string;
  audioUrl?: string;
}

const RAP_NAME_MAP: Record<string, string> = {
  이민우: "EIN",
  이지연: "Leejibye",
  김수아: "Cucumberkim",
  이용륜: "7297",
  안지우: "지우 안",
  황주호: "katari",
  남현준: "현준남",
  송유담: "YD",
  문규현: "한규현",
};

function mapArtistsList(names: string[]): string {
  const mapped = names
    .map((n) => RAP_NAME_MAP[n.trim()] || n.trim())
    .filter(Boolean);
  if (!mapped.includes("EIN")) mapped.unshift("EIN");
  else {
    const rest = mapped.filter((m) => m !== "EIN");
    return ["EIN", ...rest].join(", ");
  }
  return Array.from(new Set(mapped)).join(", ");
}

function isYoutubeLink(url: string): boolean {
  return /https?:\/\/(www\.)?(youtu\.be|youtube\.com)\//i.test(url);
}

function isAudioLink(url: string): boolean {
  return (
    /\.(mp3|wav|m4a|aac|flac|ogg)(\?|$)/i.test(url) ||
    /prod-files-secure\.s3\.|amazonaws\.com\/.*\.(mp3|wav|m4a|aac|flac|ogg)/i.test(url)
  );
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
          properties?: Record<
            string,
            {
              type?: string;
              title?: unknown[];
              multi_select?: Array<{ name?: string }>;
              url?: string | null;
            }
          >;
        };
        const blocksJson = (await blocksRes.json()) as {
          results?: Array<{ type: string; [key: string]: unknown }>;
        };

        let pageTitle = "Notion Page";
        const withNames: string[] = [];
        const genreNames: string[] = [];
        let propYoutubeUrl = "";
        let propAudioUrl = "";

        for (const [propName, prop] of Object.entries(pageJson.properties ?? {})) {
          if (prop?.type === "title" && Array.isArray(prop.title)) {
            pageTitle = richTextToPlain(prop.title) || pageTitle;
          } else if (prop?.type === "multi_select" && Array.isArray(prop.multi_select)) {
            if (/with|feat|아티스트|참여/i.test(propName)) {
              for (const item of prop.multi_select) {
                if (item.name) withNames.push(item.name);
              }
            } else if (/장르|genre/i.test(propName)) {
              for (const item of prop.multi_select) {
                if (item.name) genreNames.push(item.name);
              }
            }
          } else if (prop?.type === "url" && prop.url) {
            if (isYoutubeLink(prop.url) && !propYoutubeUrl) propYoutubeUrl = prop.url;
            else if (isAudioLink(prop.url) && !propAudioUrl) propAudioUrl = prop.url;
          }
        }

        const lines: string[] = [];
        const audioUrls: string[] = propAudioUrl ? [propAudioUrl] : [];
        const youtubeUrls: string[] = propYoutubeUrl ? [propYoutubeUrl] : [];

        for (const block of blocksJson.results ?? []) {
          const content = block[block.type] as
            | {
                rich_text?: unknown[];
                type?: string;
                file?: { url?: string };
                external?: { url?: string };
                url?: string;
              }
            | undefined;

          if (content?.rich_text) {
            const txt = richTextToPlain(content.rich_text);
            lines.push(txt);
            const urlMatch = txt.match(/https?:\/\/\S+/i);
            if (urlMatch) {
              if (isYoutubeLink(urlMatch[0])) youtubeUrls.push(urlMatch[0]);
              else if (isAudioLink(urlMatch[0])) audioUrls.push(urlMatch[0]);
            }
          }

          if (block.type === "audio" || block.type === "file") {
            const mediaUrl = content?.file?.url || content?.external?.url;
            if (mediaUrl) audioUrls.push(mediaUrl);
          } else if (
            (block.type === "video" ||
              block.type === "embed" ||
              block.type === "bookmark") &&
            (content?.url || content?.external?.url)
          ) {
            const linkUrl = content?.url || content?.external?.url || "";
            if (isYoutubeLink(linkUrl)) youtubeUrls.push(linkUrl);
            else if (isAudioLink(linkUrl)) audioUrls.push(linkUrl);
          }
        }

        const parsedTracks = parseLinesToTracks(pageTitle, lines).map((t, idx) => ({
          ...t,
          artistsLine:
            withNames.length > 0 && t.artistsLine === "EIN"
              ? mapArtistsList(withNames)
              : t.artistsLine,
          genre: genreNames.length > 0 ? genreNames.join(" / ") : t.genre,
          youtubeUrl: youtubeUrls[idx] || youtubeUrls[0] || "",
          audioUrl: audioUrls[idx] || audioUrls[0] || "",
        }));

        return NextResponse.json({
          source: "notion-api",
          pageTitle,
          tracks: parsedTracks,
          rawLines: lines,
          audioUrls,
          youtubeUrls,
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
              properties?: { title?: unknown[]; source?: unknown[] };
              format?: { display_source?: string };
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
            "비공개 노션 페이지입니다. 노션에서 '웹에 게시'를 켜거나, Render 환경변수에 NOTION_TOKEN을 추가해 주세요.",
        },
        { status: 403 }
      );
    }

    const pageTitle = richTextToPlain(rootVal.properties?.title) || "Notion Page";
    const lines: string[] = [];
    const audioUrls: string[] = [];
    const youtubeUrls: string[] = [];

    for (const [id, entry] of Object.entries(blocks)) {
      if (id === pageId) continue;
      const val = entry?.value;
      if (!val) continue;

      if (val.properties?.title) {
        const text = richTextToPlain(val.properties.title);
        if (text) {
          lines.push(text);
          const urlMatch = text.match(/https?:\/\/\S+/i);
          if (urlMatch) {
            if (isYoutubeLink(urlMatch[0])) youtubeUrls.push(urlMatch[0]);
            else if (isAudioLink(urlMatch[0])) audioUrls.push(urlMatch[0]);
          }
        }
      }

      const sourceUrl =
        val.format?.display_source || richTextToPlain(val.properties?.source);
      if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
        if (val.type === "audio" || val.type === "file" || isAudioLink(sourceUrl)) {
          audioUrls.push(sourceUrl);
        } else if (isYoutubeLink(sourceUrl)) {
          youtubeUrls.push(sourceUrl);
        }
      }
    }

    const parsedTracks = parseLinesToTracks(pageTitle, lines).map((t, idx) => ({
      ...t,
      youtubeUrl: youtubeUrls[idx] || youtubeUrls[0] || "",
      audioUrl: audioUrls[idx] || audioUrls[0] || "",
    }));

    return NextResponse.json({
      source: "notion-public",
      pageTitle,
      tracks: parsedTracks,
      rawLines: lines,
      audioUrls,
      youtubeUrls,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "노션 파싱 중 오류가 발생했습니다." },
      { status: 500 }
    );
  }
}
