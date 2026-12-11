import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Loader2,
  Scissors,
  SlidersHorizontal,
  Subtitles,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiUrl } from "@/lib/api-url";
import { saveBlobToDevice } from "@/lib/download-folder";
import { useToast } from "@/hooks/use-toast";
import {
  buildCaptionAndHashtagsClipboardText,
  FILENAME_TEMPLATE_PRESETS,
  formatFilenameFromTemplate,
  formatSecondsAsTimestamp,
  generateCaptionSubtitleFile,
  loadFilenameTemplatePreference,
  saveFilenameTemplatePreference,
  validateClipTrimSelection,
  type ClipTrimSelection,
  type FilenameTemplateContext,
} from "@/lib/downloader-enhancements";

export interface DownloadOptionsBarProps {
  platform: "tiktok" | "youtube" | "facebook" | "twitter" | "pinterest" | "instagram" | "reddit" | "threads" | "spotify";
  title: string;
  creator?: string | null;
  thumbnailUrl?: string | null;
  sourceUrl?: string;
  mediaId?: string | null;
  durationSec?: number;
  qualityLabel?: string;
  extension?: string;
  /** Whether server-side clip trimming is supported for this item */
  allowTrim?: boolean;
  trim?: ClipTrimSelection;
  onTrimChange?: (next: ClipTrimSelection) => void;
  /** Whether to show YouTube/TikTok subtitle grabber (.srt / .vtt) */
  allowSubtitles?: boolean;
  folderName?: string | null;
}

export function DownloadOptionsBar({
  platform,
  title,
  creator,
  thumbnailUrl,
  sourceUrl,
  mediaId,
  durationSec,
  qualityLabel = "HD",
  extension = "mp4",
  allowTrim = false,
  trim,
  onTrimChange,
  allowSubtitles = false,
  folderName,
}: DownloadOptionsBarProps) {
  const { toast } = useToast();
  const [openPanel, setOpenPanel] = useState<"none" | "trim" | "filename" | "grabber">("none");

  // Filename template preference state (persisted in localStorage, strictly opt-in)
  const [fnPref, setFnPref] = useState(() => loadFilenameTemplatePreference());
  const [grabbingThumb, setGrabbingThumb] = useState(false);
  const [grabbingSub, setGrabbingSub] = useState<"srt" | "vtt" | null>(null);
  const [copiedCaption, setCopiedCaption] = useState(false);

  useEffect(() => {
    setFnPref(loadFilenameTemplatePreference());
  }, [openPanel]);

  const trimState: ClipTrimSelection = trim ?? { enabled: false, startInput: "", endInput: "" };
  const trimValidation = validateClipTrimSelection(trimState, durationSec);

  const previewCtx: FilenameTemplateContext = {
    title,
    creator,
    platform,
    quality: qualityLabel,
    id: mediaId,
  };
  const previewFilename = formatFilenameFromTemplate(fnPref.template, previewCtx, extension);

  const updateFilenamePref = (enabled: boolean, template: string) => {
    const saved = saveFilenameTemplatePreference(enabled, template);
    setFnPref(saved);
  };

  const handleDownloadThumbnail = async () => {
    if (!thumbnailUrl) {
      toast({ title: "No cover thumbnail available", variant: "destructive" });
      return;
    }
    setGrabbingThumb(true);
    try {
      const fetchTarget =
        thumbnailUrl.startsWith("/") || thumbnailUrl.startsWith("data:")
          ? thumbnailUrl
          : thumbnailUrl;
      let blob: Blob;
      try {
        const res = await fetch(fetchTarget);
        if (!res.ok) throw new Error("direct fetch failed");
        blob = await res.blob();
      } catch {
        const proxied = await fetch(
          apiUrl(`/api/proxy-download?url=${encodeURIComponent(thumbnailUrl)}&filename=${encodeURIComponent("thumbnail.jpg")}`),
        );
        if (!proxied.ok) throw new Error("Could not download cover thumbnail.");
        blob = await proxied.blob();
      }
      const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
      const fileName = fnPref.enabled
        ? formatFilenameFromTemplate(fnPref.template, { ...previewCtx, quality: "thumbnail" }, ext)
        : `${(title || "cover").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().slice(0, 60) || "cover"}_thumbnail.${ext}`;
      await saveBlobToDevice(blob, fileName, folderName || "HutaoTik Downloads");
      toast({ title: "HD Thumbnail Saved", description: fileName });
    } catch (err) {
      toast({
        title: "Thumbnail download failed",
        description: err instanceof Error ? err.message : "Could not save cover image.",
        variant: "destructive",
      });
    } finally {
      setGrabbingThumb(false);
    }
  };

  const handleCopyCaption = async () => {
    const { fullText, hashtags } = buildCaptionAndHashtagsClipboardText(title, creator);
    if (!fullText) {
      toast({ title: "No caption text available", variant: "destructive" });
      return;
    }
    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 1800);
      toast({
        title: "Caption & hashtags copied",
        description:
          hashtags.length > 0
            ? `Copied caption with ${hashtags.length} hashtag${hashtags.length === 1 ? "" : "s"}.`
            : "Copied original video caption to clipboard.",
      });
    } catch {
      toast({ title: "Could not copy to clipboard", variant: "destructive" });
    }
  };

  const handleDownloadSubtitle = async (format: "srt" | "vtt") => {
    setGrabbingSub(format);
    try {
      let content = "";
      let fileName = `${(title || "subtitles").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").trim().slice(0, 60) || "subtitles"}.${format}`;

      if (platform === "youtube" && sourceUrl) {
        const res = await fetch(
          apiUrl(
            `/api/youtube/subtitles?url=${encodeURIComponent(sourceUrl)}&format=${format}&title=${encodeURIComponent(title || "YouTube")}`,
          ),
        );
        if (res.ok) {
          content = await res.text();
        } else {
          // Graceful fallback: export video title/caption cue if video has no closed captions
          content = generateCaptionSubtitleFile(title, durationSec || 15, format);
          toast({
            title: "No YouTube closed captions found",
            description: `Exported caption track as .${format} instead.`,
          });
        }
      } else {
        // TikTok / social caption cue export
        content = generateCaptionSubtitleFile(title, durationSec || 15, format);
      }

      if (fnPref.enabled) {
        fileName = formatFilenameFromTemplate(fnPref.template, { ...previewCtx, quality: "sub" }, format);
      }

      const blob = new Blob([content], {
        type: format === "vtt" ? "text/vtt;charset=utf-8" : "application/x-subrip;charset=utf-8",
      });
      await saveBlobToDevice(blob, fileName, folderName || "HutaoTik Downloads");
      toast({ title: `Subtitles (.${format.toUpperCase()}) Saved`, description: fileName });
    } catch (err) {
      toast({
        title: "Subtitle export failed",
        description: err instanceof Error ? err.message : "Could not export subtitles.",
        variant: "destructive",
      });
    } finally {
      setGrabbingSub(null);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Opt-In Action Row — never forced on the user */}
      <div className="flex flex-wrap items-center gap-1.5">
        {allowTrim && onTrimChange && (
          <Button
            type="button"
            variant={trimValidation.active || openPanel === "trim" ? "default" : "outline"}
            size="sm"
            data-testid={`btn-trim-before-download-${platform}`}
            onClick={() => setOpenPanel((p) => (p === "trim" ? "none" : "trim"))}
            className="h-8 rounded-lg px-2.5 text-[11px] font-semibold gap-1.5 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>
              {trimValidation.active
                ? `Trim: ${formatSecondsAsTimestamp(trimValidation.startSec ?? 0)}–${trimValidation.endSec !== null ? formatSecondsAsTimestamp(trimValidation.endSec) : "end"}`
                : "Trim before download"}
            </span>
          </Button>
        )}

        <Button
          type="button"
          variant={fnPref.enabled || openPanel === "filename" ? "default" : "outline"}
          size="sm"
          data-testid={`btn-filename-template-${platform}`}
          onClick={() => setOpenPanel((p) => (p === "filename" ? "none" : "filename"))}
          className="h-8 rounded-lg px-2.5 text-[11px] font-semibold gap-1.5 cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{fnPref.enabled ? "Custom filename · On" : "Custom filename"}</span>
        </Button>

        <Button
          type="button"
          variant={openPanel === "grabber" ? "default" : "outline"}
          size="sm"
          data-testid={`btn-grabber-${platform}`}
          onClick={() => setOpenPanel((p) => (p === "grabber" ? "none" : "grabber"))}
          className="h-8 rounded-lg px-2.5 text-[11px] font-semibold gap-1.5 cursor-pointer"
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>{allowSubtitles ? "Thumbnail / Subs / Caption" : "Thumbnail & Caption"}</span>
        </Button>
      </div>

      {/* Panel 1: Optional Trim Before Download */}
      {openPanel === "trim" && allowTrim && onTrimChange && (
        <div
          data-testid={`trim-panel-${platform}`}
          className="rounded-xl border border-primary/30 bg-secondary/40 p-3 space-y-2.5 animate-card-bounce-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scissors className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs font-bold text-foreground">Trim Clip Before Download</span>
              {durationSec && durationSec > 0 ? (
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  (Full: {formatSecondsAsTimestamp(durationSec)})
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setOpenPanel("none")}
              aria-label="Close trim options"
              className="p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Start (mm:ss)
              </label>
              <Input
                data-testid={`trim-start-${platform}`}
                value={trimState.startInput}
                onChange={(e) =>
                  onTrimChange({
                    ...trimState,
                    enabled: true,
                    startInput: e.target.value,
                  })
                }
                placeholder="0:05"
                className="h-8 text-xs bg-background border-border tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                End (mm:ss)
              </label>
              <Input
                data-testid={`trim-end-${platform}`}
                value={trimState.endInput}
                onChange={(e) =>
                  onTrimChange({
                    ...trimState,
                    enabled: true,
                    endInput: e.target.value,
                  })
                }
                placeholder={durationSec ? formatSecondsAsTimestamp(Math.min(durationSec, 20)) : "0:20"}
                className="h-8 text-xs bg-background border-border tabular-nums"
              />
            </div>
          </div>

          {trimValidation.error ? (
            <p className="text-[11px] font-medium text-destructive">{trimValidation.error}</p>
          ) : (
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>Leave blank or clear to download the full clip.</span>
              {(trimState.startInput || trimState.endInput) && (
                <button
                  type="button"
                  onClick={() => onTrimChange({ enabled: false, startInput: "", endInput: "" })}
                  className="text-primary font-semibold hover:underline cursor-pointer"
                >
                  Clear trim
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Panel 2: Optional Custom Filename Template */}
      {openPanel === "filename" && (
        <div
          data-testid={`filename-panel-${platform}`}
          className="rounded-xl border border-primary/30 bg-secondary/40 p-3 space-y-2.5 animate-card-bounce-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs font-bold text-foreground">Custom Filename Template</span>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                checked={fnPref.enabled}
                onCheckedChange={(checked) => updateFilenamePref(checked, fnPref.template)}
                aria-label="Enable custom filename template"
              />
              <button
                type="button"
                onClick={() => setOpenPanel("none")}
                aria-label="Close filename template options"
                className="p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {FILENAME_TEMPLATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateFilenamePref(true, preset.template)}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  fnPref.enabled && fnPref.template === preset.template
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border/70 bg-background/70 text-muted-foreground hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <Input
            data-testid={`filename-template-input-${platform}`}
            value={fnPref.template}
            onChange={(e) => updateFilenamePref(true, e.target.value)}
            placeholder="{creator} - {title}"
            className="h-8 text-xs font-mono bg-background border-border"
          />

          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
            <span>Tokens: {"{creator} {title} {platform} {date} {quality} {id}"}</span>
          </div>
          <p className="text-[11px] text-foreground/85 truncate bg-background/60 rounded-lg px-2.5 py-1.5 border border-border/60">
            <span className="text-muted-foreground mr-1.5">Preview:</span>
            <span className="font-mono font-semibold">{previewFilename}</span>
          </p>
        </div>
      )}

      {/* Panel 3: One-Tap Thumbnail, Subtitles (.srt / .vtt), & Caption Grabber */}
      {openPanel === "grabber" && (
        <div
          data-testid={`grabber-panel-${platform}`}
          className="rounded-xl border border-primary/30 bg-secondary/40 p-3 space-y-2.5 animate-card-bounce-in"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">
              Thumbnail, Subtitles &amp; Caption Grabber
            </span>
            <button
              type="button"
              onClick={() => setOpenPanel("none")}
              aria-label="Close grabber panel"
              className="p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {thumbnailUrl && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={grabbingThumb}
                onClick={() => void handleDownloadThumbnail()}
                className="h-9 justify-start gap-2 rounded-lg text-xs font-semibold cursor-pointer"
              >
                {grabbingThumb ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-primary" />
                )}
                <span>Download HD Cover</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleCopyCaption()}
              className="h-9 justify-start gap-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              {copiedCaption ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-primary" />
              )}
              <span>Copy Caption &amp; Hashtags</span>
            </Button>

            {allowSubtitles && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={grabbingSub !== null}
                  onClick={() => void handleDownloadSubtitle("srt")}
                  className="h-9 justify-start gap-2 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  {grabbingSub === "srt" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  ) : (
                    <Subtitles className="w-3.5 h-3.5 text-primary" />
                  )}
                  <span>Download Subtitles (.SRT)</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={grabbingSub !== null}
                  onClick={() => void handleDownloadSubtitle("vtt")}
                  className="h-9 justify-start gap-2 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  {grabbingSub === "vtt" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-primary" />
                  )}
                  <span>Download Subtitles (.VTT)</span>
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
