import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileAudio,
  FileImage,
  FileVideo,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  deleteDownloadedFileEntry,
  listDownloadedFiles,
  supportsNativeFileDeletion,
  type DownloadedFileEntry,
} from "@/lib/downloaded-files";
import { getStoredFolderName } from "@/lib/download-folder";
import { onLocalHistoryChanged } from "@/lib/local-history";
import { canOpenPcDownloadsFolder, openPcDownloadsFolder } from "@/lib/web-edition";

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function FileTypeIcon({ filename, quality }: { filename: string; quality?: string }) {
  const lower = `${filename} ${quality || ""}`.toLowerCase();
  if (/\.(mp3|m4a|wav|opus|flac|ogg)$/.test(lower) || lower.includes("audio")) {
    return <FileAudio className="h-5 w-5 text-emerald-400" />;
  }
  if (/\.(jpg|jpeg|png|webp|gif|avif)$/.test(lower) || lower.includes("gif") || lower.includes("photo")) {
    return <FileImage className="h-5 w-5 text-sky-400" />;
  }
  return <FileVideo className="h-5 w-5 text-primary" />;
}

const PLATFORM_LABELS: Record<string, string> = {
  tiktok: "TikTok",
  youtube: "YouTube",
  twitter: "X / Twitter",
  instagram: "Instagram",
  facebook: "Facebook",
  pinterest: "Pinterest",
  reddit: "Reddit",
  threads: "Threads",
  spotify: "Spotify",
  terabox: "TeraBox",
};

export default function DownloadsPage() {
  const { toast } = useToast();
  const [files, setFiles] = useState<DownloadedFileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [subfolderFilter, setSubfolderFilter] = useState<string>("all");
  const [pendingDelete, setPendingDelete] = useState<DownloadedFileEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const baseFolder = getStoredFolderName() || "Taotik Downloads";
  const nativeDeleteAvailable = supportsNativeFileDeletion();
  const canOpenFolder = canOpenPcDownloadsFolder();

  const refreshFiles = useCallback(async () => {
    setLoading(true);
    try {
      const next = await listDownloadedFiles();
      setFiles(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshFiles();
    return onLocalHistoryChanged(() => void refreshFiles());
  }, [refreshFiles]);

  const availablePlatforms = useMemo(() => {
    const set = new Set<string>();
    for (const f of files) {
      if (f.platform) set.add(f.platform);
    }
    return Array.from(set).sort();
  }, [files]);

  const availableSubfolders = useMemo(() => {
    const set = new Set<string>();
    for (const f of files) {
      if (f.subfolderName) set.add(f.subfolderName);
    }
    return Array.from(set).sort();
  }, [files]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((entry) => {
      if (platformFilter !== "all" && entry.platform !== platformFilter) return false;
      if (subfolderFilter !== "all" && entry.subfolderName !== subfolderFilter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.filename.toLowerCase().includes(q) ||
        (entry.subfolderName || "").toLowerCase().includes(q) ||
        (entry.folderName || "").toLowerCase().includes(q)
      );
    });
  }, [files, searchQuery, platformFilter, subfolderFilter]);

  const totalBytes = useMemo(
    () => files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
    [files],
  );

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const target = pendingDelete;
      const result = await deleteDownloadedFileEntry(target);
      setFiles((prev) => prev.filter((item) => item.id !== target.id));
      toast({
        title: result.deletedFromDisk ? "File deleted" : "Removed from Downloads",
        description: result.message,
      });
      setPendingDelete(null);
    } catch {
      toast({
        title: "Delete failed",
        description: "Could not delete this file right now.",
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleRedownload = (entry: DownloadedFileEntry) => {
    const url = entry.historyRecord?.sourceUrl;
    if (!url) return;
    try {
      localStorage.setItem("shared_pending_url", url);
    } catch {
      /* ignore */
    }
    window.location.hash = "#/";
    window.dispatchEvent(new Event("hutaotik:open-shared-link"));
  };

  return (
    <div className="space-y-4" data-testid="downloads-page">
      {/* Header Card */}
      <section className="rounded-2xl border border-border bg-card/90 p-4 sm:p-5 backdrop-blur-md">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 font-syne text-xl font-bold tracking-tight text-foreground">
              <HardDrive className="h-5 w-5 text-primary" />
              <span>Downloads</span>
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Manage and delete files saved in{" "}
              <span className="font-semibold text-foreground">{baseFolder}</span>
              {files.length > 0 && (
                <span>
                  {" "}
                  · {files.length} {files.length === 1 ? "file" : "files"}
                  {totalBytes > 0 ? ` (${formatFileSize(totalBytes)})` : ""}
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {canOpenFolder && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openPcDownloadsFolder()}
                className="h-9 gap-1.5 rounded-xl text-xs"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Open Folder</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="downloads-refresh-btn"
              onClick={() => void refreshFiles()}
              disabled={loading}
              className="h-9 gap-1.5 rounded-xl text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {!nativeDeleteAvailable && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              In the browser version, deleting removes items from your Taotik Downloads list. On the
              Taotik Android APK or Windows PC app, deleting also removes the file directly from
              storage.
            </span>
          </div>
        )}

        {/* Search & Filters */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search downloaded files or subfolders…"
              aria-label="Search downloaded files"
              data-testid="downloads-search-input"
              className="h-9 rounded-xl pl-9 text-xs"
            />
          </div>
          {availablePlatforms.length > 0 && (
            <select
              aria-label="Filter by platform"
              data-testid="downloads-platform-filter"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
              className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground"
            >
              <option value="all">All Platforms</option>
              {availablePlatforms.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABELS[p] || p}
                </option>
              ))}
            </select>
          )}
          {availableSubfolders.length > 0 && (
            <select
              aria-label="Filter by subfolder"
              data-testid="downloads-subfolder-filter"
              value={subfolderFilter}
              onChange={(e) => setSubfolderFilter(e.target.value)}
              className="h-9 rounded-xl border border-border bg-background px-3 text-xs text-foreground"
            >
              <option value="all">All Folders</option>
              {availableSubfolders.map((sub) => (
                <option key={sub} value={sub}>
                  /{sub}
                </option>
              ))}
            </select>
          )}
        </div>
      </section>

      {/* File List */}
      <section className="space-y-2.5">
        {loading ? (
          <div className="rounded-2xl border border-border bg-card/70 p-8 text-center text-xs text-muted-foreground">
            Loading your downloads…
          </div>
        ) : filteredFiles.length === 0 ? (
          <div
            data-testid="downloads-empty-state"
            className="rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center"
          >
            <Download className="mx-auto h-8 w-8 text-muted-foreground/60" />
            <p className="mt-2.5 text-sm font-semibold text-foreground">
              {files.length === 0 ? "No downloads yet" : "No files match your filter"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {files.length === 0
                ? "Videos, audio, and photos you save with Taotik will appear here so you can manage or delete them anytime."
                : "Try clearing your search query or changing the platform/folder filter."}
            </p>
            {files.length === 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  window.location.hash = "#/";
                }}
                className="mt-4 h-9 rounded-xl text-xs font-semibold"
              >
                Go to Downloader
              </Button>
            )}
          </div>
        ) : (
          filteredFiles.map((entry) => (
            <article
              key={entry.id}
              data-testid={`download-item-${entry.id}`}
              className="flex items-start gap-3 rounded-2xl border border-border bg-card/85 p-3.5 transition-colors hover:border-primary/35"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-secondary/60">
                <FileTypeIcon filename={entry.filename} quality={entry.quality} />
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-foreground">{entry.title}</p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                  {entry.filename}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                  {entry.platform && (
                    <span className="rounded-md border border-border bg-secondary/70 px-1.5 py-0.5 font-semibold text-foreground">
                      {PLATFORM_LABELS[entry.platform] || entry.platform}
                    </span>
                  )}
                  {entry.quality && (
                    <span className="rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-semibold text-primary">
                      {entry.quality}
                    </span>
                  )}
                  {entry.subfolderName && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 font-semibold text-sky-300">
                      <FolderOpen className="h-2.5 w-2.5" />
                      <span>{entry.subfolderName}</span>
                    </span>
                  )}
                  {entry.sizeBytes ? (
                    <span className="text-muted-foreground">{formatFileSize(entry.sizeBytes)}</span>
                  ) : null}
                  <span className="text-muted-foreground">{formatDate(entry.modifiedAt)}</span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {entry.historyRecord?.sourceUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={`Re-download ${entry.title}`}
                    title="Re-download"
                    onClick={() => handleRedownload(entry)}
                    className="h-8 w-8 rounded-lg"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  data-testid={`delete-download-${entry.id}`}
                  aria-label={`Delete ${entry.title}`}
                  title="Delete file"
                  onClick={() => setPendingDelete(entry)}
                  className="h-8 w-8 rounded-lg border-destructive/30 text-destructive hover:bg-destructive/15 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </article>
          ))
        )}
      </section>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open && !deleting) setPendingDelete(null);
        }}
      >
        <DialogContent className="max-w-sm rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle>Delete this file?</DialogTitle>
            <DialogDescription>
              {nativeDeleteAvailable
                ? `This will permanently delete "${pendingDelete?.filename}" from your device and remove it from Taotik.`
                : `This will remove "${pendingDelete?.filename}" from your Taotik Downloads list.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setPendingDelete(null)}
              className="rounded-xl text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-download-btn"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="rounded-xl text-xs font-bold"
            >
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
