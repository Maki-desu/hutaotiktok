import { useEffect, useMemo, useRef, useState } from "react";
import type JSZipType from "jszip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderCheck,
  FolderPlus,
  Loader2,
  LockKeyhole,
  Music,
  Package,
  RotateCcw,
  Search,
  Square,
  X,
} from "lucide-react";
import { SiSpotify, SiYoutube } from "react-icons/si";
import {
  buildUniqueTrackFilename,
  formatTotalPlaylistDuration,
  formatTrackDuration,
  type PlaylistFormatOption,
  type PlaylistSaveMode,
  type PlaylistTrack,
} from "@/lib/playlist-downloader";
import {
  preparePlaylistSubfolder,
  sanitizeFolderSegment,
  saveBlobToDevice,
  saveBlobToSubfolder,
  supportsDirectFolderCreation,
  WebAdGateCancelledError,
} from "@/lib/download-folder";
import { clampPercent, type DownloadProgressState } from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import {
  finishLiveDownloadNotif,
  startLiveDownloadNotif,
  updateLiveDownloadNotif,
} from "@/lib/notifications";
import { isWebEdition } from "@/lib/web-edition";
import { useToast } from "@/hooks/use-toast";

export type TrackDownloadStatus = "idle" | "queued" | "downloading" | "saved" | "error";

interface TrackRuntimeState {
  status: TrackDownloadStatus;
  percent?: number;
  error?: string;
}

export interface PlaylistDownloaderCardProps {
  platform: "spotify" | "youtube";
  collectionTypeLabel: string;
  title: string;
  subtitle: string;
  thumbnail: string | null;
  sourceUrl: string;
  tracks: PlaylistTrack[];
  totalTrackCount?: number;
  truncated?: boolean;
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
  formatOptions: PlaylistFormatOption[];
  defaultFormatId?: string;
  fetchTrackBlob: (
    track: PlaylistTrack,
    format: PlaylistFormatOption,
    signal: AbortSignal,
    onProgress: (progress: DownloadProgressState) => void,
  ) => Promise<Blob>;
  headerExtra?: React.ReactNode;
}

export function PlaylistDownloaderCard({
  platform,
  collectionTypeLabel,
  title,
  subtitle,
  thumbnail,
  sourceUrl,
  tracks,
  totalTrackCount,
  truncated = false,
  folderName,
  onOpenFolderPicker,
  formatOptions,
  defaultFormatId,
  fetchTrackBlob,
  headerExtra,
}: PlaylistDownloaderCardProps) {
  const webMode = isWebEdition();
  const { toast } = useToast();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(tracks.map((t) => t.id)),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [saveMode, setSaveMode] = useState<PlaylistSaveMode>("zip");
  const [outputName, setOutputName] = useState(() => sanitizeFolderSegment(title, "Playlist"));
  const [selectedFormatId, setSelectedFormatId] = useState(
    () => defaultFormatId ?? formatOptions[0]?.id ?? "audio",
  );
  const [trackStates, setTrackStates] = useState<Record<string, TrackRuntimeState>>({});
  const [downloading, setDownloading] = useState(false);
  const [overallProgress, setOverallProgress] = useState<DownloadProgressState | null>(null);
  const [summaryBanner, setSummaryBanner] = useState<{
    saved: number;
    failed: number;
    destination: string;
    mode: PlaylistSaveMode;
    blobUrl?: string;
    zipFilename?: string;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stopRequestedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const activeZipBlobUrlRef = useRef<string | null>(null);
  const directFolderAvailable = useMemo(() => supportsDirectFolderCreation(), []);

  const replaceActiveZipBlobUrl = (nextUrl: string | null) => {
    if (activeZipBlobUrlRef.current && activeZipBlobUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(activeZipBlobUrlRef.current);
    }
    activeZipBlobUrlRef.current = nextUrl;
  };

  useEffect(() => {
    setSelectedIds(new Set(tracks.map((t) => t.id)));
    setOutputName(sanitizeFolderSegment(title, "Playlist"));
    setSearchQuery("");
    setTrackStates({});
    replaceActiveZipBlobUrl(null);
    setSummaryBanner(null);
    setErrorMessage(null);
    setOverallProgress(null);
  }, [sourceUrl, title, tracks]);

  useEffect(() => {
    return () => {
      stopRequestedRef.current = true;
      abortRef.current?.abort();
      if (activeZipBlobUrlRef.current) {
        URL.revokeObjectURL(activeZipBlobUrlRef.current);
        activeZipBlobUrlRef.current = null;
      }
    };
  }, []);

  const activeFormat = useMemo(
    () => formatOptions.find((opt) => opt.id === selectedFormatId) ?? formatOptions[0],
    [formatOptions, selectedFormatId],
  );

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album && t.album.toLowerCase().includes(q)),
    );
  }, [tracks, searchQuery]);

  const selectedTracks = useMemo(
    () => tracks.filter((t) => selectedIds.has(t.id)),
    [tracks, selectedIds],
  );

  const allSelected = tracks.length > 0 && selectedIds.size === tracks.length;
  const totalDurationLabel = useMemo(() => formatTotalPlaylistDuration(tracks), [tracks]);
  const failedCountInStates = useMemo(
    () => Object.values(trackStates).filter((s) => s.status === "error").length,
    [trackStates],
  );

  const toggleTrack = (trackId: string) => {
    if (downloading) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const selectAllTracks = () => {
    if (downloading) return;
    if (searchQuery.trim()) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const t of filteredTracks) next.add(t.id);
        return next;
      });
      return;
    }
    setSelectedIds(new Set(tracks.map((t) => t.id)));
  };

  const clearSelection = () => {
    if (downloading) return;
    if (searchQuery.trim()) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const t of filteredTracks) next.delete(t.id);
        return next;
      });
      return;
    }
    setSelectedIds(new Set());
  };

  const selectFailedTracks = () => {
    if (downloading) return;
    const failed = tracks.filter((t) => trackStates[t.id]?.status === "error").map((t) => t.id);
    if (failed.length > 0) {
      setSelectedIds(new Set(failed));
    }
  };

  const handleStop = () => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
  };

  const handleStartDownload = async () => {
    if (!webMode && !folderName) {
      onOpenFolderPicker?.();
      return;
    }
    if (selectedTracks.length === 0 || !activeFormat) {
      setErrorMessage("Select at least one track to download.");
      return;
    }

    const effectiveSaveMode: PlaylistSaveMode = webMode ? "zip" : saveMode;
    const targetFolder = folderName || "Browser Downloads";
    const cleanOutputName = sanitizeFolderSegment(outputName, sanitizeFolderSegment(title, "Playlist"));
    setOutputName(cleanOutputName);
    setErrorMessage(null);
    replaceActiveZipBlobUrl(null);
    setSummaryBanner(null);
    setDownloading(true);
    stopRequestedRef.current = false;

    const total = selectedTracks.length;
    const initialStates: Record<string, TrackRuntimeState> = {};
    for (const track of selectedTracks) {
      initialStates[track.id] = { status: "queued" };
    }
    setTrackStates(initialStates);

    const taskId = `playlist_${platform}_${Date.now()}`;
    startLiveDownloadNotif(
      taskId,
      `${cleanOutputName} (${total} ${total === 1 ? "track" : "tracks"})`,
      effectiveSaveMode === "folder" ? `${targetFolder}/${cleanOutputName}` : targetFolder,
    );

    let savedCount = 0;
    let failedCount = 0;
    const usedFilenames = new Set<string>();

    try {
      let zipInstance: JSZipType | null = null;
      let zipFolder: JSZipType | null = null;
      let preparedSubfolder: Awaited<ReturnType<typeof preparePlaylistSubfolder>> | null = null;

      if (effectiveSaveMode === "zip") {
        setOverallProgress({ percent: 1, status: "Preparing ZIP archive…" });
        const mod = await import("jszip");
        const JSZipCtor = (mod.default ?? mod) as unknown as new () => JSZipType;
        zipInstance = new JSZipCtor();
        zipFolder = zipInstance.folder(cleanOutputName);
      } else {
        setOverallProgress({ percent: 1, status: `Creating folder "${cleanOutputName}"…` });
        preparedSubfolder = await preparePlaylistSubfolder(targetFolder, cleanOutputName);
      }

      const downloadWeight = effectiveSaveMode === "zip" ? 82 : 98;

      for (let i = 0; i < total; i += 1) {
        if (stopRequestedRef.current) break;

        const track = selectedTracks[i];
        const originalIndex = tracks.findIndex((t) => t.id === track.id);
        const filename = buildUniqueTrackFilename(
          track,
          originalIndex >= 0 ? originalIndex : i,
          activeFormat.extension,
          usedFilenames,
          platform === "spotify",
        );

        const controller = new AbortController();
        abortRef.current = controller;

        setTrackStates((prev) => ({
          ...prev,
          [track.id]: { status: "downloading", percent: 5 },
        }));

        const basePercent = Math.round((i / total) * downloadWeight);
        const stepSpan = downloadWeight / total;

        const updateCompositeProgress = (trackProg: DownloadProgressState) => {
          const frac = Math.max(0, Math.min(1, (trackProg.percent || 0) / 100));
          const combinedPercent = clampPercent(basePercent + frac * stepSpan);
          const status = `Downloading ${i + 1} of ${total}: ${track.title}`;
          setTrackStates((prev) => ({
            ...prev,
            [track.id]: { status: "downloading", percent: clampPercent(trackProg.percent) },
          }));
          const progressState: DownloadProgressState = {
            percent: combinedPercent,
            status,
          };
          setOverallProgress(progressState);
          updateLiveDownloadNotif(taskId, progressState);
        };

        updateCompositeProgress({ percent: 4, status: `Starting ${track.title}…` });

        try {
          const blob = await fetchTrackBlob(
            track,
            activeFormat,
            controller.signal,
            updateCompositeProgress,
          );

          if (blob.size === 0) {
            throw new Error("Empty media file returned.");
          }

          const effectiveFilename =
            activeFormat.isAudio && (blob.type.includes("audio/mp4") || blob.type.includes("m4a"))
              ? filename.replace(/\.mp3$/i, ".m4a")
              : filename;

          if (effectiveSaveMode === "zip" && zipFolder) {
            zipFolder.file(effectiveFilename, blob);
          } else if (preparedSubfolder) {
            await saveBlobToSubfolder(blob, effectiveFilename, preparedSubfolder, undefined, {
              startPercent: 90,
              endPercent: 100,
            });
          }

          savedCount += 1;
          setTrackStates((prev) => ({
            ...prev,
            [track.id]: { status: "saved", percent: 100 },
          }));
        } catch (err: unknown) {
          if (stopRequestedRef.current || controller.signal.aborted) {
            setTrackStates((prev) => ({
              ...prev,
              [track.id]: { status: "idle" },
            }));
            break;
          }
          failedCount += 1;
          const errMsg = err instanceof Error ? err.message : "Download failed";
          setTrackStates((prev) => ({
            ...prev,
            [track.id]: { status: "error", error: errMsg },
          }));
        } finally {
          abortRef.current = null;
        }
      }

      if (savedCount === 0) {
        if (stopRequestedRef.current) {
          finishLiveDownloadNotif(taskId, false, cleanOutputName, targetFolder, "Download stopped.");
          toast({
            title: "Playlist Download Stopped",
            description: "No files were saved before stopping.",
          });
          return;
        }
        throw new Error("Could not download any of the selected tracks. Please try again.");
      }

      if (effectiveSaveMode === "zip" && zipInstance) {
        const zipFilename = `${cleanOutputName}.zip`;
        const zipBlob = await zipInstance.generateAsync(
          { type: "blob" },
          (meta: { percent: number }) => {
            const pct = clampPercent(82 + (meta.percent / 100) * 12);
            const zipProgress: DownloadProgressState = {
              percent: pct,
              status: `Packaging ${savedCount} ${savedCount === 1 ? "track" : "tracks"} into ZIP…`,
            };
            setOverallProgress(zipProgress);
            updateLiveDownloadNotif(taskId, zipProgress);
          },
        );

        await saveBlobToDevice(
          zipBlob,
          zipFilename,
          targetFolder,
          (p) => {
            setOverallProgress(p);
            updateLiveDownloadNotif(taskId, p);
          },
          { startPercent: 94, endPercent: 100 },
        );

        const destination = webMode ? zipFilename : `${targetFolder}/${zipFilename}`;
        saveLocalHistoryRecord({
          title: `${cleanOutputName} (${savedCount} tracks ZIP)`,
          author: subtitle || (platform === "spotify" ? "Spotify" : "YouTube"),
          authorUsername: subtitle || platform,
          thumbnail,
          quality: `${activeFormat.label} · ZIP`,
          sourceUrl,
          downloadUrl: sourceUrl,
          platform,
        });

        finishLiveDownloadNotif(taskId, true, zipFilename, targetFolder);
        const readyZipUrl = webMode ? URL.createObjectURL(zipBlob) : undefined;
        if (readyZipUrl) {
          replaceActiveZipBlobUrl(readyZipUrl);
        }
        setSummaryBanner({
          saved: savedCount,
          failed: failedCount,
          destination,
          mode: "zip",
          blobUrl: readyZipUrl,
          zipFilename,
        });
        toast({
          title: "Playlist ZIP Saved",
          description: webMode
            ? `Downloaded ${savedCount} ${savedCount === 1 ? "track" : "tracks"} as ${zipFilename}${failedCount > 0 ? ` (${failedCount} skipped)` : ""}.`
            : `Saved ${savedCount} ${savedCount === 1 ? "track" : "tracks"} to ${destination}${failedCount > 0 ? ` (${failedCount} skipped)` : ""}.`,
        });
      } else {
        const destination = preparedSubfolder?.displayPath ?? `${targetFolder}/${cleanOutputName}`;
        saveLocalHistoryRecord({
          title: `${cleanOutputName} (${savedCount} tracks folder)`,
          author: subtitle || (platform === "spotify" ? "Spotify" : "YouTube"),
          authorUsername: subtitle || platform,
          thumbnail,
          quality: `${activeFormat.label} · Folder`,
          sourceUrl,
          downloadUrl: sourceUrl,
          platform,
        });

        finishLiveDownloadNotif(taskId, true, `${savedCount} files`, destination);
        setSummaryBanner({
          saved: savedCount,
          failed: failedCount,
          destination,
          mode: "folder",
        });
        toast({
          title: "Playlist Folder Saved",
          description: `Saved ${savedCount} ${savedCount === 1 ? "track" : "tracks"} into ${destination}${failedCount > 0 ? ` (${failedCount} skipped)` : ""}.`,
        });
      }
    } catch (err: unknown) {
      if (err instanceof WebAdGateCancelledError) return;
      const msg = err instanceof Error ? err.message : "Playlist download failed.";
      setErrorMessage(msg);
      finishLiveDownloadNotif(taskId, false, cleanOutputName, targetFolder, msg);
      toast({
        title: "Playlist Download Failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setDownloading(false);
      setOverallProgress(null);
      stopRequestedRef.current = false;
      abortRef.current = null;
    }
  };

  const brandColorClass = platform === "spotify" ? "text-emerald-500" : "text-red-500";
  const brandBgClass =
    platform === "spotify"
      ? "bg-emerald-500 hover:bg-emerald-600 text-white shadow-emerald-500/20"
      : "bg-red-500 hover:bg-red-600 text-white shadow-red-500/20";
  const brandAccentBorder =
    platform === "spotify" ? "border-emerald-500/45 bg-emerald-500/10" : "border-red-500/45 bg-red-500/10";
  const brandCheckBg =
    platform === "spotify"
      ? "bg-emerald-500 border-emerald-500 text-white"
      : "bg-red-500 border-red-500 text-white";

  const displayTotal = totalTrackCount && totalTrackCount > tracks.length ? totalTrackCount : tracks.length;
  const cleanPreviewName = sanitizeFolderSegment(outputName, sanitizeFolderSegment(title, "Playlist"));

  return (
    <div
      data-testid={`playlist-card-${platform}`}
      className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm"
    >
      {headerExtra && <div className="px-4 pt-4">{headerExtra}</div>}

      {/* Header */}
      <div className="flex gap-3.5 p-4">
        <div className="relative w-20 h-20 sm:w-24 sm:h-24 shrink-0 rounded-xl overflow-hidden bg-secondary border border-border/80 flex items-center justify-center">
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : platform === "spotify" ? (
            <SiSpotify className="w-8 h-8 text-emerald-500/80" />
          ) : (
            <SiYoutube className="w-8 h-8 text-red-500/80" />
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-1">
              {platform === "spotify" ? (
                <SiSpotify className={`w-3.5 h-3.5 shrink-0 ${brandColorClass}`} />
              ) : (
                <SiYoutube className={`w-3.5 h-3.5 shrink-0 ${brandColorClass}`} />
              )}
              <span className="font-semibold text-foreground/85 truncate">
                {collectionTypeLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums whitespace-nowrap">
                {displayTotal} {displayTotal === 1 ? "track" : "tracks"}
              </span>
              {totalDurationLabel && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline">·</span>
                  <span className="hidden sm:inline tabular-nums whitespace-nowrap">
                    {totalDurationLabel}
                  </span>
                </>
              )}
            </div>

            <h3 className="text-sm sm:text-base font-semibold text-foreground leading-snug line-clamp-2">
              {title}
            </h3>
            {subtitle && (
              <p className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</p>
            )}
          </div>

          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors mt-1.5 w-fit"
          >
            <ExternalLink className="w-3 h-3" />
            <span>Open original</span>
          </a>
        </div>
      </div>

      {truncated && (
        <div className="px-4 pb-3">
          <p className="text-[11px] text-muted-foreground leading-snug">
            Showing the first {tracks.length} tracks of this playlist.
          </p>
        </div>
      )}

      {/* Format Selector (only shown when multiple formats like YouTube MP3 / MP4 exist) */}
      {formatOptions.length > 1 && (
        <div className="px-4 pb-3 border-t border-border/60 pt-3">
          <p className="text-xs font-medium text-muted-foreground mb-2">Download format</p>
          <div className="flex flex-wrap gap-1.5">
            {formatOptions.map((opt) => {
              const active = opt.id === activeFormat?.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={downloading}
                  onClick={() => setSelectedFormatId(opt.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                    active
                      ? `${brandAccentBorder} text-foreground`
                      : "border-border bg-secondary/50 text-muted-foreground hover:text-foreground hover:bg-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Track Picker Toolbar */}
      <div className="px-4 py-3 border-t border-border/60 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-foreground">Tracks</span>
            <span aria-hidden="true" className="text-muted-foreground">·</span>
            <span
              data-testid="playlist-selected-count"
              className="text-muted-foreground tabular-nums"
            >
              {selectedIds.size} of {tracks.length} selected
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="playlist-select-all"
              disabled={downloading || (allSelected && !searchQuery.trim())}
              onClick={selectAllTracks}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border border-border bg-secondary/60 text-foreground hover:bg-secondary disabled:opacity-45 cursor-pointer transition-colors whitespace-nowrap"
            >
              Select All
            </button>
            <button
              type="button"
              data-testid="playlist-clear-all"
              disabled={downloading || selectedIds.size === 0}
              onClick={clearSelection}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border border-border bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-45 cursor-pointer transition-colors whitespace-nowrap"
            >
              Clear
            </button>
            {failedCountInStates > 0 && !downloading && (
              <button
                type="button"
                onClick={selectFailedTracks}
                className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 cursor-pointer transition-colors inline-flex items-center gap-1 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Failed ({failedCountInStates})</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter box for longer playlists */}
        {tracks.length > 5 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter songs by title or artist…"
              disabled={downloading}
              className="h-9 pl-8 pr-8 text-xs bg-secondary/50 border-border/80 rounded-xl"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear track filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Scrollable Track List */}
        <div
          data-testid="playlist-track-list"
          className="max-h-[340px] overflow-y-auto divide-y divide-border/50 rounded-xl border border-border/70 bg-background/40"
        >
          {filteredTracks.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              No tracks match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            filteredTracks.map((track) => {
              const originalIndex = tracks.findIndex((t) => t.id === track.id);
              const isSelected = selectedIds.has(track.id);
              const state = trackStates[track.id];

              return (
                <button
                  key={track.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  data-testid={`playlist-track-row-${track.id}`}
                  disabled={downloading}
                  onClick={() => toggleTrack(track.id)}
                  className={`w-full min-h-[56px] px-3 py-2 flex items-center gap-3 text-left transition-colors cursor-pointer disabled:cursor-default ${
                    isSelected
                      ? "bg-card/85 hover:bg-secondary/60"
                      : "bg-transparent opacity-65 hover:opacity-95 hover:bg-secondary/35"
                  }`}
                >
                  {/* Checkbox */}
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? brandCheckBg
                        : "border-muted-foreground/45 bg-background/60"
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.75]" />}
                  </span>

                  {/* Track number */}
                  <span className="w-5 text-[11px] font-mono text-muted-foreground text-right tabular-nums shrink-0">
                    {originalIndex + 1}
                  </span>

                  {/* Thumbnail */}
                  <div className="w-9 h-9 rounded-lg overflow-hidden bg-secondary border border-border/60 shrink-0 flex items-center justify-center">
                    {track.thumbnail ? (
                      <img
                        src={track.thumbnail}
                        alt=""
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Music className="w-4 h-4 text-muted-foreground" />
                    )}
                  </div>

                  {/* Title + artist */}
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-foreground truncate leading-snug">
                      {track.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate leading-snug mt-0.5">
                      {track.artist}
                      {state?.status === "error" && state.error ? (
                        <span className="text-destructive"> · {state.error}</span>
                      ) : null}
                    </p>
                  </div>

                  {/* Right status or duration */}
                  <div className="shrink-0 flex items-center gap-1.5">
                    {state?.status === "downloading" ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary tabular-nums">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {typeof state.percent === "number" ? `${state.percent}%` : ""}
                      </span>
                    ) : state?.status === "saved" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : state?.status === "error" ? (
                      <AlertCircle className="w-4 h-4 text-destructive" />
                    ) : (
                      <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                        {formatTrackDuration(track.duration)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Save Destination Mode: ZIP File vs New Folder (New Folder is Android APK only) */}
      <div className="px-4 py-3 border-t border-border/60 space-y-3">
        {!webMode && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Save selected tracks as</p>
            <div
              role="group"
              aria-label="Save mode"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-secondary/70 border border-border/70"
            >
              <button
                type="button"
                data-testid="playlist-save-mode-zip"
                disabled={downloading}
                onClick={() => setSaveMode("zip")}
                className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  saveMode === "zip"
                    ? "bg-card text-foreground shadow-sm border border-border/80"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Package className={`w-4 h-4 shrink-0 ${saveMode === "zip" ? brandColorClass : ""}`} />
                <span>ZIP File</span>
              </button>
              <button
                type="button"
                data-testid="playlist-save-mode-folder"
                disabled={downloading}
                onClick={() => setSaveMode("folder")}
                className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                  saveMode === "folder"
                    ? "bg-card text-foreground shadow-sm border border-border/80"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FolderPlus className={`w-4 h-4 shrink-0 ${saveMode === "folder" ? brandColorClass : ""}`} />
                <span>New Folder</span>
              </button>
            </div>
          </div>
        )}

        {/* Custom Archive / Folder Name */}
        <div className="space-y-1.5">
          <label
            htmlFor={`playlist-output-name-${platform}`}
            className="text-xs font-medium text-muted-foreground block"
          >
            {webMode || saveMode === "zip" ? "ZIP file name" : "New folder name"}
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={`playlist-output-name-${platform}`}
              data-testid="playlist-output-name"
              type="text"
              value={outputName}
              onChange={(e) => setOutputName(e.target.value)}
              disabled={downloading}
              placeholder={webMode || saveMode === "zip" ? "My Playlist" : "My Playlist Folder"}
              className="h-10 text-xs bg-secondary/50 border-border/80 rounded-xl"
            />
            {(webMode || saveMode === "zip") && (
              <span className="text-xs font-mono text-muted-foreground shrink-0">.zip</span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug">
            {webMode
              ? `Downloads ${cleanPreviewName}.zip containing all selected tracks to your browser downloads.`
              : saveMode === "zip"
                ? `Saves as ${folderName ? `${folderName}/` : ""}${cleanPreviewName}.zip containing all selected tracks.`
                : directFolderAvailable
                  ? `Creates ${folderName ? `${folderName}/` : ""}${cleanPreviewName} and saves each selected track inside it.`
                  : `Downloads each track directly (or pick a folder on Android/Chrome/Edge to auto-create ${cleanPreviewName}/).`}
          </p>
        </div>

        {/* Progress Bar */}
        {downloading && overallProgress && (
          <DownloadProgressCard
            title={
              webMode || saveMode === "zip"
                ? `Building ${cleanPreviewName}.zip`
                : `Saving into ${cleanPreviewName}`
            }
            progress={overallProgress}
            className=""
          />
        )}

        {/* Error Box */}
        {errorMessage && (
          <div className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="leading-snug">{errorMessage}</p>
          </div>
        )}

        {/* Success Summary */}
        {summaryBanner && !downloading && (
          <div
            data-testid="playlist-success-banner"
            className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                  Saved {summaryBanner.saved} {summaryBanner.saved === 1 ? "track" : "tracks"}
                  {summaryBanner.failed > 0 ? ` · ${summaryBanner.failed} skipped` : ""}
                </p>
                <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                  {summaryBanner.destination}
                </p>
              </div>
            </div>
            {webMode && summaryBanner.blobUrl && summaryBanner.zipFilename && (
              <a
                href={summaryBanner.blobUrl}
                download={summaryBanner.zipFilename}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-300 transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Save ZIP Again (if download didn&apos;t start)</span>
              </a>
            )}
          </div>
        )}

        {/* Action Buttons */}
        {!webMode && !folderName ? (
          <Button
            type="button"
            onClick={() => onOpenFolderPicker?.()}
            className="w-full h-11 rounded-xl font-semibold text-sm bg-secondary hover:bg-secondary/80 text-foreground border border-border cursor-pointer"
          >
            <LockKeyhole className="w-4 h-4 mr-2" />
            Choose Download Folder First
          </Button>
        ) : downloading ? (
          <div className="flex gap-2">
            <Button
              type="button"
              disabled
              className="flex-1 h-11 rounded-xl font-semibold text-sm"
            >
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Downloading {selectedTracks.length} {selectedTracks.length === 1 ? "track" : "tracks"}…
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleStop}
              className="h-11 px-4 rounded-xl font-semibold text-xs border-destructive/40 text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
            >
              <Square className="w-3.5 h-3.5 mr-1.5 fill-current" />
              Stop
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            data-testid="playlist-download-btn"
            disabled={selectedTracks.length === 0}
            onClick={() => void handleStartDownload()}
            className={`w-full h-11 rounded-xl font-semibold text-sm shadow-md cursor-pointer disabled:opacity-50 ${brandBgClass}`}
          >
            <Download className="w-4 h-4 mr-2" />
            {selectedTracks.length === 0
              ? "Select Tracks to Download"
              : webMode || saveMode === "zip"
                ? `Download ${selectedTracks.length} ${selectedTracks.length === 1 ? "Song" : "Songs"} as ZIP`
                : `Download ${selectedTracks.length} ${selectedTracks.length === 1 ? "Song" : "Songs"} to New Folder`}
          </Button>
        )}

        {!webMode && folderName && !downloading && (
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <FolderCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">
              Base folder: <strong className="font-medium text-foreground/85">{folderName}</strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
