"use client";

export interface BrowserAudioAnalysisResult {
  musicKey: string;
  camelot: string;
  altKey: string;
  bpm: number;
  confidence: number;
  engine: "browser-wasm" | "server";
}

const CAMELOT_MAP: Record<string, string> = {
  "C major": "8B",
  "C# major": "3B",
  "Db major": "3B",
  "D major": "10B",
  "Eb major": "5B",
  "D# major": "5B",
  "E major": "12B",
  "F major": "7B",
  "F# major": "2B",
  "Gb major": "2B",
  "G major": "9B",
  "Ab major": "4B",
  "G# major": "4B",
  "A major": "11B",
  "Bb major": "6B",
  "A# major": "6B",
  "B major": "1B",
  "C minor": "5A",
  "C# minor": "12A",
  "Db minor": "12A",
  "D minor": "7A",
  "Eb minor": "2A",
  "D# minor": "2A",
  "E minor": "9A",
  "F minor": "4A",
  "F# minor": "11A",
  "Gb minor": "11A",
  "G minor": "6A",
  "Ab minor": "1A",
  "G# minor": "1A",
  "A minor": "8A",
  "Bb minor": "3A",
  "A# minor": "3A",
  "B minor": "10A",
};

const RELATIVE_KEY_MAP: Record<string, string> = {
  "C major": "A Minor (8A)",
  "C# major": "Bb Minor (3A)",
  "Db major": "Bb Minor (3A)",
  "D major": "B Minor (10A)",
  "Eb major": "C Minor (5A)",
  "D# major": "C Minor (5A)",
  "E major": "C# Minor (12A)",
  "F major": "D Minor (7A)",
  "F# major": "Eb Minor (2A)",
  "Gb major": "Eb Minor (2A)",
  "G major": "E Minor (9A)",
  "Ab major": "F Minor (4A)",
  "G# major": "F Minor (4A)",
  "A major": "F# Minor (11A)",
  "Bb major": "G Minor (6A)",
  "A# major": "G Minor (6A)",
  "B major": "Ab Minor (1A)",
  "C minor": "Eb Major (5B)",
  "C# minor": "E Major (12B)",
  "Db minor": "E Major (12B)",
  "D minor": "F Major (7B)",
  "Eb minor": "F# Major (2B)",
  "D# minor": "F# Major (2B)",
  "E minor": "G Major (9B)",
  "F minor": "Ab Major (4B)",
  "F# minor": "A Major (11B)",
  "Gb minor": "A Major (11B)",
  "G minor": "Bb Major (6B)",
  "Ab minor": "B Major (1B)",
  "G# minor": "B Major (1B)",
  "A minor": "C Major (8B)",
  "Bb minor": "Db Major (3B)",
  "A# minor": "Db Major (3B)",
  "B minor": "D Major (10B)",
};

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${src}"]`
    );
    if (existing?.dataset.loaded === "true") {
      resolve();
      return;
    }
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error(`Failed to load ${src}`)),
        { once: true }
      );
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let essentiaBrowserPromise: Promise<any> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getBrowserEssentia(): Promise<any> {
  if (essentiaBrowserPromise) return essentiaBrowserPromise;
  essentiaBrowserPromise = (async () => {
    await loadScriptOnce("/essentia/essentia-wasm.web.js");
    await loadScriptOnce("/essentia/essentia.js-core.min.js");

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const win = window as unknown as Record<string, any>;
    const EssentiaWasmFactory = win.EssentiaWASM;
    const EssentiaCtor = win.Essentia;
    if (!EssentiaWasmFactory || !EssentiaCtor) {
      throw new Error("Essentia.js WASM 초기화에 실패했습니다.");
    }

    const wasmModule =
      typeof EssentiaWasmFactory === "function"
        ? await EssentiaWasmFactory({
            locateFile: (p: string) => `/essentia/${p}`,
          })
        : EssentiaWasmFactory;

    if (wasmModule?.ready) {
      await wasmModule.ready;
    }
    return new EssentiaCtor(wasmModule);
  })().catch((err) => {
    essentiaBrowserPromise = null;
    throw err;
  });
  return essentiaBrowserPromise;
}

function formatScale(scale: string): string {
  if (!scale) return "";
  return scale.charAt(0).toUpperCase() + scale.slice(1).toLowerCase();
}

async function decodeMono44100FromUrl(audioUrl: string): Promise<Float32Array> {
  const res = await fetch(audioUrl);
  if (!res.ok) {
    throw new Error(`오디오 다운로드 실패 (${res.status})`);
  }
  const arrayBuf = await res.arrayBuffer();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(arrayBuf);
  } finally {
    void ctx.close().catch(() => {});
  }

  // Resample & mix down to 44100 Hz mono for Essentia KeyExtractor / RhythmExtractor2013
  const targetRate = 44100;
  const maxSeconds = 95;
  const startSec = decoded.duration > 35 ? 15 : 0;
  const renderDuration = Math.min(maxSeconds, Math.max(4, decoded.duration - startSec));
  const frameCount = Math.floor(renderDuration * targetRate);

  const offline = new OfflineAudioContext(1, frameCount, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0, startSec, renderDuration);

  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

export async function analyzeAudioInBrowser(
  audioUrl: string
): Promise<BrowserAudioAnalysisResult> {
  const [essentia, mono44k] = await Promise.all([
    getBrowserEssentia(),
    decodeMono44100FromUrl(audioUrl),
  ]);

  const vec = essentia.arrayToVector(mono44k);
  try {
    // 1. Key detection with Tunebat-aligned profiles (edma, shaath, krumhansl)
    const profiles = [
      { name: "edma", weight: 1.35 },
      { name: "shaath", weight: 1.25 },
      { name: "krumhansl", weight: 1.1 },
      { name: "bgate", weight: 0.95 },
      { name: "temperley", weight: 0.7 },
    ] as const;

    const votes = new Map<
      string,
      { key: string; scale: string; score: number; maxStrength: number }
    >();

    for (const prof of profiles) {
      const res = essentia.KeyExtractor(
        vec,
        true,
        4096,
        4096,
        12,
        3500,
        60,
        25,
        0.2,
        prof.name,
        44100,
        0.0001,
        440,
        "cosine",
        "hann"
      );
      const k = String(res.key);
      const s = formatScale(String(res.scale));
      const st = Number(res.strength || 0);
      const id = `${k} ${s}`;
      const cur = votes.get(id) ?? { key: k, scale: s, score: 0, maxStrength: 0 };
      cur.score += st * prof.weight;
      cur.maxStrength = Math.max(cur.maxStrength, st);
      votes.set(id, cur);
    }

    const ranked = Array.from(votes.values()).sort((a, b) => b.score - a.score);
    const bestKeyObj = ranked[0];
    const otherKeyObj = ranked[1] ?? ranked[0];

    const rawPair = `${bestKeyObj.key} ${bestKeyObj.scale.toLowerCase()}`;
    const musicKey = `${bestKeyObj.key} ${bestKeyObj.scale}`;
    const altRawPair = `${otherKeyObj.key} ${otherKeyObj.scale.toLowerCase()}`;
    const altCamelot = CAMELOT_MAP[altRawPair];
    const altKey =
      otherKeyObj !== bestKeyObj
        ? `${otherKeyObj.key} ${otherKeyObj.scale}${altCamelot ? ` (${altCamelot})` : ""}`
        : RELATIVE_KEY_MAP[rawPair] || "-";
    const camelot = CAMELOT_MAP[rawPair] || "-";
    const confidence = Math.round(
      Math.max(1, Math.min(99, bestKeyObj.maxStrength * 100))
    );

    // 2. BPM via RhythmExtractor2013 (multifeature), matching Tunebat / vocalremover.org
    let bpm = 120;
    try {
      const rhythm = essentia.RhythmExtractor2013(vec, 210, "multifeature", 50);
      const rawBpm = Number(rhythm?.bpm || 0);
      if (typeof rhythm?.ticks?.delete === "function") rhythm.ticks.delete();
      if (typeof rhythm?.estimates?.delete === "function") rhythm.estimates.delete();
      if (typeof rhythm?.bpmIntervals?.delete === "function") rhythm.bpmIntervals.delete();
      if (rawBpm > 0) {
        bpm = Math.round(rawBpm);
      }
    } catch {
      const fallback = essentia.PercivalBpmEstimator(
        vec,
        1024,
        2048,
        128,
        128,
        210,
        50,
        44100
      );
      bpm = Math.round(Number(fallback?.bpm || 120));
    }

    return {
      musicKey,
      camelot,
      altKey,
      bpm,
      confidence,
      engine: "browser-wasm",
    };
  } finally {
    if (typeof vec?.delete === "function") {
      vec.delete();
    }
  }
}
