import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderCheck,
  Loader2,
  LockKeyhole,
  Music,
  RotateCcw,
} from "lucide-react";
import { SiSpotify } from "react-icons/si";
import { apiUrl } from "@/lib/api-url";
import { createTimedCache } from "@/lib/fetch-cache";
import { isSpotifyUrl } from "@/lib/spotify-url";
import {
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { saveBlobToDevice, WebAdGateCancelledError } from "@/lib/download-folder";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { notifyWebFetchComplete } from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";
import { isWebEdition } from "@/lib/web-edition";
import { PlaylistDownloaderCard } from "@/components/playlist-downloader-card";
import {
  formatTrackDuration,
  sanitizeTrackFileStem,
  type PlaylistFormatOption,
  type PlaylistTrack,
} from "@/lib/playlist-downloader";

interface SpotifyTrackResponse {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  thumbnail: string | null;
  spotifyUrl: string;
  previewUrl: string | null;
}

interface SpotifyCollectionResponse {
  id: string;
  type: "track" | "playlist" | "album";
  title: string;
  subtitle: string;
  thumbnail: string | null;
  sourceUrl: string;
  trackCount: number;
  truncated: boolean;
  tracks: SpotifyTrackResponse[];
}

const SPOTIFY_AUDIO_FORMATS: PlaylistFormatOption[] = [
  { id: "mp3", label: "MP3 Audio (192k)", extension: "mp3", isAudio: true },
];

const spotifyInfoCache = createTimedCache<SpotifyCollectionResponse>(300_000, 60);

async function parseSpotifyApiResponse<T>(response: Response): Promise<T> {
  const body = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    if (!response.ok) {
      throw new Error(`Spotify request failed (${response.status}).`);
    }
    throw new Error("The Spotify service returned an invalid response.");
  }

  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Spotify request failed (${response.status}).`;
    throw new Error(message);
  }
  return data as T;
}

interface SpotifySectionProps {
  url: string;
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}

export function SpotifySection({ url, folderName, onOpenFolderPicker }: SpotifySectionProps) {
  const { toast } = useToast();
  const [info, setInfo] = useState<SpotifyCollectionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingSingle, setDownloadingSingle] = useState(false);
  const [singleProgress, setSingleProgress] = useState<DownloadProgressState | null>(null);
  const [singleDownloadError, setSingleDownloadError] = useState<string | null>(null);
  const [singleSavedInfo, setSingleSavedInfo] = useState<{
    filename: string;
    folder: string;
    blobUrl?: string;
  } | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);

  const replaceActiveBlobUrl = (nextUrl: string | null) => {
    if (activeBlobUrlRef.current && activeBlobUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
    }
    activeBlobUrlRef.current = nextUrl;
  };

  useEffect(() => {
    return () => {
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!url || !isSpotifyUrl(url)) {
      setInfo(null);
      setError(null);
      setSingleDownloadError(null);
      replaceActiveBlobUrl(null);
      setSingleSavedInfo(null);
      return;
    }

    const cacheKey = url.trim();
    const cached = spotifyInfoCache.get(cacheKey);
    if (cached) {
      setInfo(cached);
      setError(null);
      setSingleDownloadError(null);
      setLoading(false);
      replaceActiveBlobUrl(null);
      setSingleSavedInfo(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSingleDownloadError(null);
    setInfo(null);
    replaceActiveBlobUrl(null);
    setSingleSavedInfo(null);

    fetch(apiUrl(`/api/spotify/info?url=${encodeURIComponent(url)}`), {
      signal: controller.signal,
    })
      .then((res) => parseSpotifyApiResponse<SpotifyCollectionResponse>(res))
      .then((data) => {
        if (controller.signal.aborted) return;
        spotifyInfoCache.set(cacheKey, data);
        setInfo(data);
        notifyWebFetchComplete("Spotify", data.title || "Spotify");
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load Spotify link.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [url]);

  const fetchSpotifyTrackBlob = async (
    track: PlaylistTrack,
    _format: PlaylistFormatOption,
    signal: AbortSignal,
    onProgress: (progress: DownloadProgressState) => void,
  ): Promise<Blob> => {
    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      url: track.url,
    });
    if (track.duration > 0) {
      params.set("duration", String(Math.round(track.duration)));
    }
    const res = await fetch(apiUrl(`/api/spotify/download?${params.toString()}`), {
      signal,
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) {
      await parseSpotifyApiResponse<{ error?: string }>(res);
      throw new Error(`Could not download "${track.title}".`);
    }
    const blob = await fetchBlobWithProgress(res, onProgress, {
      startPercent: 5,
      endPercent: 95,
      status: `Downloading audio: ${track.title}…`,
    });
    if (
      blob.size === 0 ||
      blob.type.includes("text/html") ||
      blob.type.includes("application/json")
    ) {
      throw new Error("The server returned an invalid audio file.");
    }
    return blob;
  };

  const webMode = isWebEdition();

  const handleDownloadSingleTrack = async () => {
    if (!info || info.tracks.length === 0) return;
    if (!webMode && !folderName) {
      onOpenFolderPicker?.();
      return;
    }
    const targetFolder = folderName || "HutaoTik Downloads";

    const track = info.tracks[0];
    setDownloadingSingle(true);
    setSingleDownloadError(null);
    replaceActiveBlobUrl(null);
    setSingleSavedInfo(null);
    setSingleProgress({ percent: 3, status: "Matching Spotify track audio…" });

    const baseName = track.artist
      ? `${sanitizeTrackFileStem(track.artist, "Spotify")} - ${sanitizeTrackFileStem(track.title, "Track")}`
      : sanitizeTrackFileStem(track.title, "Spotify Track");

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 150_000);
    try {
      const blob = await fetchSpotifyTrackBlob(
        {
          id: track.id,
          title: track.title,
          artist: track.artist,
          album: track.album,
          duration: track.duration,
          thumbnail: track.thumbnail,
          url: track.spotifyUrl,
        },
        SPOTIFY_AUDIO_FORMATS[0],
        controller.signal,
        setSingleProgress,
      );

      const ext = blob.type.includes("audio/mp4") || blob.type.includes("m4a") ? "m4a" : "mp3";
      const filename = `${baseName.slice(0, 88)}.${ext}`;

      await saveBlobToDevice(blob, filename, targetFolder, setSingleProgress, {
        startPercent: 92,
        endPercent: 100,
      });

      const dlParams = new URLSearchParams({
        title: track.title,
        artist: track.artist,
        url: track.spotifyUrl,
      });
      if (track.duration > 0) {
        dlParams.set("duration", String(Math.round(track.duration)));
      }
      const downloadUrl = apiUrl(`/api/spotify/download?${dlParams.toString()}`);

      saveLocalHistoryRecord({
        title: track.title,
        author: track.artist,
        authorUsername: track.artist,
        thumbnail: track.thumbnail ?? info.thumbnail,
        quality: ext === "m4a" ? "M4A Audio" : "MP3 Audio",
        sourceUrl: info.sourceUrl,
        downloadUrl,
        platform: "spotify",
      });

      const readyBlobUrl = webMode ? URL.createObjectURL(blob) : undefined;
      if (readyBlobUrl) {
        replaceActiveBlobUrl(readyBlobUrl);
      }

      setSingleSavedInfo({ filename, folder: targetFolder, blobUrl: readyBlobUrl });
      toast({
        title: "Spotify Track Saved",
        description: webMode
          ? `Downloaded ${filename} to your browser downloads.`
          : `Saved ${filename} to ${targetFolder}.`,
      });
    } catch (err: unknown) {
      if (err instanceof WebAdGateCancelledError) return;
      const isTimeout = err instanceof DOMException && err.name === "AbortError";
      const errMsg = isTimeout
        ? "Spotify download timed out. Please try again."
        : err instanceof Error
          ? err.message
          : "Could not download this track.";
      setSingleDownloadError(errMsg);
      toast({
        title: "Spotify Download Failed",
        description: errMsg,
        variant: "destructive",
      });
    } finally {
      window.clearTimeout(timeoutId);
      setDownloadingSingle(false);
      setSingleProgress(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-4 space-y-3 shadow-sm">
        <div className="flex gap-3.5">
          <Skeleton className="w-20 h-20 rounded-xl shrink-0" />
          <div className="flex-1 space-y-2 py-1">
            <Skeleton className="h-3.5 w-1/3 rounded-md" />
            <Skeleton className="h-4 w-3/4 rounded-md" />
            <Skeleton className="h-3 w-1/2 rounded-md" />
          </div>
        </div>
        <Skeleton className="h-11 w-full rounded-xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="animate-error-shake flex items-start gap-2.5 bg-destructive/10 border border-destructive/30 rounded-xl px-3 py-2.5">
        <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
        <p className="text-sm text-destructive leading-snug">{error}</p>
      </div>
    );
  }

  if (!info) return null;

  // Playlist or Album -> render shared multi-track picker with ZIP / New Folder options
  if (info.type === "playlist" || info.type === "album" || info.tracks.length > 1) {
    const playlistTracks: PlaylistTrack[] = info.tracks.map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album,
      duration: t.duration,
      thumbnail: t.thumbnail,
      url: t.spotifyUrl,
    }));

    return (
      <PlaylistDownloaderCard
        platform="spotify"
        collectionTypeLabel={info.type === "album" ? "Spotify Album" : "Spotify Playlist"}
        title={info.title}
        subtitle={info.subtitle}
        thumbnail={info.thumbnail}
        sourceUrl={info.sourceUrl}
        tracks={playlistTracks}
        totalTrackCount={info.trackCount}
        truncated={info.truncated}
        folderName={folderName}
        onOpenFolderPicker={onOpenFolderPicker}
        formatOptions={SPOTIFY_AUDIO_FORMATS}
        defaultFormatId="mp3"
        fetchTrackBlob={fetchSpotifyTrackBlob}
      />
    );
  }

  // Single Spotify track
  const single = info.tracks[0];
  if (!single) return null;

  return (
    <div
      data-testid="spotify-single-card"
      className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm"
    >
      <div className="flex gap-3.5 p-4">
        <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-xl overflow-hidden bg-secondary border border-border/80 flex items-center justify-center">
          {single.thumbnail || info.thumbnail ? (
            <img
              src={single.thumbnail || info.thumbnail || ""}
              alt={single.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <SiSpotify className="w-8 h-8 text-emerald-500/80" />
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
              <SiSpotify className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-semibold text-foreground/85">Spotify Track</span>
              {single.duration > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatTrackDuration(single.duration)}</span>
                </>
              )}
            </div>
            <h3 className="text-sm sm:text-base font-semibold text-foreground leading-snug line-clamp-2">
              {single.title}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {single.artist}
              {single.album ? ` · ${single.album}` : ""}
            </p>
          </div>

          <a
            href={info.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors mt-1.5 w-fit"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Open on Spotify</span>
          </a>
        </div>
      </div>

      <div className="px-4 pb-4 pt-3 border-t border-border/60 space-y-3">
        {downloadingSingle && singleProgress && (
          <DownloadProgressCard
            title={`Downloading ${single.title}`}
            progress={singleProgress}
            className=""
          />
        )}

        {singleDownloadError && !downloadingSingle && (
          <div className="rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2.5 space-y-2 text-xs">
            <div className="flex items-start gap-2 text-destructive">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-snug">{singleDownloadError}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadSingleTrack()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-background/80 px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        )}

        {singleSavedInfo && !downloadingSingle && (
          <div className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Audio Download Complete
                </p>
                <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                  {webMode
                    ? `${singleSavedInfo.filename} · Browser downloads`
                    : `${singleSavedInfo.folder}/${singleSavedInfo.filename}`}
                </p>
              </div>
            </div>
            {webMode && singleSavedInfo.blobUrl && (
              <a
                href={singleSavedInfo.blobUrl}
                download={singleSavedInfo.filename}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-300 transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Save File Again (if download didn&apos;t start)</span>
              </a>
            )}
          </div>
        )}

        {!webMode && !folderName ? (
          <Button
            type="button"
            onClick={() => onOpenFolderPicker?.()}
            className="w-full h-11 rounded-xl font-semibold text-sm bg-secondary hover:bg-secondary/80 text-foreground border border-border cursor-pointer"
          >
            <LockKeyhole className="w-4 h-4 mr-2" />
            Choose Download Folder First
          </Button>
        ) : (
          <Button
            type="button"
            disabled={downloadingSingle}
            onClick={() => void handleDownloadSingleTrack()}
            className="w-full h-11 rounded-xl font-semibold text-sm bg-emerald-500 hover:bg-emerald-600 text-white shadow-md shadow-emerald-500/20 cursor-pointer disabled:opacity-60"
          >
            {downloadingSingle ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Downloading MP3…
              </>
            ) : (
              <>
                <Download className="w-4 h-4 mr-2" />
                <Music className="w-4 h-4 mr-1.5" />
                Download MP3 Audio
              </>
            )}
          </Button>
        )}

        {!webMode && folderName && (
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <FolderCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">
              Saving to <strong className="font-medium text-foreground/85">{folderName}</strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
