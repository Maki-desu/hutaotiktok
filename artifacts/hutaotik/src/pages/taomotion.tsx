import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Magnet,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { getStoredFolderName, saveBlobToDevice } from "@/lib/download-folder";
import { emitMascotReaction } from "@/lib/companion-quotes";
import { isDesktopPcEdition, openTaoMotionStudioWindow } from "@/lib/web-edition";
import {
  buildAutoBeatVelocityPoints,
  buildVelocityPresetPoints,
  buildVelocityTimeLookup,
  clampSpeed,
  clampTime,
  computeWaveformPeaks,
  createDefaultVelocityPoints,
  createMotionHistory,
  detectAudioBeats,
  evaluateVelocityAtTime,
  formatMotionTime,
  mapOutputTimeToSourceTime,
  mapSourceTimeToOutputTime,
  MAX_VELOCITY_SPEED,
  MIN_VELOCITY_SPEED,
  pushMotionHistory,
  redoMotionHistory,
  snapTimeToBeat,
  sortVelocityPoints,
  undoMotionHistory,
  type BeatMark,
  type TaoMotionHistoryState,
  type VelocityCurveMode,
  type VelocityPoint,
  type VelocityPresetId,
} from "@/lib/tao-motion";

type GraphSizePreset = "xs" | "s" | "m";

const GRAPH_HEIGHT_PX: Record<GraphSizePreset, number> = {
  xs: 76,
  s: 112,
  m: 158,
};

const GRAPH_SCALE_STEPS = [0.65, 0.8, 1, 1.5, 2, 3, 4, 6] as const;

const VELOCITY_PRESETS: Array<{ id: VelocityPresetId; label: string }> = [
  { id: "flat", label: "1× Flat" },
  { id: "flash-in", label: "Flash" },
  { id: "beat-drop", label: "Drop" },
  { id: "montage", label: "Montage" },
  { id: "slow-dip", label: "Dip" },
];

function pickExportMime(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: "video/mp4;codecs=avc1,mp4a.40.2", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  if (typeof MediaRecorder !== "undefined") {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
  }
  return { mimeType: "video/webm", ext: "webm" };
}

export default function TaoMotionPage() {
  const { toast } = useToast();
  const pcMode = isDesktopPcEdition();

  const videoInputRef = useRef<HTMLInputElement>(null);
  const songInputRef = useRef<HTMLInputElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const songAudioRef = useRef<HTMLAudioElement>(null);
  const graphSvgRef = useRef<SVGSVGElement>(null);
  const graphScrollRef = useRef<HTMLDivElement>(null);

  // Media state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [sourceDuration, setSourceDuration] = useState<number>(6);
  const [songFile, setSongFile] = useState<File | null>(null);
  const [songUrl, setSongUrl] = useState<string | null>(null);
  const [songDuration, setSongDuration] = useState<number>(0);
  const [songOffsetSec, setSongOffsetSec] = useState<number>(0);
  const [muteOriginalVideo, setMuteOriginalVideo] = useState<boolean>(true);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [decodedSongPcm, setDecodedSongPcm] = useState<{
    samples: Float32Array;
    sampleRate: number;
  } | null>(null);

  // Velocity & Beat Marks state + Undo/Redo History
  const [points, setPoints] = useState<VelocityPoint[]>(() => createDefaultVelocityPoints(6));
  const [selectedPointId, setSelectedPointId] = useState<string | null>("vp-mid");
  const [curveMode, setCurveMode] = useState<VelocityCurveMode>("smooth");
  const [beats, setBeats] = useState<BeatMark[]>([]);
  const [snapToBeat, setSnapToBeat] = useState<boolean>(true);
  const [snappedBeatId, setSnappedBeatId] = useState<string | null>(null);
  const [history, setHistory] = useState<TaoMotionHistoryState>(() => createMotionHistory());
  const dragSnapshotRecordedRef = useRef<boolean>(false);

  const commitHistorySnapshot = useCallback(
    (prevPoints: VelocityPoint[] = points, prevBeats: BeatMark[] = beats) => {
      setHistory((prev) =>
        pushMotionHistory(prev, { points: prevPoints, beats: prevBeats }),
      );
    },
    [points, beats],
  );

  const handleUndo = useCallback(() => {
    const result = undoMotionHistory(history, { points, beats });
    if (!result) return;
    setHistory(result.history);
    setPoints(result.snapshot.points);
    setBeats(result.snapshot.beats);
  }, [history, points, beats]);

  const handleRedo = useCallback(() => {
    const result = redoMotionHistory(history, { points, beats });
    if (!result) return;
    setHistory(result.history);
    setPoints(result.snapshot.points);
    setBeats(result.snapshot.beats);
  }, [history, points, beats]);

  // Compact Graph Sizing & Zoom
  const [graphSize, setGraphSize] = useState<GraphSizePreset>("s");
  const [graphScaleIdx, setGraphScaleIdx] = useState<number>(2); // 1x default; can go smaller (0.65x, 0.8x) or zoom in (1.5x..6x)
  const [viewportWidth, setViewportWidth] = useState<number>(560);
  const graphScale = GRAPH_SCALE_STEPS[graphScaleIdx];
  const graphHeight = GRAPH_HEIGHT_PX[graphSize];

  useEffect(() => {
    const el = graphScrollRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 120) setViewportWidth(w);
    };
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Standalone window detection & title
  const isSeparateWindow = useMemo(() => {
    if (typeof window === "undefined") return false;
    return Boolean(window.opener) || window.location.hash.includes("window=1");
  }, []);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "TaoMotion Studio";
    return () => {
      document.title = prevTitle;
    };
  }, []);

  // Playback & scrubber state
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playheadSrcSec, setPlayheadSrcSec] = useState<number>(0);
  const [draggingPointId, setDraggingPointId] = useState<string | null>(null);
  const [isScrubbingPlayhead, setIsScrubbingPlayhead] = useState<boolean>(false);
  const resumeAfterScrubRef = useRef<boolean>(false);

  // Export state
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportPct, setExportPct] = useState<number>(0);
  const exportAbortRef = useRef<boolean>(false);

  const sortedPoints = useMemo(() => sortVelocityPoints(points), [points]);
  const timeLookup = useMemo(
    () => buildVelocityTimeLookup(sortedPoints, sourceDuration, curveMode),
    [sortedPoints, sourceDuration, curveMode],
  );
  const outputDuration = timeLookup.outputDuration;
  const currentSpeed = useMemo(
    () => evaluateVelocityAtTime(sortedPoints, playheadSrcSec, curveMode),
    [sortedPoints, playheadSrcSec, curveMode],
  );
  const selectedPoint = useMemo(
    () => sortedPoints.find((p) => p.id === selectedPointId) ?? null,
    [sortedPoints, selectedPointId],
  );

  // Cleanup blob URLs
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  useEffect(() => {
    return () => {
      if (songUrl) URL.revokeObjectURL(songUrl);
    };
  }, [songUrl]);

  // Handle video pick
  const handleSelectVideo = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)) {
      toast({
        title: "Choose a video file",
        description: "Pick an MP4, MOV, WebM, or MKV video.",
        variant: "destructive",
      });
      return;
    }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setIsPlaying(false);
    setVideoFile(file);
    setVideoUrl(URL.createObjectURL(file));
    setPlayheadSrcSec(0);
  };

  // Handle song pick + decode waveform & PCM for beat detection
  const handleSelectSong = async (file: File | null) => {
    if (!file) return;
    const isAudioOrVideo =
      file.type.startsWith("audio/") ||
      file.type.startsWith("video/") ||
      /\.(mp3|wav|m4a|aac|ogg|opus|flac|mp4|mov|webm)$/i.test(file.name);
    if (!isAudioOrVideo) {
      toast({
        title: "Unsupported audio",
        description: "Pick an MP3, WAV, M4A, OGG, or video file to use as a song track.",
        variant: "destructive",
      });
      return;
    }

    if (songUrl) URL.revokeObjectURL(songUrl);
    const nextUrl = URL.createObjectURL(file);
    setSongFile(file);
    setSongUrl(nextUrl);
    setSongOffsetSec(0);
    setMuteOriginalVideo(true);

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      try {
        const buf = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        const ch0 = decoded.getChannelData(0);
        const copy = new Float32Array(ch0.length);
        copy.set(ch0);
        setSongDuration(decoded.duration);
        setDecodedSongPcm({ samples: copy, sampleRate: decoded.sampleRate });
        const sliceLen = Math.min(copy.length, Math.floor(Math.max(sourceDuration, 4) * decoded.sampleRate));
        setWaveformPeaks(computeWaveformPeaks(copy.subarray(0, sliceLen), 120));
        toast({
          title: "Song Added",
          description: `${file.name} · Tap "+ Beat" or "Auto Beats" to mark drops.`,
        });
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch {
      setDecodedSongPcm(null);
      setWaveformPeaks([]);
      toast({
        title: "Song loaded",
        description: "Waveform preview unavailable for this codec, but playback & manual beat marks work.",
      });
    }
  };

  // Refresh waveform slice whenever songOffsetSec or sourceDuration changes
  useEffect(() => {
    if (!decodedSongPcm) return;
    const { samples, sampleRate } = decodedSongPcm;
    const startIdx = Math.min(samples.length, Math.max(0, Math.floor(songOffsetSec * sampleRate)));
    const len = Math.min(samples.length - startIdx, Math.max(1, Math.floor(sourceDuration * sampleRate)));
    if (len > 32) {
      setWaveformPeaks(computeWaveformPeaks(samples.subarray(startIdx, startIdx + len), 120));
    }
  }, [decodedSongPcm, songOffsetSec, sourceDuration]);

  // Add beat mark at current playhead (works live during playback OR paused)
  const handleAddBeatAtPlayhead = useCallback(() => {
    const t = Number(clampTime(playheadSrcSec, sourceDuration).toFixed(3));
    if (beats.some((b) => Math.abs(b.time - t) < 0.08)) return;
    commitHistorySnapshot(points, beats);
    setBeats((prev) =>
      [...prev, { id: `beat-${Date.now()}-${Math.round(t * 1000)}`, time: t }].sort(
        (a, b) => a.time - b.time,
      ),
    );
  }, [playheadSrcSec, sourceDuration, beats, points, commitHistorySnapshot]);

  // Auto-detect beats from loaded song PCM
  const handleAutoDetectBeats = () => {
    if (!decodedSongPcm) {
      toast({
        title: "Add a song first",
        description: "Upload a song to auto-detect beat marks, or tap + Beat manually.",
      });
      return;
    }
    const detected = detectAudioBeats(decodedSongPcm.samples, decodedSongPcm.sampleRate, {
      offsetSec: songOffsetSec,
      maxDurationSec: sourceDuration,
      minGapSec: 0.34,
      maxBeats: 28,
    });
    if (detected.length === 0) {
      toast({
        title: "No clear beats found",
        description: "Try tapping + Beat (or pressing B) while listening to mark your own drops.",
      });
      return;
    }
    commitHistorySnapshot(points, beats);
    setBeats(detected);
    toast({
      title: `${detected.length} Beats Detected`,
      description: "Drag graph points onto the beat lines or tap Sync Beats.",
    });
  };

  // Sync velocity curve directly to beat marks
  const handleSyncVelocityToBeats = () => {
    if (beats.length === 0) {
      toast({
        title: "Add beat marks first",
        description: "Mark a few beats with + Beat or Auto Beats, then tap Sync Beats.",
      });
      return;
    }
    commitHistorySnapshot(points, beats);
    const synced = buildAutoBeatVelocityPoints(sourceDuration, beats);
    setPoints(synced);
    setSelectedPointId(synced[1]?.id ?? synced[0]?.id ?? null);
    toast({ title: "Velocity Synced to Beats" });
  };

  // Seek helper (syncs video + song audio)
  const seekToSourceTime = useCallback(
    (srcTime: number) => {
      const clamped = clampTime(srcTime, sourceDuration);
      setPlayheadSrcSec(clamped);
      const vid = videoElRef.current;
      if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
        vid.currentTime = Math.min(vid.duration, clamped);
      }
      const aud = songAudioRef.current;
      if (aud && songUrl) {
        const outT = mapSourceTimeToOutputTime(timeLookup, clamped);
        const targetSongT = songOffsetSec + outT;
        if (Number.isFinite(aud.duration) && aud.duration > 0) {
          aud.currentTime = Math.min(aud.duration, Math.max(0, targetSongT));
        }
      }
    },
    [sourceDuration, songUrl, songOffsetSec, timeLookup],
  );

  // Real-time velocity playback loop (syncs video playbackRate + song audio, or song-only timer)
  useEffect(() => {
    if (!isPlaying) {
      videoElRef.current?.pause();
      songAudioRef.current?.pause();
      return;
    }

    const vid = videoElRef.current;
    const aud = songAudioRef.current;

    if (vid && videoUrl) {
      vid.muted = Boolean(songUrl && muteOriginalVideo);
      if (vid.currentTime >= sourceDuration - 0.04) {
        vid.currentTime = 0;
        setPlayheadSrcSec(0);
      }
      void vid.play().catch(() => {});
    }

    if (aud && songUrl) {
      const startOut = mapSourceTimeToOutputTime(timeLookup, playheadSrcSec >= sourceDuration - 0.05 ? 0 : playheadSrcSec);
      const target = songOffsetSec + startOut;
      if (Number.isFinite(aud.duration) && aud.duration > 0) {
        aud.currentTime = Math.min(aud.duration, Math.max(0, target));
      }
      void aud.play().catch(() => {});
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (vid && videoUrl) {
        const t = vid.currentTime;
        const speed = evaluateVelocityAtTime(sortedPoints, t, curveMode);
        // Browser HTMLVideoElement supports playbackRate smoothly across [0.1..5.0] (clamped safely to [0.1..4.0] if needed)
        const safeRate = Math.max(0.1, Math.min(4.0, speed));
        if (Math.abs(vid.playbackRate - safeRate) > 0.02) {
          try {
            vid.playbackRate = safeRate;
          } catch {
            /* ignore unsupported extreme rate */
          }
        }
        setPlayheadSrcSec(Math.min(sourceDuration, t));
        if (vid.ended || t >= sourceDuration - 0.02) {
          setIsPlaying(false);
          return;
        }
      } else {
        // Song-only or empty timeline playback so user can still test speed curve & tap beats!
        setPlayheadSrcSec((prev) => {
          const speed = evaluateVelocityAtTime(sortedPoints, prev, curveMode);
          const next = prev + dtSec * speed;
          if (next >= sourceDuration) {
            setIsPlaying(false);
            return 0;
          }
          return next;
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, videoUrl, songUrl, muteOriginalVideo, songOffsetSec, sourceDuration, sortedPoints, curveMode, timeLookup]);

  // Keyboard shortcuts: Space (play/pause), B (drop beat mark), Ctrl/Cmd+Z (undo/redo), Delete (delete selected point)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === "b" || e.key === "B") {
        e.preventDefault();
        handleAddBeatAtPlayhead();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedPointId) {
        const idx = sortedPoints.findIndex((p) => p.id === selectedPointId);
        if (idx > 0 && idx < sortedPoints.length - 1) {
          e.preventDefault();
          commitHistorySnapshot(points, beats);
          setPoints((prev) => prev.filter((p) => p.id !== selectedPointId));
          setSelectedPointId(sortedPoints[idx - 1]?.id ?? null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleAddBeatAtPlayhead,
    handleUndo,
    handleRedo,
    commitHistorySnapshot,
    points,
    beats,
    selectedPointId,
    sortedPoints,
  ]);

  // True 1:1 pixel SVG dimensions so circles, diamonds, and speed labels never stretch
  const SVG_W = Math.max(200, Math.round(viewportWidth * graphScale));
  const PAD_X = 28;
  const PAD_Y = 14;
  const plotW = Math.max(120, SVG_W - PAD_X - 12);
  const plotH = Math.max(40, graphHeight - PAD_Y * 2);

  const timeToX = useCallback(
    (t: number) => PAD_X + (clampTime(t, sourceDuration) / Math.max(0.1, sourceDuration)) * plotW,
    [sourceDuration, plotW],
  );

  const speedToY = useCallback(
    (spd: number) => {
      const clamped = clampSpeed(spd);
      const norm = (clamped - MIN_VELOCITY_SPEED) / (MAX_VELOCITY_SPEED - MIN_VELOCITY_SPEED);
      return PAD_Y + (1 - norm) * plotH;
    },
    [plotH],
  );

  const yToSpeed = useCallback(
    (y: number) => {
      const norm = 1 - (y - PAD_Y) / Math.max(1, plotH);
      const raw = MIN_VELOCITY_SPEED + norm * (MAX_VELOCITY_SPEED - MIN_VELOCITY_SPEED);
      return clampSpeed(raw);
    },
    [plotH],
  );

  const xToTime = useCallback(
    (x: number) => {
      const norm = (x - PAD_X) / Math.max(1, plotW);
      return clampTime(norm * sourceDuration, sourceDuration);
    },
    [plotW, sourceDuration],
  );

  const clientToSvgCoords = (clientX: number, clientY: number) => {
    const svg = graphSvgRef.current;
    if (!svg) return { x: PAD_X, y: PAD_Y };
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / Math.max(1, rect.width)) * SVG_W;
    const y = ((clientY - rect.top) / Math.max(1, rect.height)) * graphHeight;
    return { x, y };
  };

  // Sample dense SVG polyline path from evaluateVelocityAtTime
  const curvePaths = useMemo(() => {
    const samples = 140;
    const coords: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * sourceDuration;
      const spd = evaluateVelocityAtTime(sortedPoints, t, curveMode);
      coords.push({ x: timeToX(t), y: speedToY(spd) });
    }
    const lineD = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");
    const baseY = PAD_Y + plotH;
    const fillD = `${lineD} L${coords[coords.length - 1].x.toFixed(1)},${baseY.toFixed(1)} L${coords[0].x.toFixed(1)},${baseY.toFixed(1)} Z`;
    return { lineD, fillD };
  }, [sortedPoints, sourceDuration, curveMode, timeToX, speedToY, plotH]);

  const startPlayheadScrub = (e: React.PointerEvent<SVGElement>) => {
    if (e.button !== 0) return;
    graphSvgRef.current?.setPointerCapture?.(e.pointerId);
    if (isPlaying) {
      resumeAfterScrubRef.current = true;
      setIsPlaying(false);
    }
    setIsScrubbingPlayhead(true);
    const { x } = clientToSvgCoords(e.clientX, e.clientY);
    seekToSourceTime(xToTime(x));
  };

  const handleGraphPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isScrubbingPlayhead) {
      const { x } = clientToSvgCoords(e.clientX, e.clientY);
      seekToSourceTime(xToTime(x));
      return;
    }
    if (!draggingPointId) return;
    const { x, y } = clientToSvgCoords(e.clientX, e.clientY);
    const nextSpeed = yToSpeed(y);
    const idx = sortedPoints.findIndex((p) => p.id === draggingPointId);
    if (idx === -1) return;

    const isEndpoint = idx === 0 || idx === sortedPoints.length - 1;
    let nextTime = sortedPoints[idx].time;
    let activeSnapBeat: string | null = null;

    if (!isEndpoint) {
      const minT = sortedPoints[idx - 1].time + 0.05;
      const maxT = sortedPoints[idx + 1].time - 0.05;
      const rawT = Math.max(minT, Math.min(maxT, xToTime(x)));
      if (snapToBeat && beats.length > 0) {
        const snapThreshold = Math.max(0.05, 0.14 / Math.max(1, graphScale * 0.7));
        const snapped = snapTimeToBeat(rawT, beats, snapThreshold);
        if (snapped.snappedBeatId && snapped.time >= minT && snapped.time <= maxT) {
          nextTime = snapped.time;
          activeSnapBeat = snapped.snappedBeatId;
        } else {
          nextTime = rawT;
        }
      } else {
        nextTime = rawT;
      }
    }

    setSnappedBeatId(activeSnapBeat);
    if (!dragSnapshotRecordedRef.current) {
      dragSnapshotRecordedRef.current = true;
      commitHistorySnapshot(points, beats);
    }
    setPoints((prev) =>
      prev.map((p) =>
        p.id === draggingPointId
          ? { ...p, time: Number(nextTime.toFixed(3)), speed: nextSpeed }
          : p,
      ),
    );
  };

  const handleGraphPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isScrubbingPlayhead) {
      try {
        graphSvgRef.current?.releasePointerCapture?.(e.pointerId);
      } catch {
        /* ignore */
      }
      setIsScrubbingPlayhead(false);
      if (resumeAfterScrubRef.current) {
        resumeAfterScrubRef.current = false;
        setIsPlaying(true);
      }
    }
    dragSnapshotRecordedRef.current = false;
    setDraggingPointId(null);
    setSnappedBeatId(null);
  };

  const handleAddPointAt = (timeSec: number, speedVal?: number) => {
    const t = Number(clampTime(timeSec, sourceDuration).toFixed(3));
    if (t <= 0.05 || t >= sourceDuration - 0.05) return;
    if (sortedPoints.some((p) => Math.abs(p.time - t) < 0.05)) return;
    commitHistorySnapshot(points, beats);
    const spd = speedVal ?? evaluateVelocityAtTime(sortedPoints, t, curveMode);
    const id = `vp-${Date.now()}-${Math.round(t * 1000)}`;
    setPoints((prev) => sortVelocityPoints([...prev, { id, time: t, speed: clampSpeed(spd) }]));
    setSelectedPointId(id);
  };

  const handleDeleteSelectedPoint = () => {
    if (!selectedPointId) return;
    const idx = sortedPoints.findIndex((p) => p.id === selectedPointId);
    if (idx <= 0 || idx >= sortedPoints.length - 1) return;
    commitHistorySnapshot(points, beats);
    setPoints((prev) => prev.filter((p) => p.id !== selectedPointId));
    setSelectedPointId(sortedPoints[idx - 1]?.id ?? null);
  };

  const handleApplyPreset = (presetId: VelocityPresetId) => {
    commitHistorySnapshot(points, beats);
    const next = buildVelocityPresetPoints(presetId, sourceDuration);
    setPoints(next);
    setSelectedPointId(next[1]?.id ?? next[0]?.id ?? null);
  };

  const handleResetCurve = () => {
    commitHistorySnapshot(points, beats);
    const defaults = createDefaultVelocityPoints(sourceDuration);
    setPoints(defaults);
    setSelectedPointId(defaults[1]?.id ?? defaults[0]?.id ?? null);
  };

  const handleCancelExport = () => {
    exportAbortRef.current = true;
  };

  // Real client-side variable-speed video + optional song (or clip audio) export with cancel & seek timeout protection
  const handleExportVelocityVideo = async () => {
    if (!videoFile || !videoUrl) {
      toast({
        title: "Add a video first",
        description: "Select a video clip to export your TaoMotion velocity edit.",
        variant: "destructive",
      });
      return;
    }

    exportAbortRef.current = false;
    setIsPlaying(false);
    setIsExporting(true);
    setExportPct(3);

    const renderVideo = document.createElement("video");
    renderVideo.src = videoUrl;
    renderVideo.muted = true;
    renderVideo.playsInline = true;
    renderVideo.preload = "auto";

    let audioCtx: AudioContext | null = null;
    let streamToCleanup: MediaStream | null = null;
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("Timed out loading source video.")), 10_000);
        renderVideo.onloadedmetadata = () => {
          window.clearTimeout(timer);
          resolve();
        };
        renderVideo.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error("Could not decode source video."));
        };
      });

      const srcW = renderVideo.videoWidth || 1280;
      const srcH = renderVideo.videoHeight || 720;
      const maxDim = 1080;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const outW = Math.max(2, Math.round(srcW * scale) & ~1);
      const outH = Math.max(2, Math.round(srcH * scale) & ~1);

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx2d = canvas.getContext("2d");
      if (!ctx2d) throw new Error("Canvas unavailable.");

      const videoStream = canvas.captureStream(30);
      const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

      let audioSourceNode: AudioBufferSourceNode | null = null;
      const audioTrackFile = songFile ?? (!muteOriginalVideo ? videoFile : null);
      const audioStartSec = songFile ? Math.max(0, songOffsetSec) : 0;
      if (audioTrackFile) {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          audioCtx = new AudioCtx();
          const audioBuf = await audioTrackFile.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(audioBuf.slice(0));
          const dest = audioCtx.createMediaStreamDestination();
          audioSourceNode = audioCtx.createBufferSource();
          audioSourceNode.buffer = decoded;
          audioSourceNode.connect(dest);
          for (const t of dest.stream.getAudioTracks()) {
            tracks.push(t);
          }
        } catch {
          /* export video even if audio decode fails */
        }
      }

      const stream = new MediaStream(tracks);
      streamToCleanup = stream;
      const { mimeType, ext } = pickExportMime();
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 5_000_000,
        audioBitsPerSecond: 160_000,
      });

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
        recorder.onerror = () => reject(new Error("Velocity export failed."));
      });

      const fps = 30;
      const frameStepSec = 1 / fps;
      const totalOutSec = Math.max(0.2, timeLookup.outputDuration);

      recorder.start(250);
      if (audioSourceNode) {
        audioSourceNode.start(0, audioStartSec, totalOutSec + 0.1);
      }

      const seekFrame = (targetSrcTime: number) =>
        new Promise<void>((resolve) => {
          const clamped = Math.max(0, Math.min(renderVideo.duration || sourceDuration, targetSrcTime));
          if (Math.abs(renderVideo.currentTime - clamped) < 0.008) {
            resolve();
            return;
          }
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            window.clearTimeout(timeoutId);
            renderVideo.removeEventListener("seeked", finish);
            resolve();
          };
          const timeoutId = window.setTimeout(finish, 1200);
          renderVideo.addEventListener("seeked", finish, { once: true });
          renderVideo.currentTime = clamped;
        });

      const startWall = performance.now();
      for (let outT = 0; outT <= totalOutSec; outT += frameStepSec) {
        if (exportAbortRef.current) break;
        const srcT = mapOutputTimeToSourceTime(timeLookup, outT);
        await seekFrame(srcT);
        if (exportAbortRef.current) break;
        ctx2d.drawImage(renderVideo, 0, 0, outW, outH);
        setExportPct(Math.min(96, Math.max(5, Math.round((outT / totalOutSec) * 94))));

        // Pace close to real-time so MediaRecorder timestamps stay smooth and in sync with audio
        const targetWall = startWall + outT * 1000;
        const waitMs = targetWall - performance.now();
        if (waitMs > 4) {
          await new Promise((r) => setTimeout(r, Math.min(45, waitMs)));
        }
      }

      if (audioSourceNode) {
        try {
          audioSourceNode.stop();
        } catch {
          /* ignore */
        }
      }
      if (recorder.state !== "inactive") recorder.stop();
      const blob = await donePromise;

      if (exportAbortRef.current) {
        toast({
          title: "Export Canceled",
          description: "Your velocity graph and beat marks are still intact.",
        });
        return;
      }

      setExportPct(100);

      const base =
        videoFile.name
          .replace(/\.[^.]+$/, "")
          .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
          .trim()
          .slice(0, 48) || "edit";
      const filename = `${base}_taomotion_velocity.${ext}`;
      await saveBlobToDevice(blob, filename, getStoredFolderName() || "HutaoTik Downloads");
      emitMascotReaction("download_complete");
      toast({
        title: "TaoMotion Export Saved!",
        description: `${filename} (${outputDuration.toFixed(1)}s)`,
      });
    } catch (err) {
      if (!exportAbortRef.current) {
        toast({
          title: "Export failed",
          description: err instanceof Error ? err.message : "Could not export velocity video.",
          variant: "destructive",
        });
      }
    } finally {
      streamToCleanup?.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      });
      renderVideo.pause();
      renderVideo.removeAttribute("src");
      renderVideo.load();
      if (audioCtx) await audioCtx.close().catch(() => {});
      setIsExporting(false);
    }
  };

  const canDeleteSelected = useMemo(() => {
    if (!selectedPointId) return false;
    const idx = sortedPoints.findIndex((p) => p.id === selectedPointId);
    return idx > 0 && idx < sortedPoints.length - 1;
  }, [selectedPointId, sortedPoints]);

  return (
    <div
      data-testid="taomotion-page"
      className="min-h-[100dvh] w-full bg-background text-foreground px-3 py-2.5 sm:px-4 sm:py-3"
    >
      <div className={pcMode ? "space-y-2.5 max-w-5xl mx-auto" : "space-y-2.5 max-w-3xl mx-auto"}>
        {/* Hidden file inputs */}
        <input
          ref={videoInputRef}
          type="file"
          data-testid="taomotion-video-input"
          accept="video/*,.mp4,.mov,.webm,.mkv"
          className="hidden"
          onChange={(e) => {
            handleSelectVideo(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <input
          ref={songInputRef}
          type="file"
          data-testid="taomotion-song-input"
          accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.aac,.flac"
          className="hidden"
          onChange={(e) => {
            void handleSelectSong(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        {songUrl && <audio ref={songAudioRef} src={songUrl} preload="auto" className="hidden" />}

        {/* Compact Standalone Window Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {!isSeparateWindow && (
              <button
                type="button"
                data-testid="taomotion-back-btn"
                onClick={() => {
                  window.location.hash = "#/taotools";
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border/65 bg-card/80 px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Taotools</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary shrink-0">
                <Activity className="h-3.5 w-3.5" />
              </span>
              <h1 className="text-sm font-bold tracking-tight text-foreground truncate">TaoMotion</h1>
              <span
                data-testid="taomotion-active-module"
                className="text-[11px] font-medium text-primary/90 pl-1 border-l border-border/70 whitespace-nowrap"
              >
                Velocity
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isSeparateWindow && (
              <button
                type="button"
                data-testid="taomotion-popout-btn"
                onClick={() => {
                  openTaoMotionStudioWindow();
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border/65 bg-card/80 px-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer"
                title="Open in a separate window"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Pop Out</span>
              </button>
            )}

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                data-testid="taomotion-undo-btn"
                disabled={history.past.length === 0 || isExporting}
                onClick={handleUndo}
                aria-label="Undo edit"
                title="Undo (Ctrl+Z)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/65 bg-card/80 text-muted-foreground hover:text-foreground hover:border-primary/40 disabled:opacity-35 transition-colors cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-testid="taomotion-redo-btn"
                disabled={history.future.length === 0 || isExporting}
                onClick={handleRedo}
                aria-label="Redo edit"
                title="Redo (Ctrl+Shift+Z)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/65 bg-card/80 text-muted-foreground hover:text-foreground hover:border-primary/40 disabled:opacity-35 transition-colors cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {isExporting && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="taomotion-cancel-export-btn"
                onClick={handleCancelExport}
                className="h-8 rounded-lg px-2 text-xs font-semibold text-destructive border-destructive/40 hover:bg-destructive/10 cursor-pointer shrink-0 whitespace-nowrap"
              >
                Cancel
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              data-testid="taomotion-export-btn"
              disabled={!videoFile || isExporting}
              onClick={() => void handleExportVelocityVideo()}
              className="h-8 rounded-lg px-2.5 text-xs font-semibold gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {isExporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span className="font-mono tabular-nums">{exportPct}%</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>Export</span>
                </>
              )}
            </Button>

            {isSeparateWindow && (
              <button
                type="button"
                data-testid="taomotion-close-window-btn"
                onClick={() => {
                  window.close();
                  setTimeout(() => {
                    if (!window.closed) {
                      window.location.hash = "#/taotools";
                    }
                  }, 120);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border/65 bg-card/80 text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer"
                aria-label="Close TaoMotion window"
                title="Close window"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

      {/* Main Compact Editor Card */}
      <div className="bg-card rounded-2xl border border-border/75 p-2.5 sm:p-3 space-y-2.5 shadow-sm">
        {/* Compact Video Preview Stage */}
        {!videoUrl ? (
          <button
            type="button"
            data-testid="taomotion-pick-video-btn"
            onClick={() => videoInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleSelectVideo(e.dataTransfer.files?.[0] ?? null);
            }}
            className="w-full h-[132px] sm:h-[152px] rounded-xl border border-dashed border-primary/35 bg-primary/[0.04] hover:bg-primary/[0.08] hover:border-primary/60 transition-all flex flex-col items-center justify-center gap-1.5 cursor-pointer text-center px-4"
          >
            <div className="h-9 w-9 rounded-xl bg-primary/12 text-primary flex items-center justify-center">
              <Upload className="h-4 w-4" />
            </div>
            <p className="text-xs font-semibold text-foreground">Select a video for Velocity</p>
            <p className="text-[11px] text-muted-foreground">
              MP4, MOV, WebM · or add a song &amp; beat marks below first
            </p>
          </button>
        ) : (
          <div className="relative rounded-xl bg-black/90 overflow-hidden flex items-center justify-center h-[165px] sm:h-[205px]">
            <video
              ref={videoElRef}
              src={videoUrl}
              playsInline
              muted={Boolean(songUrl && muteOriginalVideo)}
              onLoadedMetadata={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0.2) {
                  setSourceDuration(dur);
                  setPoints(createDefaultVelocityPoints(dur));
                  setSelectedPointId("vp-mid");
                }
              }}
              onClick={() => setIsPlaying((p) => !p)}
              className="h-full w-full object-contain cursor-pointer"
            />
            <div className="absolute top-2 left-2 flex items-center gap-1.5 rounded-md bg-black/65 backdrop-blur-sm px-2 py-0.5 text-[10.5px] font-mono tabular-nums text-white">
              <span>{currentSpeed.toFixed(2)}×</span>
            </div>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="absolute top-2 right-2 inline-flex h-6 items-center gap-1 rounded-md bg-black/65 backdrop-blur-sm px-2 text-[10.5px] font-medium text-white/90 hover:text-white cursor-pointer"
            >
              <Film className="h-3 w-3" />
              <span>Change</span>
            </button>
          </div>
        )}

        {/* Compact Transport + Song + Beat Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2 border-b border-border/55">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="taomotion-play-btn"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? "Pause preview" : "Play preview"}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground hover:opacity-90 cursor-pointer shrink-0"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
            </button>
            <span className="text-[11px] font-mono tabular-nums text-foreground">
              {formatMotionTime(playheadSrcSec)}
              <span className="text-muted-foreground"> / {formatMotionTime(sourceDuration)}</span>
            </span>
            <span className="text-[10.5px] font-mono tabular-nums text-primary/90">
              → {outputDuration.toFixed(1)}s
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {/* Add / Manage Song */}
            <button
              type="button"
              data-testid="taomotion-add-song-btn"
              onClick={() => songInputRef.current?.click()}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                songFile
                  ? "border-primary/45 bg-primary/10 text-primary"
                  : "border-border/70 bg-background/60 text-foreground hover:border-primary/40"
              }`}
              title={songFile ? songFile.name : "Add a song track"}
            >
              <Music className="h-3 w-3 shrink-0" />
              <span className="max-w-[82px] truncate">{songFile ? songFile.name : "+ Song"}</span>
            </button>

            {/* Drop Beat Mark */}
            <button
              type="button"
              data-testid="taomotion-add-beat-btn"
              onClick={handleAddBeatAtPlayhead}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/12 px-2 text-[11px] font-semibold text-amber-400 hover:bg-amber-500/20 transition-colors cursor-pointer whitespace-nowrap"
              title="Add beat mark at playhead (Shortcut: B)"
            >
              <Plus className="h-3 w-3 shrink-0" />
              <span>Beat</span>
              {beats.length > 0 && (
                <span className="font-mono tabular-nums text-[10px] opacity-85">({beats.length})</span>
              )}
            </button>

            {decodedSongPcm && (
              <button
                type="button"
                data-testid="taomotion-auto-beats-btn"
                onClick={handleAutoDetectBeats}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-border/70 bg-background/60 px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors cursor-pointer whitespace-nowrap"
                title="Auto-detect song beats"
              >
                <Sparkles className="h-3 w-3 text-amber-400 shrink-0" />
                <span>Auto</span>
              </button>
            )}

            {beats.length > 0 && (
              <>
                <button
                  type="button"
                  data-testid="taomotion-sync-beats-btn"
                  onClick={handleSyncVelocityToBeats}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2 text-[11px] font-semibold text-primary hover:bg-primary/20 transition-colors cursor-pointer whitespace-nowrap"
                  title="Generate velocity peaks on every beat mark"
                >
                  <Wand2 className="h-3 w-3 shrink-0" />
                  <span>Sync</span>
                </button>
                <button
                  type="button"
                  data-testid="taomotion-clear-beats-btn"
                  onClick={() => {
                    commitHistorySnapshot(points, beats);
                    setBeats([]);
                  }}
                  aria-label="Clear all beat marks"
                  className="inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                  title="Clear beat marks"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Optional Ultra-Compact Song Offset Bar when a song is loaded */}
        {songFile && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <Music className="h-3 w-3 text-primary shrink-0" />
              <span className="truncate font-medium text-foreground max-w-[140px] sm:max-w-[220px]">
                {songFile.name}
              </span>
              <span className="text-muted-foreground font-mono tabular-nums">
                Start {songOffsetSec.toFixed(1)}s
              </span>
              <button
                type="button"
                aria-label="Song start minus 0.5s"
                onClick={() => setSongOffsetSec((s) => Math.max(0, Number((s - 0.5).toFixed(1))))}
                className="h-5 w-5 inline-flex items-center justify-center rounded border border-border/70 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Minus className="h-2.5 w-2.5" />
              </button>
              <button
                type="button"
                aria-label="Song start plus 0.5s"
                onClick={() =>
                  setSongOffsetSec((s) =>
                    Math.min(Math.max(0, songDuration - 1), Number((s + 0.5).toFixed(1))),
                  )
                }
                className="h-5 w-5 inline-flex items-center justify-center rounded border border-border/70 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Plus className="h-2.5 w-2.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMuteOriginalVideo((m) => !m)}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-border/65 px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                title="Toggle original video audio"
              >
                {muteOriginalVideo ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3 text-primary" />}
                <span>{muteOriginalVideo ? "Clip Muted" : "Clip Audio"}</span>
              </button>
              <button
                type="button"
                aria-label="Remove song"
                onClick={() => {
                  if (songUrl) URL.revokeObjectURL(songUrl);
                  setSongFile(null);
                  setSongUrl(null);
                  setDecodedSongPcm(null);
                  setWaveformPeaks([]);
                  setSongOffsetSec(0);
                }}
                className="h-6 w-6 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-destructive cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        {/* Graph Toolbar: Size Shrink (XS/S/M) + Width Scale / Zoom + Snap + Point Edit */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            {/* Graph Height Compactness Toggle */}
            <div
              role="group"
              aria-label="Graph height"
              className="inline-flex items-center rounded-lg bg-muted/50 p-0.5 text-[10.5px]"
            >
              {(["xs", "s", "m"] as GraphSizePreset[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  data-testid={`taomotion-graph-size-${sz}`}
                  onClick={() => setGraphSize(sz)}
                  className={`h-6 px-1.5 rounded-md font-semibold uppercase transition-colors cursor-pointer ${
                    graphSize === sz
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title={`Graph height: ${sz.toUpperCase()}`}
                >
                  {sz}
                </button>
              ))}
            </div>

            {/* Graph Width / Zoom Controls (Shrink smaller to 0.65x or zoom in up to 6x for beat precision) */}
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border/65 bg-background/50 px-1 h-7">
              <button
                type="button"
                data-testid="taomotion-graph-shrink-btn"
                disabled={graphScaleIdx <= 0}
                onClick={() => setGraphScaleIdx((i) => Math.max(0, i - 1))}
                aria-label="Make graph smaller"
                className="h-5 w-5 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
                title="Make graph smaller / zoom out"
              >
                <ZoomOut className="h-3 w-3" />
              </button>
              <span
                data-testid="taomotion-graph-scale-label"
                className="text-[10.5px] font-mono tabular-nums text-foreground px-1 min-w-[34px] text-center"
              >
                {graphScale}×
              </span>
              <button
                type="button"
                data-testid="taomotion-graph-zoom-btn"
                disabled={graphScaleIdx >= GRAPH_SCALE_STEPS.length - 1}
                onClick={() => setGraphScaleIdx((i) => Math.min(GRAPH_SCALE_STEPS.length - 1, i + 1))}
                aria-label="Zoom graph in"
                className="h-5 w-5 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
                title="Zoom graph in for beat precision"
              >
                <ZoomIn className="h-3 w-3" />
              </button>
            </div>

            {/* Snap to Beat */}
            <button
              type="button"
              data-testid="taomotion-snap-btn"
              onClick={() => setSnapToBeat((s) => !s)}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-1.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                snapToBeat
                  ? "border-amber-500/45 bg-amber-500/12 text-amber-400"
                  : "border-border/65 bg-background/50 text-muted-foreground hover:text-foreground"
              }`}
              title="Snap velocity nodes to beat marks"
            >
              <Magnet className="h-3 w-3" />
              <span className="hidden sm:inline">Snap</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            {/* Curve Mode */}
            <div className="inline-flex items-center rounded-lg bg-muted/50 p-0.5 text-[10.5px]">
              {(["smooth", "linear", "step"] as VelocityCurveMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`taomotion-curve-${mode}`}
                  onClick={() => setCurveMode(mode)}
                  className={`h-6 px-1.5 rounded-md font-medium capitalize transition-colors cursor-pointer ${
                    curveMode === mode
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="taomotion-add-point-btn"
              onClick={() => handleAddPointAt(playheadSrcSec || sourceDuration * 0.5)}
              className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-border/65 bg-background/60 px-2 text-[10.5px] font-semibold text-foreground hover:border-primary/40 cursor-pointer"
              title="Add velocity keyframe at playhead"
            >
              <Plus className="h-3 w-3 text-primary" />
              <span>Pt</span>
            </button>

            <button
              type="button"
              data-testid="taomotion-del-point-btn"
              disabled={!canDeleteSelected}
              onClick={handleDeleteSelectedPoint}
              aria-label="Delete selected keyframe"
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg border border-border/65 bg-background/60 text-muted-foreground hover:text-destructive disabled:opacity-35 cursor-pointer"
              title="Delete selected point"
            >
              <Trash2 className="h-3 w-3" />
            </button>

            <button
              type="button"
              data-testid="taomotion-reset-curve-btn"
              onClick={handleResetCurve}
              aria-label="Reset velocity curve"
              className="inline-flex h-8 w-8 sm:h-7 sm:w-7 items-center justify-center rounded-lg border border-border/65 bg-background/60 text-muted-foreground hover:text-foreground hover:border-primary/40 cursor-pointer"
              title="Reset curve to 1×"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Interactive Velocity Graph + Aligned Waveform & Beat Marks */}
        <div
          ref={graphScrollRef}
          data-testid="taomotion-graph-viewport"
          className="rounded-xl border border-border/65 bg-background/70 overflow-x-auto select-none touch-none"
        >
          <div
            style={{
              width: `${SVG_W}px`,
              marginInline: graphScale < 1 ? "auto" : undefined,
            }}
            className="text-primary transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
          >
            <svg
              ref={graphSvgRef}
              data-testid="taomotion-velocity-graph"
              width={SVG_W}
              height={graphHeight}
              viewBox={`0 0 ${SVG_W} ${graphHeight}`}
              className={`block ${isScrubbingPlayhead ? "cursor-ew-resize" : "cursor-crosshair"}`}
              onPointerDown={(e) => {
                startPlayheadScrub(e);
              }}
              onPointerMove={handleGraphPointerMove}
              onPointerUp={handleGraphPointerUp}
              onPointerCancel={handleGraphPointerUp}
              onDoubleClick={(e) => {
                const { x, y } = clientToSvgCoords(e.clientX, e.clientY);
                handleAddPointAt(xToTime(x), yToSpeed(y));
              }}
            >
              <defs>
                <linearGradient id="taomotion-curve-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Subtle Horizontal Speed Guide Lines (5x, 2.5x, 1x, 0.1x) */}
              {[5, 2.5, 1, 0.1].map((spd) => {
                const y = speedToY(spd);
                const isNormal = spd === 1;
                return (
                  <g key={spd}>
                    <line
                      x1={PAD_X}
                      x2={SVG_W - 12}
                      y1={y}
                      y2={y}
                      stroke="currentColor"
                      strokeOpacity={isNormal ? 0.24 : 0.09}
                      strokeDasharray={isNormal ? "4 3" : undefined}
                      strokeWidth={isNormal ? 1.1 : 0.8}
                      className="text-foreground"
                    />
                    <text
                      x={4}
                      y={Math.min(graphHeight - 3, Math.max(9, y + 3))}
                      fontSize="9"
                      className="fill-muted-foreground font-mono"
                    >
                      {spd}×
                    </text>
                  </g>
                );
              })}

              {/* Song Waveform Bars aligned behind curve */}
              {waveformPeaks.length > 0 &&
                waveformPeaks.map((amp, i) => {
                  const barW = plotW / waveformPeaks.length;
                  const bx = PAD_X + i * barW;
                  const barH = Math.max(2, amp * plotH * 0.52);
                  const by = PAD_Y + plotH - barH;
                  return (
                    <rect
                      key={i}
                      x={bx}
                      y={by}
                      width={Math.max(1.2, barW * 0.65)}
                      height={barH}
                      rx={0.8}
                      fill="currentColor"
                      fillOpacity="0.22"
                    />
                  );
                })}

              {/* Vertical Beat Marks spanning full graph height */}
              {beats.map((beat) => {
                const bx = timeToX(beat.time);
                const isSnapped = snappedBeatId === beat.id;
                return (
                  <g key={beat.id} data-testid={`taomotion-beat-${beat.id}`}>
                    <line
                      x1={bx}
                      x2={bx}
                      y1={5}
                      y2={graphHeight - 4}
                      stroke={isSnapped ? "#fbbf24" : "#f59e0b"}
                      strokeOpacity={isSnapped ? 0.95 : 0.6}
                      strokeWidth={isSnapped ? 1.8 : 1.1}
                      strokeDasharray={isSnapped ? undefined : "2 2"}
                    />
                    <polygon
                      points={`${bx},2 ${bx + 4.5},6.5 ${bx},11 ${bx - 4.5},6.5`}
                      fill="#f59e0b"
                      className="cursor-pointer"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        seekToSourceTime(beat.time);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        seekToSourceTime(beat.time);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setBeats((prev) => prev.filter((b) => b.id !== beat.id));
                      }}
                    />
                  </g>
                );
              })}

              {/* Area Fill + Velocity Curve Stroke */}
              <path d={curvePaths.fillD} fill="url(#taomotion-curve-fill)" />
              <path
                d={curvePaths.lineD}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinejoin="round"
                strokeLinecap="round"
              />

              {/* Draggable White Playhead Bar */}
              <g
                data-testid="taomotion-playhead-handle"
                className="cursor-ew-resize"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startPlayheadScrub(e);
                }}
              >
                {/* Wide transparent grab zone along the entire white bar for smooth mouse & touch dragging */}
                <rect
                  x={timeToX(playheadSrcSec) - 10}
                  y={0}
                  width={20}
                  height={graphHeight}
                  fill="transparent"
                />
                {/* Vertical white preview needle */}
                <line
                  x1={timeToX(playheadSrcSec)}
                  x2={timeToX(playheadSrcSec)}
                  y1={0}
                  y2={graphHeight}
                  stroke="#ffffff"
                  strokeOpacity={isScrubbingPlayhead ? 1 : 0.9}
                  strokeWidth={isScrubbingPlayhead ? 2 : 1.4}
                />
                {/* Crisp top grab cap */}
                <rect
                  x={timeToX(playheadSrcSec) - 5}
                  y={0.5}
                  width={10}
                  height={7}
                  rx={2.5}
                  fill="#ffffff"
                  stroke="#09090b"
                  strokeWidth={0.8}
                />
              </g>

              {/* Draggable Velocity Keyframe Nodes */}
              {sortedPoints.map((pt) => {
                const cx = timeToX(pt.time);
                const cy = speedToY(pt.speed);
                const isSelected = pt.id === selectedPointId;
                const isDragging = pt.id === draggingPointId;
                return (
                  <g
                    key={pt.id}
                    data-testid={`taomotion-node-${pt.id}`}
                    className="cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      (e.currentTarget as SVGGElement).setPointerCapture?.(e.pointerId);
                      setSelectedPointId(pt.id);
                      setDraggingPointId(pt.id);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPointId(pt.id);
                      seekToSourceTime(pt.time);
                    }}
                  >
                    {/* Invisible generous touch hit area */}
                    <circle cx={cx} cy={cy} r={12} fill="transparent" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isDragging ? 6 : isSelected ? 5.2 : 4.2}
                      fill={isSelected ? "currentColor" : "#18181b"}
                      stroke={isSelected ? "#ffffff" : "currentColor"}
                      strokeWidth={isSelected ? 2 : 2}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Selected Node Micro-Inspector + One-Tap Velocity Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1">
            {VELOCITY_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`taomotion-preset-${preset.id}`}
                onClick={() => handleApplyPreset(preset.id)}
                className="h-6 rounded-md border border-border/65 bg-background/50 px-2 text-[10.5px] font-medium text-muted-foreground hover:text-foreground hover:border-primary/45 transition-colors cursor-pointer whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>

          {selectedPoint && (
            <div className="flex items-center gap-2 text-[10.5px] font-mono tabular-nums text-muted-foreground">
              <span>@{selectedPoint.time.toFixed(2)}s</span>
              <input
                type="range"
                aria-label="Selected point speed"
                min={MIN_VELOCITY_SPEED}
                max={MAX_VELOCITY_SPEED}
                step={0.05}
                value={selectedPoint.speed}
                onChange={(e) => {
                  const val = clampSpeed(Number(e.target.value));
                  setPoints((prev) =>
                    prev.map((p) => (p.id === selectedPoint.id ? { ...p, speed: val } : p)),
                  );
                }}
                className="w-20 accent-primary cursor-pointer"
              />
              <span className="font-semibold text-primary w-9 text-right">
                {selectedPoint.speed.toFixed(2)}×
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}
