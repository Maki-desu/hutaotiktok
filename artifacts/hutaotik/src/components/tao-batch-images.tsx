import { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  Images,
  Loader2,
  Package,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveBlobToDevice } from "@/lib/download-folder";
import { emitMascotReaction } from "@/lib/companion-quotes";
import {
  BATCH_IMAGE_FORMAT_OPTIONS,
  buildBatchOutputFilename,
  formatBytesCompact,
  type BatchImageFormat,
} from "@/lib/tao-studio-tools";
import { useToast } from "@/hooks/use-toast";

interface BatchItem {
  id: string;
  file: File;
  outputBlob: Blob | null;
  outputName: string | null;
  status: "pending" | "converting" | "done" | "error";
  error?: string;
}

interface Props {
  folderName: string | null;
  onOpenFolderPicker: () => void;
  embedded?: boolean;
}

function convertSingleImage(
  file: File,
  format: BatchImageFormat,
  quality: number,
  maxWidth: number,
): Promise<{ blob: Blob; filename: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        let w = img.naturalWidth;
        let h = img.naturalHeight;
        if (maxWidth > 0 && w > maxWidth) {
          h = Math.max(1, Math.round((h / w) * maxWidth));
          w = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        if (format === "jpeg") {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        const mime = format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Could not encode image."));
              return;
            }
            resolve({
              blob,
              filename: buildBatchOutputFilename(file.name, format),
            });
          },
          mime,
          format === "png" ? undefined : quality,
        );
      } catch (err) {
        reject(err instanceof Error ? err : new Error("Conversion error"));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image."));
    };
    img.src = url;
  });
}

export function TaoBatchImagesSection({ folderName, embedded = false }: Props) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<BatchItem[]>([]);
  const [format, setFormat] = useState<BatchImageFormat>("jpeg");
  const [quality, setQuality] = useState(82);
  const [maxWidth, setMaxWidth] = useState<number>(0); // 0 = keep original dimensions
  const [running, setRunning] = useState(false);
  const [zipping, setZipping] = useState(false);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList).filter(
      (f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name),
    );
    if (incoming.length === 0) {
      toast({ title: "No images found", description: "Select PNG, WebP, JPG, or GIF photos.", variant: "destructive" });
      return;
    }
    setItems((prev) => {
      const remainingSlots = Math.max(0, 20 - prev.length);
      const sliced = incoming.slice(0, remainingSlots);
      if (incoming.length > remainingSlots) {
        toast({ title: "Max 20 images per batch", description: `Added ${sliced.length} image(s).` });
      }
      return [
        ...prev,
        ...sliced.map((file, idx) => ({
          id: `${Date.now()}-${idx}-${file.name}`,
          file,
          outputBlob: null,
          outputName: null,
          status: "pending" as const,
        })),
      ];
    });
  };

  const handleConvertAll = async () => {
    if (items.length === 0) return;
    setRunning(true);
    let convertedCount = 0;

    for (const item of items) {
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, status: "converting", error: undefined } : it)),
      );
      try {
        const res = await convertSingleImage(item.file, format, quality / 100, maxWidth);
        convertedCount++;
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, status: "done", outputBlob: res.blob, outputName: res.filename }
              : it,
          ),
        );
      } catch (err) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? {
                  ...it,
                  status: "error",
                  error: err instanceof Error ? err.message : "Failed",
                }
              : it,
          ),
        );
      }
    }

    setRunning(false);
    if (convertedCount > 0) {
      emitMascotReaction("download_complete");
      toast({
        title: `Converted ${convertedCount} photo${convertedCount === 1 ? "" : "s"}!`,
        description: "Download individually or save all in one ZIP archive.",
      });
    }
  };

  const handleDownloadZip = async () => {
    const completed = items.filter((it) => it.status === "done" && it.outputBlob && it.outputName);
    if (completed.length === 0) return;
    setZipping(true);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const usedNames = new Map<string, number>();
      for (const item of completed) {
        const baseName = item.outputName!;
        const count = usedNames.get(baseName) ?? 0;
        usedNames.set(baseName, count + 1);
        const uniqueName =
          count === 0 ? baseName : baseName.replace(/(\.[^.]+)$/, `_${count}$1`);
        zip.file(uniqueName, item.outputBlob!);
      }
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const zipName = `hutaotik_batch_${completed.length}_${format}.zip`;
      await saveBlobToDevice(zipBlob, zipName, folderName || "HutaoTik Downloads");
      emitMascotReaction("download_complete");
      toast({ title: "Batch ZIP Saved!", description: `${zipName} (${formatBytesCompact(zipBlob.size)})` });
    } catch {
      toast({ title: "Could not build ZIP archive", variant: "destructive" });
    } finally {
      setZipping(false);
    }
  };

  const totalOrigBytes = items.reduce((acc, it) => acc + it.file.size, 0);
  const completedItems = items.filter((it) => it.status === "done" && it.outputBlob);
  const totalOutBytes = completedItems.reduce((acc, it) => acc + (it.outputBlob?.size ?? 0), 0);
  const savedPct =
    totalOrigBytes > 0 && completedItems.length === items.length && totalOutBytes < totalOrigBytes
      ? Math.round(((totalOrigBytes - totalOutBytes) / totalOrigBytes) * 100)
      : 0;

  return (
    <div
      className={
        embedded
          ? "space-y-5"
          : "bg-card rounded-3xl border border-border/75 p-4 sm:p-6 space-y-5 shadow-sm"
      }
    >
      {/* Flat Output Settings Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-border/60">
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Format</p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/45 p-1">
            {BATCH_IMAGE_FORMAT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`batch-format-${opt.id}`}
                onClick={() => setFormat(opt.id)}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  format === opt.id
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {opt.ext.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-muted-foreground">Quality</span>
            <span className="font-mono font-semibold text-foreground tabular-nums">
              {format === "png" ? "Lossless" : `${quality}%`}
            </span>
          </div>
          <input
            type="range"
            min={35}
            max={98}
            value={quality}
            disabled={format === "png"}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="w-full accent-primary cursor-pointer disabled:opacity-40"
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Max Width</p>
          <select
            value={maxWidth}
            onChange={(e) => setMaxWidth(Number(e.target.value))}
            className="w-full h-9 rounded-xl border border-border/70 bg-background/70 px-2.5 text-xs font-medium text-foreground"
          >
            <option value={0}>Keep Original</option>
            <option value={1920}>1920px (Full HD)</option>
            <option value={1280}>1280px (Web)</option>
            <option value={1080}>1080px (Social)</option>
            <option value={800}>800px (Compact)</option>
          </select>
        </div>
      </div>

      {/* Dropzone */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          addFiles(e.dataTransfer.files);
        }}
        className="w-full min-h-[180px] rounded-2xl border border-dashed border-primary/35 bg-primary/[0.04] hover:bg-primary/[0.08] hover:border-primary/60 transition-all px-6 py-9 text-center flex flex-col items-center justify-center gap-3 cursor-pointer"
      >
        <div className="w-12 h-12 rounded-2xl bg-primary/12 text-primary flex items-center justify-center">
          <Upload className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <p className="text-base font-bold text-foreground">
            {items.length > 0 ? `Add more photos (${items.length}/20)` : "Select up to 20 photos"}
          </p>
          <p className="text-xs text-muted-foreground">WebP, PNG, JPG, or GIF</p>
        </div>
      </button>

      {/* File List */}
      {items.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground tabular-nums">
              {items.length} photo{items.length === 1 ? "" : "s"} queued
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setItems([])}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </Button>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-border/50 rounded-xl border border-border/65 bg-background/40">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {item.status === "converting" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />
                  ) : item.status === "done" ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Images className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  )}
                  <span className="truncate font-medium text-foreground">{item.outputName || item.file.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                  <span className="text-[11px] text-muted-foreground">
                    {formatBytesCompact(item.file.size)}
                    {item.outputBlob ? ` → ${formatBytesCompact(item.outputBlob.size)}` : ""}
                  </span>
                  {item.status === "done" && item.outputBlob && item.outputName && (
                    <button
                      type="button"
                      onClick={() =>
                        void saveBlobToDevice(item.outputBlob!, item.outputName!, folderName || "HutaoTik Downloads")
                      }
                      aria-label={`Download ${item.outputName}`}
                      className="p-1 rounded-md text-primary hover:bg-primary/15 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {completedItems.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs">
              <span className="font-semibold text-emerald-300 tabular-nums">
                {completedItems.length}/{items.length} ready · {formatBytesCompact(totalOrigBytes)} →{" "}
                {formatBytesCompact(totalOutBytes)}
                {savedPct > 0 ? ` (−${savedPct}%)` : ""}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Button
              type="button"
              disabled={running}
              onClick={() => void handleConvertAll()}
              className="h-11 rounded-xl font-semibold text-sm gap-2 cursor-pointer"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Converting…</span>
                </>
              ) : (
                <>
                  <Images className="w-4 h-4" />
                  <span>Convert All ({items.length})</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={completedItems.length === 0 || zipping}
              onClick={() => void handleDownloadZip()}
              className="h-11 rounded-xl font-semibold text-sm gap-2 cursor-pointer"
            >
              {zipping ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Building ZIP…</span>
                </>
              ) : (
                <>
                  <Package className="w-4 h-4 text-primary" />
                  <span>Download ZIP ({completedItems.length})</span>
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
