import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  File,
  FileArchive,
  FileText,
  Film,
  FolderCheck,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  LockKeyhole,
  Music,
  Package,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { apiUrl } from "@/lib/api-url";
import { saveBlobToDevice, WebAdGateCancelledError } from "@/lib/download-folder";
import {
  fetchBlobWithProgress,
  type DownloadProgressState,
} from "@/lib/download-progress";
import { DownloadProgressCard } from "@/components/download-progress-card";
import { MediaPreviewModal } from "@/components/custom-media-preview";
import { saveLocalHistoryRecord } from "@/lib/local-history";
import { createTimedCache } from "@/lib/fetch-cache";
import { notifyWebFetchComplete } from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";
import { isWebEdition } from "@/lib/web-edition";

export type TeraboxFileKind =
  | "apk"
  | "archive"
  | "video"
  | "image"
  | "audio"
  | "document"
  | "file";

export interface TeraboxFileItem {
  fsId: string;
  filename: string;
  extension: string;
  fileKind: TeraboxFileKind;
  sizeBytes: number;
  sizeLabel: string;
  thumbnail: string | null;
  mimeType: string;
}

export interface TeraboxShareInfo {
  id: string;
  shortUrl: string;
  title: string;
  totalFiles: number;
  totalSizeBytes: number;
  totalSizeLabel: string;
  canonicalUrl: string;
  files: TeraboxFileItem[];
}

interface Props {
  url: string;
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}

function isTeraboxShareInfo(value: unknown): value is TeraboxShareInfo {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === "string" &&
    typeof obj.title === "string" &&
    typeof obj.totalFiles === "number" &&
    Array.isArray(obj.files)
  );
}

function getFileKindVisual(kind: TeraboxFileKind, extension: string) {
  const extBadge = extension ? `.${extension.toUpperCase()}` : "FILE";
  switch (kind) {
    case "apk":
      return {
        Icon: Package,
        label: `Android App (${extBadge})`,
        iconClass: "text-emerald-500",
        bgClass: "bg-emerald-500/15 border-emerald-500/30",
      };
    case "archive":
      return {
        Icon: FileArchive,
        label: `Archive (${extBadge})`,
        iconClass: "text-amber-500",
        bgClass: "bg-amber-500/15 border-amber-500/30",
      };
    case "video":
      return {
        Icon: Film,
        label: `Video (${extBadge})`,
        iconClass: "text-sky-500",
        bgClass: "bg-sky-500/15 border-sky-500/30",
      };
    case "image":
      return {
        Icon: ImageIcon,
        label: `Image (${extBadge})`,
        iconClass: "text-pink-500",
        bgClass: "bg-pink-500/15 border-pink-500/30",
      };
    case "audio":
      return {
        Icon: Music,
        label: `Audio (${extBadge})`,
        iconClass: "text-purple-500",
        bgClass: "bg-purple-500/15 border-purple-500/30",
      };
    case "document":
      return {
        Icon: FileText,
        label: `Document (${extBadge})`,
        iconClass: "text-blue-500",
        bgClass: "bg-blue-500/15 border-blue-500/30",
      };
    default:
      return {
        Icon: File,
        label: `File (${extBadge})`,
        iconClass: "text-primary",
        bgClass: "bg-primary/15 border-primary/30",
      };
  }
}

const teraboxInfoCache = createTimedCache<TeraboxShareInfo>(240_000, 40);

export function TeraboxSection({ url, folderName, onOpenFolderPicker }: Props) {
  const [info, setInfo] = useState<TeraboxShareInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [passcodeState, setPasscodeState] = useState<{ url: string; code: string }>({
    url,
    code: "",
  });
  const [retryState, setRetryState] = useState<{ url: string; count: number }>({
    url,
    count: 0,
  });
  const [downloadingFsId, setDownloadingFsId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressState>({ percent: 0 });
  const [downloadSuccessInfo, setDownloadSuccessInfo] = useState<{
    filename: string;
    folder: string;
  } | null>(null);
  const [downloadError, setDownloadError] = useState<{
    message: string;
    openShareUrl?: string;
  } | null>(null);
  const [failedThumbs, setFailedThumbs] = useState<Record<string, boolean>>({});
  const [previewFile, setPreviewFile] = useState<TeraboxFileItem | null>(null);
  const { toast } = useToast();

  const activePasscode = passcodeState.url === url ? passcodeState.code : "";
  const retryCount = retryState.url === url ? retryState.count : 0;

  useEffect(() => {
    setPasscodeInput("");
    setRequiresPasscode(false);
    setFailedThumbs({});
  }, [url]);

  useEffect(() => {
    const cacheKey = `${url}::${activePasscode}`;
    if (retryCount === 0) {
      const cached = teraboxInfoCache.get(cacheKey);
      if (cached) {
        setInfo(cached);
        setError(null);
        setRequiresPasscode(false);
        setLoading(false);
        setDownloadSuccessInfo(null);
        return;
      }
    }

    const controller = new AbortController();
    setLoading(true);
    setInfo(null);
    setError(null);
    setDownloadSuccessInfo(null);
    setDownloadError(null);

    const params = new URLSearchParams({ url });
    if (activePasscode.trim()) {
      params.set("pwd", activePasscode.trim());
    }

    void fetch(apiUrl(`/api/terabox/info?${params.toString()}`), {
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.text();
        let data: unknown;
        try {
          data = JSON.parse(body);
        } catch {
          throw new Error(
            response.ok
              ? "The TeraBox service returned an invalid response."
              : `TeraBox request failed (HTTP ${response.status}).`,
          );
        }

        if (!response.ok) {
          const obj = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
          if (obj?.requiresPasscode === true) {
            setRequiresPasscode(true);
          }
          const message =
            typeof obj?.error === "string"
              ? obj.error
              : `TeraBox request failed (HTTP ${response.status}).`;
          throw new Error(message);
        }

        if (!isTeraboxShareInfo(data)) {
          throw new Error("The TeraBox service returned invalid file information.");
        }
        return data;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          teraboxInfoCache.set(cacheKey, data);
          setRequiresPasscode(false);
          notifyWebFetchComplete("TeraBox", data.title);
          setInfo(data);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not load this TeraBox link.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [url, activePasscode, retryCount]);

  const handlePasscodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = passcodeInput.trim();
    if (!trimmed) return;
    setPasscodeState({ url, code: trimmed });
    setRetryState((prev) => ({ url, count: prev.url === url ? prev.count + 1 : 1 }));
  };

  const downloadFile = async (file: TeraboxFileItem) => {
    const webMode = isWebEdition();
    if (!webMode && !folderName) {
      onOpenFolderPicker?.();
      return;
    }
    const targetFolder = folderName || "Browser Downloads";

    setDownloadingFsId(file.fsId);
    setDownloadProgress({ percent: 0, status: `Starting download of ${file.filename}…` });
    setDownloadSuccessInfo(null);
    setDownloadError(null);

    try {
      const params = new URLSearchParams({
        url,
        fsId: file.fsId,
      });
      if (activePasscode.trim()) {
        params.set("pwd", activePasscode.trim());
      }

      const response = await fetch(apiUrl(`/api/terabox/download?${params.toString()}`), {
        signal: AbortSignal.timeout(600_000),
      });

      if (!response.ok) {
        const body = await response.text();
        let message = `TeraBox download failed (HTTP ${response.status}).`;
        let openShareUrl: string | undefined;
        try {
          const parsed = JSON.parse(body) as {
            error?: string;
            requiresPasscode?: boolean;
            openShareUrl?: string;
          };
          if (parsed.requiresPasscode) setRequiresPasscode(true);
          if (typeof parsed.error === "string") message = parsed.error;
          if (typeof parsed.openShareUrl === "string" && /^https?:\/\//i.test(parsed.openShareUrl)) {
            openShareUrl = parsed.openShareUrl;
          }
        } catch {
          if (response.status >= 500) {
            message = "TeraBox downloads are temporarily unavailable. Please try again shortly.";
          }
        }
        setDownloadError({ message, openShareUrl: openShareUrl || info?.canonicalUrl || url });
        throw new Error(message);
      }

      const blob = await fetchBlobWithProgress(response, setDownloadProgress, {
        startPercent: 2,
        endPercent: 88,
        status: `Downloading ${file.filename}…`,
      });
      if (blob.size === 0) {
        throw new Error("TeraBox returned an empty file.");
      }
      const isTextLikeExt = ["txt", "md", "csv", "json", "html", "htm", "xml"].includes(
        file.extension.toLowerCase(),
      );
      if (
        blob.type.includes("text/html") ||
        (!isTextLikeExt && (blob.type.includes("application/json") || blob.type.includes("text/plain")))
      ) {
        const fallbackMsg =
          "TeraBox returned a web page instead of the file. Try refreshing the server TeraBox session or open the file directly in TeraBox.";
        setDownloadError({ message: fallbackMsg, openShareUrl: info?.canonicalUrl || url });
        throw new Error(fallbackMsg);
      }

      const typedBlob =
        !blob.type && file.mimeType
          ? new Blob([blob], { type: file.mimeType })
          : blob;

      await saveBlobToDevice(typedBlob, file.filename, targetFolder, setDownloadProgress, {
        startPercent: 88,
        endPercent: 100,
      });

      saveLocalHistoryRecord({
        title: file.filename,
        author: "TeraBox Share",
        authorUsername: file.sizeLabel,
        thumbnail: file.thumbnail,
        quality: file.extension ? `${file.extension.toUpperCase()} · ${file.sizeLabel}` : file.sizeLabel,
        sourceUrl: info?.canonicalUrl || url,
        downloadUrl: null,
        platform: "terabox",
      });

      setDownloadSuccessInfo({ filename: file.filename, folder: targetFolder });
      toast({
        title: "TeraBox Download Complete!",
        description: webMode
          ? `Downloaded ${file.filename} to your browser downloads.`
          : `Saved ${file.filename} inside ${targetFolder}`,
      });
    } catch (cause) {
      if (cause instanceof WebAdGateCancelledError) return;
      const msg =
        cause instanceof Error
          ? cause.message
          : `Could not download ${file.filename} from TeraBox.`;
      toast({
        title: "Download failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setDownloadingFsId(null);
      setDownloadProgress({ percent: 0 });
    }
  };

  if (loading) {
    return (
      <div className="bg-card rounded-2xl border border-border p-4 space-y-3">
        <div className="flex items-center gap-3">
          <Skeleton className="w-16 h-16 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500 shrink-0" />
          <span className="truncate">Loading TeraBox files (videos, APKs, ZIPs &amp; docs)…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="animate-error-shake bg-card rounded-2xl border border-destructive/30 p-4 space-y-3">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm">Could not load TeraBox link</p>
            <p className="text-sm text-muted-foreground mt-1 break-words">{error}</p>
          </div>
        </div>

        {requiresPasscode && (
          <form onSubmit={handlePasscodeSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <KeyRound className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="Enter 4-character extraction code"
                maxLength={16}
                className="pl-8 h-9 rounded-xl text-xs"
              />
            </div>
            <Button type="submit" size="sm" className="h-9 rounded-xl px-3 text-xs font-bold">
              Unlock
            </Button>
          </form>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setRetryState((prev) => ({ url, count: prev.url === url ? prev.count + 1 : 1 }))
          }
          className="w-full h-9 rounded-xl text-xs font-semibold gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Try again
        </Button>
      </div>
    );
  }

  if (!info) return null;

  return (
    <div className="animate-card-bounce-in bg-card rounded-2xl border border-border overflow-hidden shadow-sm">
      <div className="p-4 border-b border-border/60 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
            <HardDrive className="w-5 h-5 text-sky-500" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-sky-500 uppercase tracking-wide">
              TeraBox Cloud Share
            </p>
            <p className="text-sm font-semibold truncate">{info.title}</p>
            <p className="text-[11px] text-muted-foreground">
              {info.totalFiles} {info.totalFiles === 1 ? "file" : "files"} · {info.totalSizeLabel}
            </p>
          </div>
        </div>
      </div>

      {downloadingFsId && (
        <DownloadProgressCard
          title={
            isWebEdition()
              ? "Downloading TeraBox file…"
              : `Downloading TeraBox file to ${folderName}…`
          }
          progress={downloadProgress}
          className="px-4 pt-3"
        />
      )}

      {downloadSuccessInfo && !downloadingFsId && (
        <div className="px-4 pt-3 animate-success-pop">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3 flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
              <CheckCircle2 className="w-5 h-5 animate-pill-pop" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-emerald-400 leading-tight">
                TeraBox Download Complete!
              </p>
              <p className="text-[11px] text-foreground font-medium truncate mt-0.5">
                {downloadSuccessInfo.filename}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5 flex items-center gap-1">
                <FolderCheck className="w-3 h-3 text-emerald-400 shrink-0" />
                {isWebEdition() ? (
                  <span>Saved to your browser downloads</span>
                ) : (
                  <>Saved in device folder: <strong>{downloadSuccessInfo.folder}</strong></>
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {downloadError && !downloadingFsId && (
        <div className="px-4 pt-3">
          <div className="bg-destructive/10 border border-destructive/30 rounded-xl p-3 space-y-2">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-destructive leading-snug break-words">
                {downloadError.message}
              </p>
            </div>
            {downloadError.openShareUrl && (
              <a
                href={downloadError.openShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-500 hover:text-sky-400 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open file directly in TeraBox</span>
              </a>
            )}
          </div>
        </div>
      )}

      <div className="p-4 space-y-2.5">
        {!isWebEdition() && !folderName && (
          <Button
            type="button"
            onClick={onOpenFolderPicker}
            className="w-full max-w-full h-auto min-h-11 py-2.5 px-4 whitespace-normal text-center leading-snug font-bold text-xs sm:text-sm rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-500 hover:bg-amber-500/25 flex items-center justify-center gap-2"
          >
            <LockKeyhole className="w-4 h-4 shrink-0 text-amber-500 animate-pulse" />
            <span className="min-w-0">Select a download location to save TeraBox files</span>
          </Button>
        )}

        <div className="space-y-2">
          {info.files.map((file, index) => {
            const visual = getFileKindVisual(file.fileKind, file.extension);
            const FileIcon = visual.Icon;
            const isThisDownloading = downloadingFsId === file.fsId;
            const thumbOk = Boolean(file.thumbnail && !failedThumbs[file.fsId]);

            return (
              <div
                key={file.fsId}
                data-scroll-reveal=""
                style={{ "--stack-index": Math.min(index, 8) } as React.CSSProperties}
                className="animate-card-stack-in rounded-xl border border-border bg-secondary/20 p-3 flex items-center gap-3"
              >
                {thumbOk ? (
                  <button
                    type="button"
                    onClick={() => setPreviewFile(file)}
                    aria-label={`Preview ${file.filename}`}
                    className={`w-12 h-12 rounded-xl border shrink-0 overflow-hidden flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${visual.bgClass}`}
                  >
                    <img
                      src={file.thumbnail!}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedThumbs((prev) => ({ ...prev, [file.fsId]: true }))
                      }
                      className="w-full h-full object-cover transition-transform duration-150 hover:scale-105"
                    />
                  </button>
                ) : (
                  <div
                    className={`w-12 h-12 rounded-xl border shrink-0 overflow-hidden flex items-center justify-center ${visual.bgClass}`}
                  >
                    <FileIcon className={`w-6 h-6 ${visual.iconClass}`} />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold truncate">{file.filename}</p>
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-0.5 text-[11px] text-muted-foreground">
                    <span className={`font-semibold ${visual.iconClass}`}>{visual.label}</span>
                    <span>·</span>
                    <span>{file.sizeLabel}</span>
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  disabled={downloadingFsId !== null}
                  onClick={() => downloadFile(file)}
                  className="shrink-0 h-9 px-3 rounded-xl font-bold text-xs gap-1.5"
                >
                  {isThisDownloading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{downloadProgress.percent}%</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      <span>Save {file.extension ? `.${file.extension.toUpperCase()}` : "File"}</span>
                    </>
                  )}
                </Button>
              </div>
            );
          })}
        </div>

        {!isWebEdition() && folderName && (
          <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-1 min-w-0 px-2 pt-1">
            <FolderCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Saves original file (APKs, ZIPs, videos, docs) to Documents/{folderName}
            </span>
          </p>
        )}
      </div>

      {previewFile && previewFile.thumbnail && (
        <MediaPreviewModal
          open={Boolean(previewFile)}
          onOpenChange={(open) => !open && setPreviewFile(null)}
          kind="image"
          src={previewFile.thumbnail}
          title={previewFile.filename}
          subtitle={`${previewFile.sizeLabel}${previewFile.extension ? ` · .${previewFile.extension.toUpperCase()}` : ""}`}
        />
      )}
    </div>
  );
}
