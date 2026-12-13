export type VelocityCurveMode = "smooth" | "linear" | "step";

export interface VelocityPoint {
  id: string;
  /** Position in source video time (seconds), sorted ascending. */
  time: number;
  /** Playback speed multiplier, clamped to [MIN_VELOCITY_SPEED, MAX_VELOCITY_SPEED]. */
  speed: number;
}

export interface BeatMark {
  id: string;
  /** Timestamp on the timeline (seconds). */
  time: number;
}

export type VelocityPresetId =
  | "flat"
  | "flash-in"
  | "beat-drop"
  | "montage"
  | "slow-dip";

export const MIN_VELOCITY_SPEED = 0.1;
export const MAX_VELOCITY_SPEED = 5.0;

export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.round(Math.max(MIN_VELOCITY_SPEED, Math.min(MAX_VELOCITY_SPEED, speed)) * 100) / 100;
}

export function clampTime(time: number, duration: number): number {
  const safeDuration = Math.max(0.1, Number.isFinite(duration) ? duration : 0.1);
  if (!Number.isFinite(time)) return 0;
  return Math.max(0, Math.min(safeDuration, time));
}

export function sortVelocityPoints(points: VelocityPoint[]): VelocityPoint[] {
  return [...points].sort((a, b) => a.time - b.time);
}

export function createDefaultVelocityPoints(duration: number): VelocityPoint[] {
  const d = Math.max(1, Number.isFinite(duration) ? duration : 6);
  return [
    { id: "vp-start", time: 0, speed: 1.0 },
    { id: "vp-mid", time: Number((d * 0.5).toFixed(3)), speed: 1.0 },
    { id: "vp-end", time: Number(d.toFixed(3)), speed: 1.0 },
  ];
}

/**
 * Evaluates playback speed at any source-video timestamp `timeSec`.
 * Smooth mode uses cosine/cubic ease-in-out between neighboring keyframes
 * so ramps feel like Alight Motion / CapCut velocity graphs without overshooting below 0.1x.
 */
export function evaluateVelocityAtTime(
  rawPoints: VelocityPoint[],
  timeSec: number,
  mode: VelocityCurveMode = "smooth",
): number {
  if (!rawPoints.length) return 1.0;
  const points = sortVelocityPoints(rawPoints);
  if (points.length === 1 || timeSec <= points[0].time) {
    return clampSpeed(points[0].speed);
  }
  const last = points[points.length - 1];
  if (timeSec >= last.time) {
    return clampSpeed(last.speed);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (timeSec >= a.time && timeSec <= b.time) {
      const span = b.time - a.time;
      if (span <= 1e-6) return clampSpeed(b.speed);
      const u = (timeSec - a.time) / span;
      if (mode === "step") {
        return clampSpeed(a.speed);
      }
      if (mode === "linear") {
        return clampSpeed(a.speed + (b.speed - a.speed) * u);
      }
      // Smooth S-curve (Hermite / smoothstep) prevents overshoot while giving punchy ramps
      const eased = u * u * (3 - 2 * u);
      return clampSpeed(a.speed + (b.speed - a.speed) * eased);
    }
  }

  return clampSpeed(last.speed);
}

/**
 * Numerically integrates `dt_out = dt_src / speed(t_src)` across the clip
 * to compute the exact output duration after applying a velocity graph.
 */
export function computeVelocityOutputDuration(
  points: VelocityPoint[],
  sourceDuration: number,
  mode: VelocityCurveMode = "smooth",
  steps = 240,
): number {
  const safeDuration = Math.max(0.1, sourceDuration);
  const n = Math.max(24, steps);
  const dt = safeDuration / n;
  let totalOut = 0;
  for (let i = 0; i < n; i++) {
    const mid = (i + 0.5) * dt;
    const speed = Math.max(MIN_VELOCITY_SPEED, evaluateVelocityAtTime(points, mid, mode));
    totalOut += dt / speed;
  }
  return Math.max(0.1, totalOut);
}

export interface VelocityTimeLookup {
  outputDuration: number;
  sourceDuration: number;
  /** Cumulative output time at uniform source-time slices. */
  outTimes: Float64Array;
  srcStep: number;
}

export function buildVelocityTimeLookup(
  points: VelocityPoint[],
  sourceDuration: number,
  mode: VelocityCurveMode = "smooth",
  steps = 240,
): VelocityTimeLookup {
  const safeDuration = Math.max(0.1, sourceDuration);
  const n = Math.max(24, steps);
  const srcStep = safeDuration / n;
  const outTimes = new Float64Array(n + 1);
  let accum = 0;
  outTimes[0] = 0;
  for (let i = 0; i < n; i++) {
    const mid = (i + 0.5) * srcStep;
    const speed = Math.max(MIN_VELOCITY_SPEED, evaluateVelocityAtTime(points, mid, mode));
    accum += srcStep / speed;
    outTimes[i + 1] = accum;
  }
  return {
    outputDuration: Math.max(0.1, accum),
    sourceDuration: safeDuration,
    outTimes,
    srcStep,
  };
}

/**
 * Maps an output timeline timestamp (seconds) back to the exact source video timestamp (seconds).
 */
export function mapOutputTimeToSourceTime(
  lookup: VelocityTimeLookup,
  outputTimeSec: number,
): number {
  if (outputTimeSec <= 0) return 0;
  if (outputTimeSec >= lookup.outputDuration) return lookup.sourceDuration;

  const arr = lookup.outTimes;
  let lo = 0;
  let hi = arr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= outputTimeSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const segStart = arr[lo];
  const segEnd = arr[hi];
  const frac = segEnd > segStart ? (outputTimeSec - segStart) / (segEnd - segStart) : 0;
  return Math.min(lookup.sourceDuration, (lo + frac) * lookup.srcStep);
}

/**
 * Maps a source video timestamp back to its position in the velocity-remapped output timeline.
 */
export function mapSourceTimeToOutputTime(
  lookup: VelocityTimeLookup,
  sourceTimeSec: number,
): number {
  if (sourceTimeSec <= 0) return 0;
  if (sourceTimeSec >= lookup.sourceDuration) return lookup.outputDuration;
  const idxFloat = sourceTimeSec / lookup.srcStep;
  const lo = Math.min(lookup.outTimes.length - 2, Math.max(0, Math.floor(idxFloat)));
  const frac = idxFloat - lo;
  return lookup.outTimes[lo] + (lookup.outTimes[lo + 1] - lookup.outTimes[lo]) * frac;
}

/**
 * Snaps a candidate timestamp to the nearest beat mark when within `thresholdSec`.
 */
export function snapTimeToBeat(
  timeSec: number,
  beats: BeatMark[],
  thresholdSec = 0.14,
): { time: number; snappedBeatId: string | null } {
  let closestBeat: BeatMark | null = null;
  let closestDist = thresholdSec;
  for (const beat of beats) {
    const dist = Math.abs(beat.time - timeSec);
    if (dist <= closestDist) {
      closestDist = dist;
      closestBeat = beat;
    }
  }
  if (closestBeat) {
    return { time: closestBeat.time, snappedBeatId: closestBeat.id };
  }
  return { time: timeSec, snappedBeatId: null };
}

/**
 * Computes normalized [0..1] peak amplitude bars from mono/channel PCM samples for compact waveform rendering.
 */
export function computeWaveformPeaks(
  samples: Float32Array,
  bucketCount = 120,
): number[] {
  const count = Math.max(8, Math.floor(bucketCount));
  if (!samples || samples.length === 0) {
    return Array.from({ length: count }, () => 0.08);
  }
  const blockSize = Math.max(1, Math.floor(samples.length / count));
  const raw = new Array<number>(count);
  let maxPeak = 0.001;

  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    const end = i === count - 1 ? samples.length : Math.min(samples.length, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(samples[j]);
      if (abs > peak) peak = abs;
    }
    raw[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }

  return raw.map((val) => Math.max(0.06, Math.min(1, Number((val / maxPeak).toFixed(3)))));
}

/**
 * Onset / transient energy beat detector on PCM samples.
 * Detects rhythmic bass/kick peaks separated by at least `minGapSec`.
 */
export function detectAudioBeats(
  samples: Float32Array,
  sampleRate: number,
  options?: {
    offsetSec?: number;
    maxDurationSec?: number;
    minGapSec?: number;
    maxBeats?: number;
  },
): BeatMark[] {
  if (!samples || samples.length === 0 || sampleRate <= 0) return [];
  const offsetSec = Math.max(0, options?.offsetSec ?? 0);
  const totalSec = samples.length / sampleRate;
  const maxDurationSec = Math.min(
    Math.max(0.5, options?.maxDurationSec ?? totalSec),
    Math.max(0, totalSec - offsetSec),
  );
  if (maxDurationSec <= 0.2) return [];

  const minGapSec = Math.max(0.18, options?.minGapSec ?? 0.34);
  const maxBeats = Math.max(4, options?.maxBeats ?? 32);

  const windowSec = 0.04;
  const hopSec = 0.02;
  const winSamples = Math.max(64, Math.floor(sampleRate * windowSec));
  const hopSamples = Math.max(32, Math.floor(sampleRate * hopSec));
  const startSample = Math.floor(offsetSec * sampleRate);
  const endSample = Math.min(samples.length, Math.floor((offsetSec + maxDurationSec) * sampleRate));

  const energies: Array<{ time: number; energy: number }> = [];
  for (let pos = startSample; pos + winSamples <= endSample; pos += hopSamples) {
    let sumSq = 0;
    for (let i = 0; i < winSamples; i++) {
      const v = samples[pos + i];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / winSamples);
    energies.push({ time: (pos - startSample) / sampleRate, energy: rms });
  }
  if (energies.length < 3) return [];

  // Compute local energy contrast (onset strength)
  const localRadius = 10; // ±0.2s
  const candidates: Array<{ time: number; score: number }> = [];
  let maxEnergy = 0.0001;
  for (const e of energies) {
    if (e.energy > maxEnergy) maxEnergy = e.energy;
  }

  for (let i = 1; i < energies.length - 1; i++) {
    const curr = energies[i].energy;
    if (curr < maxEnergy * 0.24) continue;
    if (curr < energies[i - 1].energy || curr < energies[i + 1].energy) continue;

    let localSum = 0;
    let localCount = 0;
    for (let k = Math.max(0, i - localRadius); k <= Math.min(energies.length - 1, i + localRadius); k++) {
      localSum += energies[k].energy;
      localCount++;
    }
    const localAvg = localSum / Math.max(1, localCount);
    const ratio = curr / Math.max(0.0001, localAvg);
    if (ratio >= 1.28) {
      candidates.push({ time: energies[i].time, score: curr * ratio });
    }
  }

  // Pick strongest peaks while enforcing minGapSec spacing
  candidates.sort((a, b) => b.score - a.score);
  const accepted: number[] = [];
  for (const cand of candidates) {
    if (accepted.length >= maxBeats) break;
    if (accepted.every((t) => Math.abs(t - cand.time) >= minGapSec)) {
      accepted.push(Number(cand.time.toFixed(3)));
    }
  }

  accepted.sort((a, b) => a - b);
  return accepted.map((time, idx) => ({
    id: `beat-auto-${idx}-${Math.round(time * 1000)}`,
    time,
  }));
}

export function buildVelocityPresetPoints(
  presetId: VelocityPresetId,
  duration: number,
): VelocityPoint[] {
  const d = Math.max(0.5, Number.isFinite(duration) ? duration : 6);
  const pt = (key: string, frac: number, speed: number): VelocityPoint => ({
    id: `vp-${presetId}-${key}`,
    time: Number((d * frac).toFixed(3)),
    speed: clampSpeed(speed),
  });

  switch (presetId) {
    case "flash-in":
      return [
        pt("0", 0, 3.4),
        pt("1", 0.22, 0.45),
        pt("2", 0.72, 0.65),
        pt("3", 1, 1.0),
      ];
    case "beat-drop":
      return [
        pt("0", 0, 0.85),
        pt("1", 0.36, 3.6),
        pt("2", 0.5, 0.35),
        pt("3", 0.76, 2.4),
        pt("4", 1, 0.7),
      ];
    case "montage":
      return [
        pt("0", 0, 2.6),
        pt("1", 0.2, 0.45),
        pt("2", 0.45, 2.9),
        pt("3", 0.65, 0.4),
        pt("4", 0.85, 2.5),
        pt("5", 1, 0.8),
      ];
    case "slow-dip":
      return [
        pt("0", 0, 1.4),
        pt("1", 0.35, 0.3),
        pt("2", 0.65, 0.3),
        pt("3", 1, 1.5),
      ];
    case "flat":
    default:
      return createDefaultVelocityPoints(d);
  }
}

/**
 * Generates an edit-ready beat-synced velocity curve:
 * fast punchy ramp (2.8x) right on each beat mark, dropping into smooth slow-mo (0.45x) between beats.
 */
export function buildAutoBeatVelocityPoints(
  duration: number,
  beats: BeatMark[],
  peakSpeed = 2.8,
  dipSpeed = 0.45,
): VelocityPoint[] {
  const d = Math.max(0.5, Number.isFinite(duration) ? duration : 6);
  const validBeats = [...beats]
    .filter((b) => b.time > 0.08 && b.time < d - 0.08)
    .sort((a, b) => a.time - b.time);

  if (validBeats.length === 0) {
    return buildVelocityPresetPoints("beat-drop", d);
  }

  const pts: VelocityPoint[] = [{ id: "vp-beat-start", time: 0, speed: 1.0 }];

  for (let i = 0; i < validBeats.length; i++) {
    const b = validBeats[i];
    const nextTime = i < validBeats.length - 1 ? validBeats[i + 1].time : d;
    pts.push({
      id: `vp-beat-hit-${i}`,
      time: Number(b.time.toFixed(3)),
      speed: clampSpeed(peakSpeed),
    });

    const gap = nextTime - b.time;
    if (gap >= 0.24) {
      const dipTime = Math.min(d - 0.05, b.time + Math.min(gap * 0.42, 0.28));
      if (dipTime > b.time + 0.05 && dipTime < nextTime - 0.05) {
        pts.push({
          id: `vp-beat-dip-${i}`,
          time: Number(dipTime.toFixed(3)),
          speed: clampSpeed(dipSpeed),
        });
      }
    }
  }

  pts.push({ id: "vp-beat-end", time: Number(d.toFixed(3)), speed: 1.0 });
  return sortVelocityPoints(pts);
}

export function formatMotionTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem.toFixed(2)}`;
}

export interface TaoMotionSnapshot {
  points: VelocityPoint[];
  beats: BeatMark[];
}

export interface TaoMotionHistoryState {
  past: TaoMotionSnapshot[];
  future: TaoMotionSnapshot[];
}

const MAX_MOTION_HISTORY = 30;

function cloneSnapshot(snapshot: TaoMotionSnapshot): TaoMotionSnapshot {
  return {
    points: snapshot.points.map((p) => ({ ...p })),
    beats: snapshot.beats.map((b) => ({ ...b })),
  };
}

export function createMotionHistory(): TaoMotionHistoryState {
  return { past: [], future: [] };
}

export function pushMotionHistory(
  history: TaoMotionHistoryState,
  previousSnapshot: TaoMotionSnapshot,
): TaoMotionHistoryState {
  const nextPast = [...history.past, cloneSnapshot(previousSnapshot)].slice(-MAX_MOTION_HISTORY);
  return {
    past: nextPast,
    future: [],
  };
}

export function undoMotionHistory(
  history: TaoMotionHistoryState,
  currentSnapshot: TaoMotionSnapshot,
): { history: TaoMotionHistoryState; snapshot: TaoMotionSnapshot } | null {
  if (history.past.length === 0) return null;
  const previous = history.past[history.past.length - 1];
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [cloneSnapshot(currentSnapshot), ...history.future].slice(0, MAX_MOTION_HISTORY),
    },
    snapshot: cloneSnapshot(previous),
  };
}

export function redoMotionHistory(
  history: TaoMotionHistoryState,
  currentSnapshot: TaoMotionSnapshot,
): { history: TaoMotionHistoryState; snapshot: TaoMotionSnapshot } | null {
  if (history.future.length === 0) return null;
  const next = history.future[0];
  return {
    history: {
      past: [...history.past, cloneSnapshot(currentSnapshot)].slice(-MAX_MOTION_HISTORY),
      future: history.future.slice(1),
    },
    snapshot: cloneSnapshot(next),
  };
}
