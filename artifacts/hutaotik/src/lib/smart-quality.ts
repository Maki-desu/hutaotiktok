export interface QualityCandidate {
  height?: number | null;
  fps?: number | null;
  qualityLabel?: string | null;
  id?: string | null;
  isAudio?: boolean;
}

export interface ParsedQualitySpec {
  height: number;
  fps: number;
  is4k: boolean;
  isAudio: boolean;
  normalizedLabel: string;
}

export interface SmartQualityFallbackResult<T extends QualityCandidate> {
  item: T | null;
  fallbackUsed: boolean;
  requestedLabel: string;
  resolvedLabel: string;
}

export function parseQualitySpec(
  raw: string | number | null | undefined,
  explicitFps?: number | null,
): ParsedQualitySpec {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const height = Math.round(raw);
    const fps = explicitFps && explicitFps >= 50 ? Math.round(explicitFps) : 30;
    return {
      height,
      fps,
      is4k: height >= 2160,
      isAudio: false,
      normalizedLabel: formatQualityLabel(height, fps),
    };
  }

  const text = String(raw ?? "").trim().toLowerCase();
  if (!text) {
    return { height: 0, fps: 30, is4k: false, isAudio: false, normalizedLabel: "Best" };
  }

  if (/\b(audio|mp3|m4a|opus|wav|sound)\b/.test(text)) {
    return { height: 0, fps: 0, is4k: false, isAudio: true, normalizedLabel: "Audio" };
  }

  if (/\b(4k|uhd|2160p?)\b/.test(text)) {
    const fps = /\b60\b|p60/.test(text) || (explicitFps ?? 0) >= 50 ? 60 : 30;
    return {
      height: 2160,
      fps,
      is4k: true,
      isAudio: false,
      normalizedLabel: fps >= 50 ? "4K60" : "4K",
    };
  }

  if (/\b(2k|qhd|1440p?)\b/.test(text)) {
    const fps = /\b60\b|p60/.test(text) || (explicitFps ?? 0) >= 50 ? 60 : 30;
    return {
      height: 1440,
      fps,
      is4k: false,
      isAudio: false,
      normalizedLabel: fps >= 50 ? "1440p60" : "1440p",
    };
  }

  if (/\b(best|highest|hd|original)\b/.test(text)) {
    const fps = /\b60\b|p60/.test(text) || (explicitFps ?? 0) >= 50 ? 60 : 30;
    return {
      height: 2160,
      fps,
      is4k: true,
      isAudio: false,
      normalizedLabel: "Best",
    };
  }

  const match = text.match(/(\d{3,4})\s*p(?:\s*(\d{2,3}))?/i) ?? text.match(/^(\d{3,4})$/);
  if (match) {
    const height = Number.parseInt(match[1], 10);
    const parsedFps = match[2] ? Number.parseInt(match[2], 10) : 0;
    const fps = parsedFps >= 50 ? parsedFps : explicitFps && explicitFps >= 50 ? Math.round(explicitFps) : 30;
    return {
      height: Number.isFinite(height) ? height : 0,
      fps,
      is4k: height >= 2160,
      isAudio: false,
      normalizedLabel: formatQualityLabel(height, fps),
    };
  }

  if (/\b(normal|standard|balanced)\b/.test(text)) {
    return { height: 720, fps: 30, is4k: false, isAudio: false, normalizedLabel: "720p" };
  }
  if (/\b(low|sd|compact|saver)\b/.test(text)) {
    return { height: 480, fps: 30, is4k: false, isAudio: false, normalizedLabel: "480p" };
  }

  return {
    height: 0,
    fps: explicitFps && explicitFps >= 50 ? Math.round(explicitFps) : 30,
    is4k: false,
    isAudio: false,
    normalizedLabel: String(raw ?? "").trim() || "Best",
  };
}

export function formatQualityLabel(height: number, fps = 30): string {
  if (height >= 2160) return fps >= 50 ? "4K60" : "4K";
  if (height > 0) return fps >= 50 ? `${height}p60` : `${height}p`;
  return "Best";
}

function getCandidateSpec<T extends QualityCandidate>(candidate: T): ParsedQualitySpec {
  if (candidate.isAudio) {
    return { height: 0, fps: 0, is4k: false, isAudio: true, normalizedLabel: "Audio" };
  }
  const fromLabel = parseQualitySpec(candidate.qualityLabel ?? candidate.id ?? "", candidate.fps);
  if (typeof candidate.height === "number" && candidate.height > 0) {
    const fps =
      candidate.fps && candidate.fps >= 50
        ? Math.round(candidate.fps)
        : fromLabel.fps >= 50
          ? fromLabel.fps
          : 30;
    return {
      height: Math.round(candidate.height),
      fps,
      is4k: candidate.height >= 2160,
      isAudio: false,
      normalizedLabel: candidate.qualityLabel?.trim() || formatQualityLabel(Math.round(candidate.height), fps),
    };
  }
  return fromLabel;
}

/**
 * Smart Quality Fallback:
 * Picks an exact match if present; otherwise automatically chooses the closest lower quality
 * (preferring the same resolution at standard fps before dropping resolution, e.g. 1080p60 -> 1080p -> 720p,
 * and 4K -> 1440p -> 1080p). If no lower quality exists, grabs the closest available option instead of failing.
 */
export function resolveSmartQualityFallback<T extends QualityCandidate>(
  options: ReadonlyArray<T>,
  requested: string | number | null | undefined,
): SmartQualityFallbackResult<T> {
  const reqSpec = parseQualitySpec(requested);
  if (options.length === 0) {
    return {
      item: null,
      fallbackUsed: false,
      requestedLabel: reqSpec.normalizedLabel,
      resolvedLabel: "",
    };
  }

  const annotated = options.map((item) => ({ item, spec: getCandidateSpec(item) }));

  if (reqSpec.isAudio) {
    const audio = annotated.find((c) => c.spec.isAudio);
    if (audio) {
      return {
        item: audio.item,
        fallbackUsed: false,
        requestedLabel: "Audio",
        resolvedLabel: audio.spec.normalizedLabel,
      };
    }
  }

  const videoCandidates = annotated.filter((c) => !c.spec.isAudio);
  const pool = videoCandidates.length > 0 ? videoCandidates : annotated;

  if (reqSpec.normalizedLabel === "Best") {
    const best = [...pool].sort((a, b) => {
      if (b.spec.height !== a.spec.height) return b.spec.height - a.spec.height;
      return b.spec.fps - a.spec.fps;
    })[0];
    return {
      item: best.item,
      fallbackUsed: false,
      requestedLabel: "Best",
      resolvedLabel: best.spec.normalizedLabel,
    };
  }

  if (reqSpec.height > 0) {
    // 1. Exact height & fps tier match
    const exactMatch = pool.find(
      (c) =>
        c.spec.height === reqSpec.height &&
        ((reqSpec.fps >= 50 && c.spec.fps >= 50) || (reqSpec.fps < 50 && c.spec.fps < 50)),
    );
    if (exactMatch) {
      return {
        item: exactMatch.item,
        fallbackUsed: false,
        requestedLabel: reqSpec.normalizedLabel,
        resolvedLabel: exactMatch.spec.normalizedLabel,
      };
    }

    // 2. Same height, lower fps (e.g., 1080p60 -> 1080p)
    if (reqSpec.fps >= 50) {
      const sameHeightLowerFps = pool
        .filter((c) => c.spec.height === reqSpec.height)
        .sort((a, b) => b.spec.fps - a.spec.fps)[0];
      if (sameHeightLowerFps) {
        return {
          item: sameHeightLowerFps.item,
          fallbackUsed: true,
          requestedLabel: reqSpec.normalizedLabel,
          resolvedLabel: sameHeightLowerFps.spec.normalizedLabel,
        };
      }
    }

    // 3. Closest strictly lower resolution (highest available fps at that resolution)
    const lowerPool = pool
      .filter((c) => c.spec.height > 0 && c.spec.height < reqSpec.height)
      .sort((a, b) => {
        if (b.spec.height !== a.spec.height) return b.spec.height - a.spec.height;
        return b.spec.fps - a.spec.fps;
      });
    if (lowerPool.length > 0) {
      return {
        item: lowerPool[0].item,
        fallbackUsed: true,
        requestedLabel: reqSpec.normalizedLabel,
        resolvedLabel: lowerPool[0].spec.normalizedLabel,
      };
    }

    // 4. Same height higher fps if user asked for standard fps and only 60fps exists
    const sameHeightAny = pool.find((c) => c.spec.height === reqSpec.height);
    if (sameHeightAny) {
      return {
        item: sameHeightAny.item,
        fallbackUsed: true,
        requestedLabel: reqSpec.normalizedLabel,
        resolvedLabel: sameHeightAny.spec.normalizedLabel,
      };
    }

    // 5. Fallback to lowest available above requested so we never fail
    const abovePool = pool
      .filter((c) => c.spec.height > reqSpec.height)
      .sort((a, b) => {
        if (a.spec.height !== b.spec.height) return a.spec.height - b.spec.height;
        return a.spec.fps - b.spec.fps;
      });
    if (abovePool.length > 0) {
      return {
        item: abovePool[0].item,
        fallbackUsed: true,
        requestedLabel: reqSpec.normalizedLabel,
        resolvedLabel: abovePool[0].spec.normalizedLabel,
      };
    }
  }

  return {
    item: pool[0].item,
    fallbackUsed: false,
    requestedLabel: reqSpec.normalizedLabel,
    resolvedLabel: pool[0].spec.normalizedLabel,
  };
}

export function formatSmartFallbackNotice(
  result: SmartQualityFallbackResult<QualityCandidate>,
): string | null {
  if (!result.fallbackUsed || !result.resolvedLabel) return null;
  return `${result.requestedLabel} unavailable — grabbed ${result.resolvedLabel} automatically.`;
}
