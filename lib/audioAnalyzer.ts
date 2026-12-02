import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";

const FFMPEG_BIN = fs.existsSync("/opt/homebrew/bin/ffmpeg")
  ? "/opt/homebrew/bin/ffmpeg"
  : "ffmpeg";

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];

// Temperley (2007) key profiles — well-suited for modern pop, hip-hop, and electronic
const MAJOR_PROFILE = [
  5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0,
];
const MINOR_PROFILE = [
  5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 2.5, 3.0,
];

// Camelot wheel codes for Major (B) and Minor (A) indexed by pitch class C=0..B=11
const CAMELOT_MAJOR = [
  "8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B",
];
const CAMELOT_MINOR = [
  "5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A",
];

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

function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    const wReStep = Math.cos(step);
    const wImStep = Math.sin(step);
    for (let start = 0; start < n; start += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const idx1 = start + k;
        const idx2 = idx1 + half;
        const tRe = wRe * re[idx2] - wIm * im[idx2];
        const tIm = wRe * im[idx2] + wIm * re[idx2];
        re[idx2] = re[idx1] - tRe;
        im[idx2] = im[idx1] - tIm;
        re[idx1] += tRe;
        im[idx1] += tIm;
        const nextWRe = wRe * wReStep - wIm * wImStep;
        wIm = wRe * wImStep + wIm * wReStep;
        wRe = nextWRe;
      }
    }
  }
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-12 ? num / den : 0;
}

function decodePcmMono(filePath: string): Float32Array {
  const sampleRate = 22050;
  // Try skipping first 10s intro to capture the main harmonic section; fall back to 0s for short clips
  for (const ss of ["10", "0"]) {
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

function estimateKey(samples: Float32Array, sampleRate = 22050): {
  musicKey: string;
  camelot: string;
  altKey: string;
  confidence: number;
} {
  const fftSize = 4096;
  const hopSize = 2048;
  const hann = new Float64Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  // Precompute bin -> pitch class weights (60 Hz .. 2000 Hz)
  const minBin = Math.max(1, Math.floor((60 * fftSize) / sampleRate));
  const maxBin = Math.min(fftSize / 2 - 1, Math.ceil((2000 * fftSize) / sampleRate));
  const binMidi = new Float64Array(maxBin + 1);
  const binWeight = new Float64Array(maxBin + 1);
  for (let k = minBin; k <= maxBin; k++) {
    const freq = (k * sampleRate) / fftSize;
    binMidi[k] = 69 + 12 * Math.log2(freq / 440);
    // Slight emphasis on bass/mid-low harmonic region (80-400 Hz)
    binWeight[k] = freq < 420 ? 1.25 : 1.0;
  }

  const globalChroma = new Array<number>(12).fill(0);
  const frameChroma = new Array<number>(12).fill(0);
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);

  let frameCount = 0;
  for (let offset = 0; offset + fftSize <= samples.length; offset += hopSize) {
    for (let i = 0; i < fftSize; i++) {
      re[i] = samples[offset + i] * hann[i];
      im[i] = 0;
    }
    fftInPlace(re, im);

    frameChroma.fill(0);
    for (let k = minBin; k <= maxBin; k++) {
      const mag2 = re[k] * re[k] + im[k] * im[k];
      if (mag2 <= 1e-10) continue;
      const mag = Math.sqrt(mag2) * binWeight[k];
      const midi = binMidi[k];
      const nearest = Math.round(midi);
      const diff = midi - nearest;
      // Tight Gaussian window around semitone center
      const semitoneMatch = Math.exp(-(diff * diff) / (2 * 0.25 * 0.25));
      const pc = ((nearest % 12) + 12) % 12;
      frameChroma[pc] += mag * semitoneMatch;
    }

    // L2-normalize each frame so loud drum hits don't dominate
    let norm = 0;
    for (let p = 0; p < 12; p++) norm += frameChroma[p] * frameChroma[p];
    norm = Math.sqrt(norm);
    if (norm > 1e-6) {
      for (let p = 0; p < 12; p++) {
        globalChroma[p] += frameChroma[p] / norm;
      }
      frameCount++;
    }
  }

  if (frameCount === 0) {
    return { musicKey: "-", camelot: "-", altKey: "-", confidence: 0 };
  }

  const candidates: Array<{
    name: string;
    camelot: string;
    score: number;
  }> = [];

  for (let root = 0; root < 12; root++) {
    const rotated = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotated[i] = globalChroma[(root + i) % 12];
    }
    candidates.push({
      name: `${NOTE_NAMES[root]} Major`,
      camelot: CAMELOT_MAJOR[root],
      score: pearson(rotated, MAJOR_PROFILE),
    });
    candidates.push({
      name: `${NOTE_NAMES[root]} Minor`,
      camelot: CAMELOT_MINOR[root],
      score: pearson(rotated, MINOR_PROFILE),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const second = candidates[1];
  const margin = Math.max(0, best.score - second.score);
  const confidence = Math.round(
    Math.max(45, Math.min(99, best.score * 65 + margin * 180))
  );

  return {
    musicKey: best.name,
    camelot: best.camelot,
    altKey: second.name,
    confidence,
  };
}

function estimateBpm(samples: Float32Array, sampleRate = 22050): number {
  const hop = 512; // ~43.066 Hz envelope rate
  const envRate = sampleRate / hop;
  const numFrames = Math.floor(samples.length / hop);
  if (numFrames < 200) return 120;

  const logE = new Float64Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i++) {
      const s = samples[base + i];
      sum += s * s;
    }
    logE[f] = Math.log1p(1000 * (sum / hop));
  }

  const onset = new Float64Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    const d = logE[f] - logE[f - 1];
    onset[f] = d > 0 ? d : 0;
  }

  const minBpm = 70;
  const maxBpm = 175;
  let bestBpm = 120;
  let bestScore = -1;

  for (let bpm = minBpm; bpm <= maxBpm; bpm++) {
    const lag = Math.round((60 * envRate) / bpm);
    let ac = 0;
    const limit = numFrames - lag;
    for (let i = 0; i < limit; i++) {
      ac += onset[i] * onset[i + lag];
    }
    // Gentle Gaussian prior around 118 BPM to reduce octave (half/double) ambiguity
    const prior = Math.exp(-Math.pow((bpm - 118) / 48, 2));
    const score = (ac / limit) * (0.85 + 0.15 * prior);
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }

  return bestBpm;
}

export function analyzeAudioFile(filePath: string): AudioAnalysisResult {
  const samples = decodePcmMono(filePath);
  const keyRes = estimateKey(samples);
  const bpm = estimateBpm(samples);
  return {
    musicKey: keyRes.musicKey,
    camelot: keyRes.camelot,
    altKey: keyRes.altKey,
    bpm,
    confidence: keyRes.confidence,
  };
}
