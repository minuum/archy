import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";

const FFMPEG_BIN = fs.existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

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

export interface AudioAnalysisResult {
  musicKey: string;
  camelot: string;
  altKey: string;
  bpm: number;
  confidence: number;
}

export function hasFfmpegForAnalysis(): boolean {
  try {
    execFileSync(FFMPEG_BIN, ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function decodePcm44100Mono(filePath: string): Float32Array {
  const sampleRate = 44100;
  // Skip quiet 15s intro to analyze the main beat/harmony (75s), falling back to 0s for short clips
  for (const ss of ["15", "0"]) {
    const res = spawnSync(
      FFMPEG_BIN,
      [
        "-v",
        "error",
        "-ss",
        ss,
        "-t",
        "75",
        "-i",
        filePath,
        "-ac",
        "1",
        "-ar",
        String(sampleRate),
        "-f",
        "f32le",
        "pipe:1",
      ],
      { maxBuffer: 64 * 1024 * 1024 }
    );
    if (res.status === 0 && res.stdout && res.stdout.length >= sampleRate * 4 * 4) {
      const buf = res.stdout;
      return new Float32Array(
        buf.buffer,
        buf.byteOffset,
        Math.floor(buf.byteLength / 4)
      );
    }
  }
  throw new Error("오디오 PCM 디코딩에 실패했습니다.");
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedEssentia: any = null;

function getEssentiaInstance() {
  if (cachedEssentia) return cachedEssentia;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { EssentiaWASM, Essentia } = require("essentia.js");
  cachedEssentia = new Essentia(EssentiaWASM);
  return cachedEssentia;
}

function formatScale(scale: string): string {
  if (!scale) return "";
  return scale.charAt(0).toUpperCase() + scale.slice(1).toLowerCase();
}

export function analyzeAudioFile(filePath: string): AudioAnalysisResult {
  const samples = decodePcm44100Mono(filePath);
  const essentia = getEssentiaInstance();
  const vec = essentia.arrayToVector(samples);

  try {
    // Weighted consensus voting across 4 MIR profiles (prevents any single profile bias)
    const profiles = [
      { name: "temperley", weight: 1.15 },
      { name: "krumhansl", weight: 1.1 },
      { name: "bgate", weight: 0.95 },
      { name: "edma", weight: 0.95 },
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
        : "-";
    const camelot = CAMELOT_MAP[rawPair] || "-";
    const confidence = Math.round(
      Math.max(1, Math.min(99, bestKeyObj.maxStrength * 100))
    );

    const bpmRes = essentia.PercivalBpmEstimator(
      vec,
      1024,
      2048,
      128,
      128,
      210,
      50,
      44100
    );
    const bpm = Math.round(bpmRes?.bpm || 120);

    return {
      musicKey,
      camelot,
      altKey,
      bpm,
      confidence,
    };
  } finally {
    if (typeof vec?.delete === "function") {
      vec.delete();
    }
  }
}
