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
} from "@/lib/download-folder";
import {
  clampPercent,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import {
  finishLiveDownloadNotif,
  startLiveDownloadNotif,
  updateLiveDownloadNotif,
} from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";

export type TrackDownloadState = {
  status: "idle" | "queued" | "downloading" | "saved" | "error";
  percent?: number;
  error?: string;
};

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
  const { toast } = useToast();

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(tracks.map((t) => t.id)),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFormatId, setSelectedFormatId] = useState<string>(
    defaultFormatId ?? formatOptions[0]?.id ?? "mp3",
  );
  const [saveMode, setSaveMode] = useState<PlaylistSaveMode>("zip");
  const [targetName, setTargetName] = useState<string>(() =>
    sanitizeFolderSegment(title, platform === "spotify" ? "Spotify Playlist" : "YouTube Playlist"),
  );

  const [downloading, setDownloading] = useState(false);
  const [overallProgress, setOverallProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [trackStates, setTrackStates] = useState<Record<string, TrackDownloadState>>({});
  const [completionInfo, setCompletionInfo] = useState<{
    savedCount: number;
    failedCount: number;
    locationLabel: string;
    mode: PlaylistSaveMode;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);

  // Reset selection & default output name whenever a new playlist loads
  useEffect(() => {
    setSelectedIds(new Set(tracks.map((t) => t.id)));
    setTargetName(
      sanitizeFolderSegment(
        title,
        platform === "spotify" ? "Spotify Playlist" : "YouTube Playlist",
      ),
    );
    setTrackStates({});
    setCompletionInfo(null);
    setSearchQuery("");
  }, [sourceUrl, title, tracks, platform]);

  const activeFormat = useMemo(
    () => formatOptions.find((f) => f.id === selectedFormatId) ?? formatOptions[0],
    [formatOptions, selectedFormatId],
  );

  const visibleTracks = useMemo(() => {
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
  const noneSelected = selectedIds.size === 0;
  const totalDurationLabel = useMemo(() => formatTotalPlaylistDuration(tracks), [tracks]);
  const canCreateFolderDirectly = useMemo(() => supportsDirectFolderCreation(), []);

  const failedTrackIds = useMemo(
    () =>
      tracks
        .filter((t) => trackStates[t.id]?.status === "error")
        .map((t) => t.id),
    [tracks, trackStates],
  );

  const toggleTrack = (id: string) => {
    if (downloading) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAll = () => {
    if (downloading) return;
    if (searchQuery.trim()) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleTracks.forEach((t) => next.add(t.id));
        return next;
      });
    } else {
      setSelectedIds(new Set(tracks.map((t) => t.id)));
    }
  };

  const handleDeselectAll = () => {
    if (downloading) return;
    if (searchQuery.trim()) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleTracks.forEach((t) => next.delete(t.id));
        return next;
      });
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelectOnlyFailed = () => {
    if (downloading || failedTrackIds.length === 0) return;
    setSelectedIds(new Set(failedTrackIds));
  };

  const handleStop = () => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
  };

  const handleDownloadSelected = async () => {
    if (!activeFormat || selectedTracks.length === 0) return;

    if (!folderName) {
      onOpenFolderPicker?.();
      return;
    }

    const cleanOutputName = sanitizeFolderSegment(
      targetName || title,
      platform === "spotify" ? "Spotify Playlist" : "YouTube Playlist",
    );

    setDownloading(true);
    setCompletionInfo(null);
    stopRequestedRef.current = false;

    const initialStates: Record<string, TrackDownloadState> = {};
    for (const t of selectedTracks) {
      initialStates[t.id] = { status: "queued" };
    }
    setTrackStates(initialStates);

    const taskId = `${platform}-playlist-${Date.now()}`;
    const total = selectedTracks.length;
    startLiveDownloadNotif(
      taskId,
      `${title} (${total} ${total === 1 ? "track" : "tracks"})`,
      saveMode === "folder" ? `${folderName}/${cleanOutputName}` : folderName,
    );

    let savedCount = 0;
    let failedCount = 0;
    const usedFilenames = new Set<string>();

    try {
      let zipInstance: JSZipType | null = null;
      let zipFolder: JSZipType | null = null;
      let preparedSubfolder: Awaited<ReturnType<typeof preparePlaylistSubfolder>> | null = null;

      if (saveMode === "zip") {
        setOverallProgress({ percent: 1, status: "Preparing ZIP archive…" });
        const mod = await import("jszip");
        const JSZipCtor = (mod.default ?? mod) as unknown as new () => JSZipType;
        zipInstance = new JSZipCtor();
        zipFolder = zipInstance.folder(cleanOutputName);
      } else {
        setOverallProgress({ percent: 1, status: `Creating folder "${cleanOutputName}"…` });
        preparedSubfolder = await preparePlaylistSubfolder(folderName, cleanOutputName);
      }

      const downloadWeight = saveMode === "zip" ? 82 : 98;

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

          if (saveMode === "zip" && zipFolder) {
            zipFolder.file(filename, blob);
          } else if (preparedSubfolder) {
            await saveBlobToSubfolder(blob, filename, preparedSubfolder, undefined, {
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
          finishLiveDownloadNotif(taskId, false, cleanOutputName, folderName, "Download stopped.");
          toast({
            title: "Playlist Download Stopped",
            description: "No files were saved before stopping.",
          });
          return;
        }
        throw new Error("Could not download any of the selected tracks. Please try again.");
      }

      if (saveMode === "zip" && zipInstance) {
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
        });

        await saveBlobToDevice(
          zipBlob,
          zipFilename,
          folderName,
          (p) => {
            setOverallProgress(p);
            updateLiveDownloadNotif(taskId, p);
          },
          { startPercent: 94, endPercent: 100 },
        );

        const locationLabel = `Documents/${folderName}/${zipFilename}`;
        finishLiveDownloadNotif(taskId, true, zipFilename, folderName);
        setCompletionInfo({
          savedCount,
          failedCount,
          locationLabel,
          mode: "zip",
        });

        saveLocalHistoryRecord({
          title: `${title} (${savedCount} tracks)`,
          author: subtitle,
          authorUsername: subtitle,
          thumbnail,
          quality: `${activeFormat.label} ZIP`,
          sourceUrl,
          downloadUrl: null,
          platform,
        });

        toast({
          title: stopRequestedRef.current ? "Partial ZIP Saved" : "Playlist ZIP Ready!",
          description: `Saved ${savedCount} ${savedCount === 1 ? "track" : "tracks"} to ${locationLabel}`,
        });
      } else {
        const displayPath = preparedSubfolder?.displayPath ?? `${folderName}/${cleanOutputName}`;
        const locationLabel = `Documents/${displayPath}`;
        finishLiveDownloadNotif(taskId, true, `${savedCount} tracks`, displayPath);
        setCompletionInfo({
          savedCount,
          failedCount,
          locationLabel,
          mode: "folder",
        });

        saveLocalHistoryRecord({
          title: `${title} (${savedCount} tracks)`,
          author: subtitle,
          authorUsername: subtitle,
          thumbnail,
          quality: `${activeFormat.label} Folder`,
          sourceUrl,
          downloadUrl: null,
          platform,
        });

        toast({
          title: stopRequestedRef.current ? "Partial Folder Saved" : "Playlist Saved to Folder!",
          description:
            preparedSubfolder?.usedNativeOrFsApi
              ? `Saved ${savedCount} ${savedCount === 1 ? "track" : "tracks"} inside ${locationLabel}`
              : `Downloaded ${savedCount} ${savedCount === 1 ? "track" : "tracks"} (${cleanOutputName}). Tip: use ZIP mode on mobile browsers to bundle into one file.`,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Playlist download failed";
      finishLiveDownloadNotif(taskId, false, cleanOutputName, folderName, msg);
      toast({
        title: "Playlist Download Failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setDownloading(false);
      setOverallProgress({ percent: 0 });
    }
  };

  const PlatformIcon = platform === "spotify" ? SiSpotify : SiYoutube;
  const platformColor = platform === "spotify" ? "text-emerald-500" : "text-red-500";
  const thumbAspect = platform === "spotify" ? "aspect-square w-20" : "aspect-video w-28";

  return (
    <div
      data-testid={`${platform}-playlist-card`}
      className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm"
    >
      {/* Header */}
      <div className="p-4 space-y-3">
        {headerExtra}

        <div className="flex gap-3.5 items-start">
          <div
            className={`relative shrink-0 rounded-xl overflow-hidden bg-secondary border border-border ${thumbAspect}`}
          >
            {thumbnail ? (
              <img
                src={thumbnail}
                alt={title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <PlatformIcon className={`w-7 h-7 opacity-40 ${platformColor}`} />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 min-w-0">
              <PlatformIcon className={`w-3.5 h-3.5 shrink-0 ${platformColor}`} />
              <span className="truncate">{collectionTypeLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{subtitle}</span>
            </p>
            <h3 className="text-base font-bold text-foreground leading-snug line-clamp-2">
              {title}
            </h3>
            <p className="text-xs text-muted-foreground font-mono tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>
                {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
                {truncated && totalTrackCount && totalTrackCount > tracks.length
                  ? ` of ${totalTrackCount}`
                  : ""}
              </span>
              {totalDurationLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{totalDurationLabel}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <a
                href={sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline font-sans"
              >
                <span>Open</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </p>
          </div>
        </div>
      </div>

      {/* Format selector (when multiple options exist, e.g. YouTube MP3 / MP4 qualities) */}
      {formatOptions.length > 1 && (
        <div className="px-4 pb-3 border-t border-border/60 pt-3">
          <p className="text-xs font-medium text-muted-foreground mb-2">Download format</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Playlist download format">
            {formatOptions.map((opt) => {
              const active = activeFormat?.id === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={downloading}
                  onClick={() => setSelectedFormatId(opt.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 disabled:opacity-50 ${
                    active
                      ? "bg-primary border-primary text-primary-foreground shadow-sm"
                      : "border-border bg-secondary/45 text-muted-foreground hover:border-primary/45 hover:text-foreground"
                  }`}
                >
                  {opt.isAudio && <Music className="w-3.5 h-3.5 shrink-0" />}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Track selection toolbar */}
      <div className="px-4 py-3 border-t border-border/60 space-y-2.5 bg-secondary/20">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p
            data-testid="playlist-selection-count"
            className="text-xs font-semibold text-foreground tabular-nums"
          >
            {selectedIds.size} / {tracks.length} selected
          </p>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="button-select-all-tracks"
              disabled={downloading || (allSelected && !searchQuery.trim())}
              onClick={handleSelectAll}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:border-primary/50 hover:text-primary disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Select All
            </button>
            <button
              type="button"
              data-testid="button-deselect-all-tracks"
              disabled={downloading || noneSelected}
              onClick={handleDeselectAll}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-semibold text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear
            </button>
            {failedTrackIds.length > 0 && !downloading && (
              <button
                type="button"
                onClick={handleSelectOnlyFailed}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-500 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Failed ({failedTrackIds.length})</span>
              </button>
            )}
          </div>
        </div>

        {tracks.length > 5 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter songs by title or artist…"
              aria-label="Filter playlist tracks"
              className="h-9 pl-8 pr-8 rounded-xl bg-card border-border/80 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear track filter"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Scrollable track list */}
      <div
        role="list"
        aria-label="Playlist tracks"
        className="max-h-80 overflow-y-auto divide-y divide-border/50 border-t border-border/60"
      >
        {visibleTracks.length === 0 ? (
          <div className="py-8 px-4 text-center text-xs text-muted-foreground">
            No tracks match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          visibleTracks.map((track) => {
            const trackNumber = tracks.findIndex((t) => t.id === track.id) + 1;
            const isChecked = selectedIds.has(track.id);
            const state = trackStates[track.id];
            const isRowDownloading = state?.status === "downloading";
            const isRowSaved = state?.status === "saved";
            const isRowError = state?.status === "error";

            return (
              <button
                key={track.id}
                type="button"
                role="listitem"
                aria-pressed={isChecked}
                disabled={downloading}
                data-testid={`playlist-track-${track.id}`}
                onClick={() => toggleTrack(track.id)}
                className={`w-full min-h-[58px] px-4 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer disabled:cursor-default ${
                  isChecked ? "bg-primary/[0.06]" : "hover:bg-secondary/45"
                }`}
              >
                {/* Checkbox affordance */}
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                    isChecked
                      ? "bg-primary border-primary text-primary-foreground"
                      : "border-border bg-background/70 text-transparent"
                  }`}
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                </span>

                {/* Track index */}
                <span className="w-5 shrink-0 text-[11px] font-mono tabular-nums text-muted-foreground text-right">
                  {trackNumber}
                </span>

                {/* Track thumbnail */}
                <div
                  className={`relative shrink-0 rounded-lg overflow-hidden bg-secondary border border-border/70 ${
                    platform === "spotify" ? "w-10 h-10" : "w-14 aspect-video"
                  }`}
                >
                  {track.thumbnail ? (
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Music className="w-4 h-4 text-muted-foreground/50" />
                    </div>
                  )}
                </div>

                {/* Track metadata */}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-foreground truncate leading-snug">
                    {track.title}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5 flex items-center gap-1.5">
                    <span className="truncate">{track.artist}</span>
                    {isRowDownloading && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-primary font-semibold tabular-nums shrink-0">
                          {state.percent ?? 0}%
                        </span>
                      </>
                    )}
                    {isRowSaved && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-500 font-semibold shrink-0">Saved</span>
                      </>
                    )}
                    {isRowError && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-destructive font-semibold truncate">
                          {state.error || "Failed"}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                {/* Right duration or status icon */}
                <div className="shrink-0 flex items-center gap-1.5">
                  {isRowDownloading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  ) : isRowSaved ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : isRowError ? (
                    <AlertCircle className="w-4 h-4 text-destructive" />
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                      {formatTrackDuration(track.duration)}
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Save destination options: ZIP Archive vs Create New Folder */}
      <div className="p-4 border-t border-border/60 space-y-3 bg-secondary/15">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">Save selected tracks as</p>
          <div
            role="group"
            aria-label="Save mode"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-secondary/70 border border-border/70"
          >
            <button
              type="button"
              data-testid="save-mode-zip"
              disabled={downloading}
              onClick={() => setSaveMode("zip")}
              className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                saveMode === "zip"
                  ? "bg-card text-foreground shadow-sm border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Package className="w-3.5 h-3.5 shrink-0 text-primary" />
              <span>ZIP File</span>
            </button>
            <button
              type="button"
              data-testid="save-mode-folder"
              disabled={downloading}
              onClick={() => setSaveMode("folder")}
              className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                saveMode === "folder"
                  ? "bg-card text-foreground shadow-sm border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5 shrink-0 text-primary" />
              <span>New Folder</span>
            </button>
          </div>
        </div>

        {/* Editable ZIP or New Folder name */}
        <div className="space-y-1.5">
          <label
            htmlFor={`${platform}-playlist-output-name`}
            className="text-xs font-medium text-muted-foreground block"
          >
            {saveMode === "zip" ? "ZIP file name" : "New folder name"}
          </label>
          <div className="relative">
            <Input
              id={`${platform}-playlist-output-name`}
              data-testid="input-playlist-output-name"
              value={targetName}
              disabled={downloading}
              onChange={(e) => setTargetName(e.target.value)}
              placeholder={saveMode === "zip" ? "My Playlist" : "My New Folder"}
              className="h-10 rounded-xl bg-card border-border text-xs pr-12"
            />
            {saveMode === "zip" && (
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-muted-foreground">
                .zip
              </span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug">
            {saveMode === "zip" ? (
              <>
                Saves{" "}
                <strong className="text-foreground/90">
                  {sanitizeFolderSegment(targetName || title, "Playlist")}.zip
                </strong>{" "}
                inside {folderName || "HutaoTik Downloads"}.
              </>
            ) : canCreateFolderDirectly ? (
              <>
                Creates folder{" "}
                <strong className="text-foreground/90">
                  {folderName || "HutaoTik Downloads"}/
                  {sanitizeFolderSegment(targetName || title, "Playlist")}
                </strong>{" "}
                and saves each track inside it.
              </>
            ) : (
              <>
                Creates folder{" "}
                <strong className="text-foreground/90">
                  {sanitizeFolderSegment(targetName || title, "Playlist")}
                </strong>{" "}
                on supported devices; browsers without direct folder access will save each track individually.
              </>
            )}
          </p>
        </div>

        {/* Active progress */}
        {downloading && (
          <DownloadProgressCard
            title={
              saveMode === "zip"
                ? `Downloading & zipping ${selectedTracks.length} tracks…`
                : `Saving ${selectedTracks.length} tracks to new folder…`
            }
            progress={overallProgress}
            className=""
          />
        )}

        {/* Completion summary */}
        {completionInfo && !downloading && (
          <div className="animate-success-pop bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-emerald-500 leading-tight">
                {completionInfo.mode === "zip"
                  ? "Playlist ZIP Saved!"
                  : "Playlist Saved to New Folder!"}
              </p>
              <p className="text-[11px] text-foreground mt-0.5 tabular-nums">
                {completionInfo.savedCount}{" "}
                {completionInfo.savedCount === 1 ? "track" : "tracks"} saved
                {completionInfo.failedCount > 0
                  ? ` · ${completionInfo.failedCount} failed`
                  : ""}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1 truncate">
                <FolderCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">{completionInfo.locationLabel}</span>
              </p>
            </div>
          </div>
        )}

        {/* Primary Download / Stop CTA */}
        <div>
          {downloading ? (
            <Button
              type="button"
              variant="destructive"
              onClick={handleStop}
              className="w-full h-11 rounded-xl font-bold text-sm flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Download ({overallProgress.percent}%)</span>
            </Button>
          ) : !folderName ? (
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
              data-testid="button-download-playlist"
              disabled={noneSelected}
              onClick={() => void handleDownloadSelected()}
              className="w-full h-11 px-4 rounded-xl font-bold text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/25 flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {saveMode === "zip" ? (
                <Package className="w-4 h-4 shrink-0" />
              ) : (
                <FolderPlus className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate tabular-nums">
                {noneSelected
                  ? "Select at least 1 track"
                  : saveMode === "zip"
                    ? `Download ${selectedTracks.length} ${selectedTracks.length === 1 ? "Track" : "Tracks"} as ZIP`
                    : `Save ${selectedTracks.length} ${selectedTracks.length === 1 ? "Track" : "Tracks"} to New Folder`}
              </span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
