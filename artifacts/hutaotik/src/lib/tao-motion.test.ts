import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTaoMotionWindowUrl, openTaoMotionStudioWindow } from "@/lib/web-edition";
import {
  buildAutoBeatVelocityPoints,
  buildVelocityPresetPoints,
  buildVelocityTimeLookup,
  computeVelocityOutputDuration,
  computeWaveformPeaks,
  createMotionHistory,
  detectAudioBeats,
  evaluateVelocityAtTime,
  formatMotionTime,
  mapOutputTimeToSourceTime,
  mapSourceTimeToOutputTime,
  pushMotionHistory,
  redoMotionHistory,
  snapTimeToBeat,
  undoMotionHistory,
} from "@/lib/tao-motion";

describe("TaoMotion Velocity Curve & Beat Sync Engine", () => {
  it("evaluates linear, smooth, and step speed curves accurately", () => {
    const pts = [
      { id: "a", time: 0, speed: 1.0 },
      { id: "b", time: 2, speed: 3.0 },
      { id: "c", time: 4, speed: 0.5 },
    ];

    expect(evaluateVelocityAtTime(pts, 0, "linear")).toBe(1.0);
    expect(evaluateVelocityAtTime(pts, 1, "linear")).toBe(2.0);
    expect(evaluateVelocityAtTime(pts, 1, "step")).toBe(1.0);
    expect(evaluateVelocityAtTime(pts, 1, "smooth")).toBe(2.0);
    // Smooth curve accelerates gently near endpoints compared to linear
    expect(evaluateVelocityAtTime(pts, 0.5, "smooth")).toBeLessThan(
      evaluateVelocityAtTime(pts, 0.5, "linear"),
    );
    expect(evaluateVelocityAtTime(pts, 3, "linear")).toBe(1.75);
  });

  it("integrates constant and variable velocity curves accurately for output duration and remapping", () => {
    const fastPts = [
      { id: "a", time: 0, speed: 2.0 },
      { id: "b", time: 6, speed: 2.0 },
    ];
    expect(computeVelocityOutputDuration(fastPts, 6, "linear")).toBeCloseTo(3.0, 1);

    const slowPts = [
      { id: "a", time: 0, speed: 0.5 },
      { id: "b", time: 4, speed: 0.5 },
    ];
    expect(computeVelocityOutputDuration(slowPts, 4, "linear")).toBeCloseTo(8.0, 1);

    const rampPts = buildVelocityPresetPoints("beat-drop", 6);
    const lookup = buildVelocityTimeLookup(rampPts, 6, "smooth");
    expect(lookup.outputDuration).toBeGreaterThan(1);
    const midOut = lookup.outputDuration * 0.5;
    const mappedSrc = mapOutputTimeToSourceTime(lookup, midOut);
    expect(mappedSrc).toBeGreaterThan(0);
    expect(mappedSrc).toBeLessThan(6);
    expect(mapSourceTimeToOutputTime(lookup, mappedSrc)).toBeCloseTo(midOut, 2);
  });

  it("snaps timestamps cleanly to nearby beat marks and respects threshold", () => {
    const beats = [
      { id: "b1", time: 1.25 },
      { id: "b2", time: 2.5 },
    ];
    expect(snapTimeToBeat(1.31, beats, 0.14)).toEqual({ time: 1.25, snappedBeatId: "b1" });
    expect(snapTimeToBeat(1.9, beats, 0.14)).toEqual({ time: 1.9, snappedBeatId: null });
  });

  it("detects periodic kick peaks on synthetic audio PCM and normalizes waveform bars", () => {
    const sampleRate = 8000;
    const durationSec = 4;
    const samples = new Float32Array(sampleRate * durationSec);
    // Quiet background noise floor
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin(i * 0.05) * 0.04;
    }
    // Inject clear rhythmic beats at 0.5s, 1.5s, 2.5s, 3.5s
    for (const beatSec of [0.5, 1.5, 2.5, 3.5]) {
      const start = Math.floor(beatSec * sampleRate);
      for (let j = 0; j < 400 && start + j < samples.length; j++) {
        samples[start + j] = Math.sin(j * 0.25) * 0.95;
      }
    }

    const beats = detectAudioBeats(samples, sampleRate, { minGapSec: 0.4 });
    expect(beats.length).toBeGreaterThanOrEqual(3);
    expect(beats.some((b) => Math.abs(b.time - 0.5) < 0.1)).toBe(true);
    expect(beats.some((b) => Math.abs(b.time - 1.5) < 0.1)).toBe(true);

    const peaks = computeWaveformPeaks(samples, 40);
    expect(peaks).toHaveLength(40);
    expect(Math.max(...peaks)).toBe(1);
    expect(Math.min(...peaks)).toBeGreaterThan(0);
  });

  it("generates beat-synced velocity curves with peaks on beats and slow-mo dips between beats", () => {
    const beats = [
      { id: "b1", time: 1.0 },
      { id: "b2", time: 2.5 },
    ];
    const pts = buildAutoBeatVelocityPoints(4.0, beats, 3.0, 0.4);
    expect(pts[0].time).toBe(0);
    expect(pts[pts.length - 1].time).toBe(4.0);
    expect(pts.some((p) => p.time === 1.0 && p.speed === 3.0)).toBe(true);
    expect(pts.some((p) => p.time === 2.5 && p.speed === 3.0)).toBe(true);
    expect(pts.some((p) => p.time > 1.0 && p.time < 2.5 && p.speed === 0.4)).toBe(true);
    expect(formatMotionTime(65.432)).toBe("1:05.43");
  });

  it("tracks immutable undo and redo snapshots and clears redo stack on new edits", () => {
    const snapA = {
      points: [
        { id: "p0", time: 0, speed: 1 },
        { id: "p1", time: 4, speed: 1 },
      ],
      beats: [{ id: "b1", time: 1.0 }],
    };
    const snapB = {
      points: [
        { id: "p0", time: 0, speed: 1 },
        { id: "pmid", time: 2, speed: 2.5 },
        { id: "p1", time: 4, speed: 1 },
      ],
      beats: [{ id: "b1", time: 1.0 }, { id: "b2", time: 2.0 }],
    };
    const snapC = {
      points: [
        { id: "p0", time: 0, speed: 0.5 },
        { id: "p1", time: 4, speed: 1.5 },
      ],
      beats: [],
    };

    let history = createMotionHistory();
    expect(undoMotionHistory(history, snapA)).toBeNull();
    expect(redoMotionHistory(history, snapA)).toBeNull();

    history = pushMotionHistory(history, snapA);
    const undone = undoMotionHistory(history, snapB);
    expect(undone).not.toBeNull();
    expect(undone!.snapshot.points).toHaveLength(2);
    expect(undone!.history.future).toHaveLength(1);

    const redone = redoMotionHistory(undone!.history, undone!.snapshot);
    expect(redone).not.toBeNull();
    expect(redone!.snapshot.points).toHaveLength(3);
    expect(redone!.snapshot.beats).toHaveLength(2);

    // A fresh edit after undo clears the redo stack
    const branched = pushMotionHistory(undone!.history, undone!.snapshot);
    expect(branched.future).toHaveLength(0);
    expect(redoMotionHistory(branched, snapC)).toBeNull();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("opens TaoMotion in a dedicated Electron window, browser popup, or inline fallback cleanly", () => {
    expect(buildTaoMotionWindowUrl("https://app.example.com/#/taotools")).toBe(
      "https://app.example.com/#/taomotion?window=1",
    );

    const openElectronSpy = vi.fn();
    vi.stubGlobal("window", {
      location: { href: "http://localhost:3000/#/taotools", hash: "#/taotools" },
      HutaoTikPC: { openTaoMotionWindow: openElectronSpy },
      open: vi.fn(),
    });
    expect(openTaoMotionStudioWindow()).toBe("electron");
    expect(openElectronSpy).toHaveBeenCalledTimes(1);

    const focusSpy = vi.fn();
    const openPopupSpy = vi.fn(() => ({ closed: false, focus: focusSpy }));
    vi.stubGlobal("window", {
      location: { href: "http://localhost:3000/#/taotools", hash: "#/taotools" },
      open: openPopupSpy,
    });
    expect(openTaoMotionStudioWindow()).toBe("popup");
    expect(openPopupSpy).toHaveBeenCalledWith(
      "http://localhost:3000/#/taomotion?window=1",
      "taomotion_studio",
      expect.stringContaining("popup=yes"),
    );
    expect(focusSpy).toHaveBeenCalledTimes(1);

    const blockedLoc = { href: "http://localhost:3000/#/taotools", hash: "#/taotools" };
    vi.stubGlobal("window", {
      location: blockedLoc,
      open: vi.fn(() => null),
    });
    expect(openTaoMotionStudioWindow()).toBe("inline");
    expect(blockedLoc.hash).toBe("#/taomotion");
  });
});
