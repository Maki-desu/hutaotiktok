import { useEffect, useState } from "react";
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
} from "lucide-react";
import { SiSpotify } from "react-icons/si";
import { apiUrl } from "@/lib/api-url";
import { isSpotifyUrl } from "@/lib/spotify-url";
import { createTimedCache } from "@/lib/fetch-cache";
import {
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { saveBlobToDevice } from "@/lib/download-folder";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { PlaylistDownloaderCard } from "@/components/playlist-downloader-card";
import {
  formatTrackDuration,
  sanitizeTrackFileStem,
  type PlaylistFormatOption,
  type PlaylistTrack,
} from "@/lib/playlist-downloader";
import { notifyWebFetchComplete } from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";

export interface SpotifyTrackResponse {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  duration: number;
  thumbnail: string | null;
  spotifyUrl: string;
  previewUrl: string | null;
}

export interface SpotifyInfoResponse {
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

interface Props {
  url: string;
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}

const SPOTIFY_FORMAT_OPTIONS: PlaylistFormatOption[] = [
  { id: "mp3", label: "MP3 Audio", extension: "mp3", isAudio: true },
];

const spotifyInfoCache = createTimedCache<SpotifyInfoResponse>(300_000, 60);

async function parseSpotifyApiResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    if (!response.ok && response.status >= 500) {
      throw new Error("The Spotify service is currently unavailable. Please try again later.");
    }
    throw new Error(`Spotify request failed (${response.status}).`);
  }
  if (!response.ok) {
    const msg =
      typeof parsed === "object" &&
      parsed !== null &&
      "error" in parsed &&
      typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `Spotify request failed (${response.status}).`;
    throw new Error(msg);
  }
  return parsed as T;
}

export async function fetchSpotifyTrackBlob(
  track: Pick<PlaylistTrack, "title" | "artist" | "url">,
  signal: AbortSignal,
  onProgress: (progress: DownloadProgressState) => void,
): Promise<Blob> {
  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
  });
  if (track.url && isSpotifyUrl(track.url)) {
    params.set("url", track.url);
  }
  const resp = await fetch(apiUrl(`/api/spotify/download?${params.toString()}`), {
    signal,
    referrerPolicy: "no-referrer",
  });
  if (!resp.ok) {
    await parseSpotifyApiResponse<{ error?: string }>(resp);
    throw new Error(`Spotify download failed (${resp.status}).`);
  }
  const blob = await fetchBlobWithProgress(resp, onProgress, {
    startPercent: 5,
    endPercent: 95,
    status: `Downloading ${track.title}…`,
  });
  if (blob.size === 0 || blob.type.includes("text/html") || blob.type.includes("application/json")) {
    throw new Error("The server returned an invalid audio file.");
  }
  return blob;
}

export function SpotifySection({ url, folderName, onOpenFolderPicker }: Props) {
  const [info, setInfo] = useState<SpotifyInfoResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadingSingle, setDownloadingSingle] = useState(false);
  const [singleProgress, setSingleProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [singleSuccess, setSingleSuccess] = useState<{ filename: string; folder: string } | null>(
    null,
  );
  const { toast } = useToast();

  useEffect(() => {
    if (!isSpotifyUrl(url)) {
      setInfo(null);
      setError(null);
      setSingleSuccess(null);
      return;
    }

    const cached = spotifyInfoCache.get(url);
    if (cached) {
      setInfo(cached);
      setError(null);
      setLoading(false);
      setSingleSuccess(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setInfo(null);
    setError(null);
    setSingleSuccess(null);

    fetch(apiUrl(`/api/spotify/info?url=${encodeURIComponent(url)}`), {
      signal: controller.signal,
    })
      .then((res) => parseSpotifyApiResponse<SpotifyInfoResponse>(res))
      .then((data) => {
        if (controller.signal.aborted) return;
        spotifyInfoCache.set(url, data);
        notifyWebFetchComplete("Spotify", data.title);
        setInfo(data);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof Error ? cause.message : "Could not load this Spotify link.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [url]);

  if (loading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-4 space-y-3">
        <div className="flex gap-3.5">
          <Skeleton className="w-20 h-20 rounded-xl bg-secondary/60 shrink-0" />
          <div className="flex-1 space-y-2.5 pt-1">
            <Skeleton className="h-3 w-28 bg-secondary/60 rounded" />
            <Skeleton className="h-4 w-3/4 bg-secondary/60 rounded" />
            <Skeleton className="h-3 w-1/2 bg-secondary/60 rounded" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500 shrink-0" />
          <span>Loading Spotify tracks…</span>
        </div>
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

  if (!info || info.tracks.length === 0) return null;

  // Playlist or Album (or multi-track collection) -> Full interactive track picker + ZIP / New Folder save
  if (info.type !== "track" || info.tracks.length > 1) {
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
        formatOptions={SPOTIFY_FORMAT_OPTIONS}
        defaultFormatId="mp3"
        fetchTrackBlob={(track, _format, signal, onProgress) =>
          fetchSpotifyTrackBlob(track, signal, onProgress)
        }
      />
    );
  }

  // Single Spotify track view
  const singleTrack = info.tracks[0];
  const handleDownloadSingle = async () => {
    if (!folderName) {
      onOpenFolderPicker?.();
      return;
    }

    setDownloadingSingle(true);
    setSingleProgress({ percent: 2, status: "Matching Spotify audio stream…" });
    setSingleSuccess(null);

    const safeStem = sanitizeTrackFileStem(
      singleTrack.artist ? `${singleTrack.artist} - ${singleTrack.title}` : singleTrack.title,
      "Spotify Track",
    );
    const filename = `${safeStem}.mp3`;

    try {
      const controller = new AbortController();
      const blob = await fetchSpotifyTrackBlob(
        {
          title: singleTrack.title,
          artist: singleTrack.artist,
          url: singleTrack.spotifyUrl,
        },
        controller.signal,
        (p) => setSingleProgress({ ...p, percent: Math.min(88, p.percent) }),
      );

      await saveBlobToDevice(blob, filename, folderName, setSingleProgress, {
        startPercent: 88,
        endPercent: 100,
      });

      saveLocalHistoryRecord({
        title: singleTrack.title,
        author: singleTrack.artist,
        authorUsername: singleTrack.artist,
        thumbnail: singleTrack.thumbnail,
        quality: "MP3",
        sourceUrl: singleTrack.spotifyUrl,
        downloadUrl: null,
        platform: "spotify",
      });

      setSingleSuccess({ filename, folder: folderName });
      toast({
        title: "Spotify Download Complete!",
        description: `Saved to Documents/${folderName}/${filename}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Download failed";
      toast({
        title: "Spotify Download Failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setDownloadingSingle(false);
      setSingleProgress({ percent: 0 });
    }
  };

  return (
    <div
      data-testid="spotify-track-card"
      className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm"
    >
      <div className="flex gap-3.5 p-4 items-center">
        <div className="w-20 h-20 shrink-0 rounded-xl overflow-hidden bg-secondary border border-border">
          {singleTrack.thumbnail ? (
            <img
              src={singleTrack.thumbnail}
              alt={singleTrack.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <SiSpotify className="w-7 h-7 text-emerald-500/40" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <SiSpotify className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>Spotify Track</span>
            {singleTrack.duration > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatTrackDuration(singleTrack.duration)}
                </span>
              </>
            )}
          </p>
          <p className="text-sm font-bold text-foreground leading-snug line-clamp-2">
            {singleTrack.title}
          </p>
          <p className="text-xs text-muted-foreground truncate flex items-center gap-2">
            <span className="truncate">{singleTrack.artist}</span>
            <a
              href={singleTrack.spotifyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline shrink-0"
            >
              <span>Open</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </p>
        </div>
      </div>

      {downloadingSingle && (
        <DownloadProgressCard
          title={`Downloading Spotify MP3 to ${folderName}…`}
          progress={singleProgress}
        />
      )}

      {singleSuccess && !downloadingSingle && (
        <div className="px-4 pb-3 animate-success-pop">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-emerald-500 leading-tight">
                Spotify Track Saved!
              </p>
              <p className="text-[11px] text-foreground font-medium truncate mt-0.5">
                {singleSuccess.filename}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1 truncate">
                <FolderCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">Documents/{singleSuccess.folder}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="px-4 pb-4">
        {!folderName ? (
          <Button
            type="button"
            onClick={onOpenFolderPicker}
            className="w-full h-11 rounded-xl font-bold text-xs sm:text-sm bg-amber-500/15 border border-amber-500/40 text-amber-500 hover:bg-amber-500/25 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LockKeyhole className="w-4 h-4 shrink-0" />
            <span>Select a download location to continue</span>
          </Button>
        ) : (
          <Button
            type="button"
            disabled={downloadingSingle}
            onClick={() => void handleDownloadSingle()}
            className="w-full h-11 px-4 rounded-xl font-bold text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/25 flex items-center justify-center gap-2 cursor-pointer"
          >
            {downloadingSingle ? (
              <>
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
                <span className="truncate tabular-nums">
                  Downloading… {singleProgress.percent}%
                </span>
              </>
            ) : (
              <>
                <Music className="w-4 h-4 shrink-0" />
                <Download className="w-4 h-4 shrink-0" />
                <span className="truncate">Save MP3 to {folderName}</span>
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
