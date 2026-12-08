import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eraser,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  Hash,
  ImagePlus,
  Info,
  Loader2,
  Music,
  RotateCcw,
  Share2,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CustomAudioPreview,
  CustomImagePreview,
  CustomVideoPreview,
} from "@/components/custom-media-preview";
import { useToast } from "@/hooks/use-toast";
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import { getStoredFolderName, saveBlobToDevice } from "@/lib/download-folder";
import {
  buildTaggedFilename,
  COMMON_AUDIO_GENRES,
  computeSha256Hex,
  EMPTY_AUDIO_TAGS,
  formatBytesReadable,
  formatDurationReadable,
  parseMetadataFromBytes,
  probeBrowserMediaMetadata,
  writeAudioTagsToBytes,
  type AudioTagFields,
  type CoverArtData,
  type ParsedMediaMetadata,
} from "@/lib/tao-metadata";

type ActiveViewMode = "viewer" | "tagger";

async function convertCoverImageFile(file: File): Promise<CoverArtData> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file.type === "image/jpeg" || file.type === "image/png") {
    return { mimeType: file.type, data: bytes };
  }
  // Convert WebP / GIF / AVIF cover art to JPEG for universal player compatibility
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read cover image."));
      el.src = url;
    });
    const maxDim = 1000;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return { mimeType: file.type || "image/jpeg", data: bytes };
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    if (!blob) return { mimeType: file.type || "image/jpeg", data: bytes };
    return { mimeType: "image/jpeg", data: new Uint8Array(await blob.arrayBuffer()) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function TaoMetadataSection({
  folderName,
}: {
  folderName?: string | null;
  onOpenFolderPicker?: () => void;
}) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<ParsedMediaMetadata | null>(null);
  const [sha256, setSha256] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [viewMode, setViewMode] = useState<ActiveViewMode>("viewer");

  // Editable audio tag state
  const [tagDraft, setTagDraft] = useState<AudioTagFields>({ ...EMPTY_AUDIO_TAGS });
  const [coverDraft, setCoverDraft] = useState<CoverArtData | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [taggedBlob, setTaggedBlob] = useState<Blob | null>(null);
  const [taggedFilename, setTaggedFilename] = useState<string | null>(null);
  const [savedInfo, setSavedInfo] = useState<{ filename: string; folder: string } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<{ source: string | null; cover: string | null }>({
    source: null,
    cover: null,
  });
  const { toast } = useToast();

  useEffect(() => {
    urlsRef.current = { source: sourcePreviewUrl, cover: coverPreviewUrl };
  }, [sourcePreviewUrl, coverPreviewUrl]);

  useEffect(() => {
    return () => {
      if (urlsRef.current.source) URL.revokeObjectURL(urlsRef.current.source);
      if (urlsRef.current.cover) URL.revokeObjectURL(urlsRef.current.cover);
    };
  }, []);

  const updateCoverPreview = (nextCover: CoverArtData | null) => {
    setCoverPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      if (!nextCover || nextCover.data.length === 0) return null;
      const copy = new Uint8Array(nextCover.data.byteLength);
      copy.set(nextCover.data);
      return URL.createObjectURL(new Blob([copy], { type: nextCover.mimeType }));
    });
  };

  const handleResetAll = () => {
    if (inspecting || isWriting) return;
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    setSelectedFile(null);
    setRawBytes(null);
    setSourcePreviewUrl(null);
    setMetadata(null);
    setSha256(null);
    setTagDraft({ ...EMPTY_AUDIO_TAGS });
    setCoverDraft(null);
    setCoverPreviewUrl(null);
    setTaggedBlob(null);
    setTaggedFilename(null);
    setSavedInfo(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (coverInputRef.current) coverInputRef.current.value = "";
  };

  const loadFileIntoInspector = async (file: File, keepViewMode = false) => {
    if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    setSelectedFile(file);
    setSourcePreviewUrl(URL.createObjectURL(file));
    setInspecting(true);
    setError(null);
    setSha256(null);
    setTaggedBlob(null);
    setTaggedFilename(null);
    setSavedInfo(null);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setRawBytes(bytes);

      const initial = parseMetadataFromBytes(bytes, {
        name: file.name,
        type: file.type,
        lastModified: file.lastModified,
      });
      const enriched = await probeBrowserMediaMetadata(file, initial);
      setMetadata(enriched);
      setTagDraft({ ...enriched.tags });
      setCoverDraft(enriched.coverArt);
      updateCoverPreview(enriched.coverArt);

      if (!keepViewMode) {
        setViewMode(enriched.taggableFormat ? "tagger" : "viewer");
      }

      // Compute SHA-256 asynchronously without blocking metadata display
      void computeSha256Hex(bytes).then((hash) => setSha256(hash));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read metadata from this file.");
    } finally {
      setInspecting(false);
    }
  };

  const { openMediaPicker } = useHutaoMediaPicker();

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    void loadFileIntoInspector(file, false);
  };

  const applyCoverArtFile = async (file: File) => {
    try {
      const converted = await convertCoverImageFile(file);
      setCoverDraft(converted);
      updateCoverPreview(converted);
      setTaggedBlob(null);
      setSavedInfo(null);
    } catch (err) {
      toast({
        title: "Invalid cover image",
        description: err instanceof Error ? err.message : "Choose a valid PNG, JPEG, or WebP image.",
        variant: "destructive",
      });
    }
  };

  const handleCoverArtChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await applyCoverArtFile(file);
    } finally {
      event.target.value = "";
    }
  };

  const handleOpenMediaPicker = async () => {
    const files = await openMediaPicker({
      accept:
        "audio/*,video/*,image/*,.mp3,.wav,.flac,.m4a,.ogg,.opus,.aac,.mp4,.mov,.webm,.mkv,.png,.jpg,.jpeg,.gif,.webp",
      multiple: false,
      title: "Select Media to Inspect or Tag",
      subtitle: "Audio, Video, or Image · Lossless editor for MP3, M4A, FLAC & WAV",
    });
    if (files[0]) void loadFileIntoInspector(files[0], false);
  };

  const handleOpenCoverPicker = async () => {
    const files = await openMediaPicker({
      accept: "image/png,image/jpeg,image/webp",
      multiple: false,
      title: "Select Cover Artwork",
      subtitle: "PNG, JPEG, or WebP",
    });
    if (files[0]) await applyCoverArtFile(files[0]);
  };

  const handleFieldChange = (field: keyof AudioTagFields, value: string) => {
    setTagDraft((prev) => ({ ...prev, [field]: value }));
    setTaggedBlob(null);
    setSavedInfo(null);
  };

  const handleRevertDraft = () => {
    if (!metadata) return;
    setTagDraft({ ...metadata.tags });
    setCoverDraft(metadata.coverArt);
    updateCoverPreview(metadata.coverArt);
    setTaggedBlob(null);
    setSavedInfo(null);
  };

  const handleStripTags = () => {
    setTagDraft({ ...EMPTY_AUDIO_TAGS });
    setCoverDraft(null);
    updateCoverPreview(null);
    setTaggedBlob(null);
    setSavedInfo(null);
  };

  const handleApplyAndSaveTags = async () => {
    if (!rawBytes || !metadata?.taggableFormat || !selectedFile) return;

    setIsWriting(true);
    setError(null);
    setSavedInfo(null);

    try {
      const updatedBytes = writeAudioTagsToBytes(
        rawBytes,
        metadata.taggableFormat,
        tagDraft,
        coverDraft,
      );
      const copy = new Uint8Array(updatedBytes.byteLength);
      copy.set(updatedBytes);
      const outBlob = new Blob([copy], { type: metadata.mimeType || "audio/mpeg" });
      const outName = buildTaggedFilename(selectedFile.name, tagDraft);

      // Re-parse immediately so Metadata Viewer reflects the newly written tags live
      const refreshed = parseMetadataFromBytes(updatedBytes, {
        name: outName,
        type: metadata.mimeType,
        lastModified: Date.now(),
      });
      setRawBytes(updatedBytes);
      setMetadata({
        ...refreshed,
        durationSec: refreshed.durationSec ?? metadata.durationSec,
      });
      setTaggedBlob(outBlob);
      setTaggedFilename(outName);
      void computeSha256Hex(updatedBytes).then((hash) => setSha256(hash));

      const targetFolder = folderName || getStoredFolderName() || "HutaoTik Downloads";
      await saveBlobToDevice(outBlob, outName, targetFolder);
      setSavedInfo({ filename: outName, folder: targetFolder });
      toast({
        title: "Audio Tags Updated!",
        description: `Saved ${outName} to Documents/${targetFolder}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not write audio tags.";
      setError(msg);
      toast({
        title: "Tag update failed",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setIsWriting(false);
    }
  };

  const handleShareTagged = async () => {
    if (!taggedBlob || !taggedFilename) return;
    try {
      const shareFile = new File([taggedBlob], taggedFilename, {
        type: taggedBlob.type || "audio/mpeg",
      });
      if (navigator.canShare?.({ files: [shareFile] })) {
        await navigator.share({ files: [shareFile], title: taggedFilename });
        return;
      }
      toast({
        title: "Share unavailable",
        description: "Your file is already saved to your Downloads folder.",
      });
    } catch {
      /* user dismissed share dialog */
    }
  };

  const handleCopyMetadataJson = async () => {
    if (!metadata) return;
    const payload = {
      fileName: metadata.fileName,
      format: metadata.formatLabel,
      mimeType: metadata.mimeType,
      sizeBytes: metadata.sizeBytes,
      duration: formatDurationReadable(metadata.durationSec),
      bitrateKbps: metadata.bitrateKbps ?? null,
      sampleRateHz: metadata.sampleRateHz ?? null,
      channels: metadata.channels ?? null,
      bitDepth: metadata.bitDepth ?? null,
      dimensions: metadata.width && metadata.height ? `${metadata.width}x${metadata.height}` : null,
      codec: metadata.codec ?? null,
      tagStandard: metadata.tagFormat ?? null,
      sha256: sha256 ?? null,
      tags: metadata.rawTags,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
      toast({ title: "Metadata copied as JSON" });
    } catch {
      toast({ title: "Could not copy to clipboard", variant: "destructive" });
    }
  };

  const technicalEntries = useMemo(
    () => metadata?.entries.filter((e) => e.group === "technical") ?? [],
    [metadata],
  );
  const tagEntries = useMemo(
    () => metadata?.entries.filter((e) => e.group === "tags") ?? [],
    [metadata],
  );
  const exifEntries = useMemo(
    () => metadata?.entries.filter((e) => e.group === "exif") ?? [],
    [metadata],
  );

  const CategoryIcon =
    metadata?.category === "audio"
      ? FileAudio
      : metadata?.category === "video"
        ? FileVideo
        : metadata?.category === "image"
          ? FileImage
          : FileText;

  return (
    <div
      data-testid="tao-metadata-section"
      className="bg-card rounded-2xl border border-border p-4 space-y-3.5 shadow-sm"
    >
      <input
        ref={fileInputRef}
        type="file"
        data-testid="tao-metadata-file-input"
        accept="audio/*,video/*,image/*,.mp3,.wav,.flac,.m4a,.ogg,.opus,.aac,.mp4,.mov,.webm,.mkv,.png,.jpg,.jpeg,.gif,.webp"
        onChange={handleFileChange}
        className="sr-only"
        disabled={inspecting || isWriting}
      />
      <input
        ref={coverInputRef}
        type="file"
        data-testid="tao-metadata-cover-input"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleCoverArtChange}
        className="sr-only"
        disabled={isWriting}
      />

      {!selectedFile ? (
        <button
          type="button"
          data-testid="tao-metadata-pick-btn"
          onClick={() => void handleOpenMediaPicker()}
          className="w-full rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/70 transition-all py-7 px-4 flex flex-col items-center justify-center text-center gap-2 cursor-pointer"
        >
          <div className="w-11 h-11 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-foreground">Tap to inspect or edit tags</p>
            <p className="text-xs text-muted-foreground">
              View metadata on any media · Lossless tag editor for MP3, M4A, FLAC &amp; WAV
            </p>
          </div>
        </button>
      ) : (
        <div className="space-y-3.5">
          {/* Source file summary card */}
          <div
            data-testid="tao-metadata-file-card"
            className="rounded-xl border border-border bg-background/60 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-8 h-8 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                  <CategoryIcon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-foreground truncate">
                    {metadata?.fileName ?? selectedFile.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {formatBytesReadable(metadata?.sizeBytes ?? selectedFile.size)}
                    </span>
                    {inspecting ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        Reading metadata…
                      </span>
                    ) : (
                      metadata && (
                        <>
                          <Badge
                            data-testid="tao-metadata-format-badge"
                            variant="outline"
                            className="border-primary/35 bg-primary/10 text-primary text-[10px] font-bold px-1.5 py-0"
                          >
                            {metadata.formatLabel}
                          </Badge>
                          {metadata.taggableFormat && (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/35 bg-emerald-500/10 text-emerald-400 text-[10px] font-semibold px-1.5 py-0"
                            >
                              Editable Tags
                            </Badge>
                          )}
                        </>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={inspecting || isWriting}
                  onClick={() => void handleOpenMediaPicker()}
                  className="h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  Change
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={inspecting || isWriting}
                  onClick={handleResetAll}
                  aria-label="Clear selected file"
                  className="h-7 w-7 rounded-lg text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {sourcePreviewUrl && metadata && (
              <div>
                {metadata.category === "audio" ? (
                  <CustomAudioPreview
                    src={sourcePreviewUrl}
                    title={metadata.fileName}
                    subtitle={metadata.formatLabel}
                  />
                ) : metadata.category === "video" ? (
                  <CustomVideoPreview
                    src={sourcePreviewUrl}
                    title={metadata.fileName}
                    subtitle={metadata.formatLabel}
                    compact
                    preload="metadata"
                    maxHeightClassName="max-h-40"
                    className="rounded-xl"
                  />
                ) : metadata.category === "image" ? (
                  <CustomImagePreview
                    src={sourcePreviewUrl}
                    alt={metadata.fileName}
                    title={metadata.fileName}
                    subtitle={metadata.formatLabel}
                    maxHeightClassName="max-h-40"
                  />
                ) : null}
              </div>
            )}
          </div>

          {/* Mode Toggle for Taggable Audio Files */}
          {metadata?.taggableFormat && (
            <div
              role="tablist"
              aria-label="TaoMetadata mode"
              className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-background/60 p-1"
            >
              <button
                type="button"
                role="tab"
                data-testid="tao-metadata-mode-tagger"
                aria-selected={viewMode === "tagger"}
                onClick={() => setViewMode("tagger")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === "tagger"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>Audio Tag Changer</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="tao-metadata-mode-viewer"
                aria-selected={viewMode === "viewer"}
                onClick={() => setViewMode("viewer")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors cursor-pointer ${
                  viewMode === "viewer"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Info className="w-3.5 h-3.5" />
                <span>Metadata Viewer</span>
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
              {error}
            </div>
          )}

          {/* ── AUDIO TAG CHANGER PANEL ──────────────────────────────────── */}
          {metadata?.taggableFormat && viewMode === "tagger" && (
            <div data-testid="tao-metadata-tagger-panel" className="space-y-3.5">
              {/* Cover Art Editor */}
              <div className="rounded-xl border border-border bg-background/55 p-3 flex items-center gap-3">
                <div className="h-16 w-16 shrink-0 rounded-xl border border-border bg-card overflow-hidden flex items-center justify-center">
                  {coverPreviewUrl ? (
                    <img
                      src={coverPreviewUrl}
                      alt="Album cover art"
                      data-testid="tao-metadata-cover-preview"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Music className="w-6 h-6 text-muted-foreground/60" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div>
                    <p className="text-xs font-bold text-foreground">Embedded Cover Art</p>
                    <p className="text-[11px] text-muted-foreground">
                      {coverDraft
                        ? `${coverDraft.mimeType.replace("image/", "").toUpperCase()} · ${formatBytesReadable(coverDraft.data.length)}`
                        : "No cover art embedded"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isWriting}
                      onClick={() => void handleOpenCoverPicker()}
                      className="h-7 rounded-lg px-2.5 text-[11px] font-semibold gap-1 cursor-pointer"
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-primary" />
                      <span>{coverDraft ? "Replace Cover" : "Add Cover"}</span>
                    </Button>
                    {coverDraft && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isWriting}
                        onClick={() => {
                          setCoverDraft(null);
                          updateCoverPreview(null);
                          setTaggedBlob(null);
                          setSavedInfo(null);
                        }}
                        className="h-7 rounded-lg px-2 text-[11px] text-muted-foreground hover:text-destructive gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Editable Tag Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">Title</span>
                  <Input
                    data-testid="tag-input-title"
                    value={tagDraft.title}
                    onChange={(e) => handleFieldChange("title", e.target.value)}
                    placeholder="Track title"
                    className="h-9 rounded-xl bg-background/70 text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">Artist</span>
                  <Input
                    data-testid="tag-input-artist"
                    value={tagDraft.artist}
                    onChange={(e) => handleFieldChange("artist", e.target.value)}
                    placeholder="Artist name"
                    className="h-9 rounded-xl bg-background/70 text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">Album</span>
                  <Input
                    data-testid="tag-input-album"
                    value={tagDraft.album}
                    onChange={(e) => handleFieldChange("album", e.target.value)}
                    placeholder="Album name"
                    className="h-9 rounded-xl bg-background/70 text-xs"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    Album Artist
                  </span>
                  <Input
                    data-testid="tag-input-album-artist"
                    value={tagDraft.albumArtist}
                    onChange={(e) => handleFieldChange("albumArtist", e.target.value)}
                    placeholder="Album artist"
                    className="h-9 rounded-xl bg-background/70 text-xs"
                  />
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">Year</span>
                    <Input
                      data-testid="tag-input-year"
                      value={tagDraft.year}
                      onChange={(e) => handleFieldChange("year", e.target.value)}
                      placeholder="2026"
                      maxLength={10}
                      className="h-9 rounded-xl bg-background/70 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">Track</span>
                    <Input
                      data-testid="tag-input-track"
                      value={tagDraft.track}
                      onChange={(e) => handleFieldChange("track", e.target.value)}
                      placeholder="1/10"
                      className="h-9 rounded-xl bg-background/70 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] font-semibold text-muted-foreground">BPM</span>
                    <Input
                      data-testid="tag-input-bpm"
                      value={tagDraft.bpm}
                      onChange={(e) => handleFieldChange("bpm", e.target.value)}
                      placeholder="120"
                      className="h-9 rounded-xl bg-background/70 text-xs font-mono"
                    />
                  </label>
                </div>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted-foreground">Genre</span>
                  <Input
                    data-testid="tag-input-genre"
                    list="taometadata-genres"
                    value={tagDraft.genre}
                    onChange={(e) => handleFieldChange("genre", e.target.value)}
                    placeholder="Pop, Anime, Lo-Fi…"
                    className="h-9 rounded-xl bg-background/70 text-xs"
                  />
                  <datalist id="taometadata-genres">
                    {COMMON_AUDIO_GENRES.map((g) => (
                      <option key={g} value={g} />
                    ))}
                  </datalist>
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">Composer</span>
                  <Input
                    data-testid="tag-input-composer"
                    value={tagDraft.composer}
                    onChange={(e) => handleFieldChange("composer", e.target.value)}
                    placeholder="Composer or producer"
                    className="h-9 rounded-xl bg-background/70 text-xs"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">Comment</span>
                  <Textarea
                    data-testid="tag-input-comment"
                    value={tagDraft.comment}
                    onChange={(e) => handleFieldChange("comment", e.target.value)}
                    placeholder="Optional notes or credits…"
                    rows={2}
                    className="min-h-[60px] rounded-xl bg-background/70 text-xs resize-none"
                  />
                </label>
              </div>

              {/* Utility actions */}
              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isWriting}
                  onClick={handleStripTags}
                  data-testid="tao-metadata-strip-btn"
                  className="h-8 rounded-lg px-2.5 text-[11px] text-muted-foreground hover:text-destructive gap-1.5 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Strip All Tags</span>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isWriting}
                  onClick={handleRevertDraft}
                  className="h-8 rounded-lg px-2.5 text-[11px] text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Changes</span>
                </Button>
              </div>

              {/* Save success banner */}
              {savedInfo && (
                <div
                  data-testid="tao-metadata-saved-banner"
                  className="animate-success-pop rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-emerald-400">Tags Saved Losslessly!</p>
                      <p className="text-[11px] text-foreground/90 truncate">
                        Documents/{savedInfo.folder}/{savedInfo.filename}
                      </p>
                    </div>
                  </div>
                  {taggedBlob && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleShareTagged()}
                      className="h-8 shrink-0 rounded-lg border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 text-xs gap-1 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </Button>
                  )}
                </div>
              )}

              {/* Primary Save CTA */}
              <Button
                type="button"
                data-testid="tao-metadata-save-btn"
                disabled={isWriting || inspecting}
                onClick={() => void handleApplyAndSaveTags()}
                className="w-full h-11 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm shadow-md shadow-primary/25 flex items-center justify-center gap-2 cursor-pointer"
              >
                {isWriting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Writing Tags…</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Save Tagged {metadata.taggableFormat.toUpperCase()}</span>
                  </>
                )}
              </Button>
            </div>
          )}

          {/* ── METADATA VIEWER PANEL ────────────────────────────────────── */}
          {metadata && (!metadata.taggableFormat || viewMode === "viewer") && (
            <div data-testid="tao-metadata-viewer-panel" className="space-y-3">
              {/* Header + Copy JSON */}
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Technical Metadata
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="tao-metadata-copy-json-btn"
                  onClick={() => void handleCopyMetadataJson()}
                  className="h-7 rounded-lg px-2.5 text-[11px] font-semibold gap-1.5 cursor-pointer"
                >
                  {copiedJson ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-primary" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {technicalEntries.map((entry) => (
                  <div
                    key={entry.key}
                    className="rounded-xl border border-border/75 bg-background/55 px-3 py-2 min-w-0"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {entry.label}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-foreground break-words">
                      {entry.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Embedded Tags */}
              {tagEntries.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                    Embedded Tags
                  </p>
                  <div className="rounded-xl border border-border/75 bg-background/55 divide-y divide-border/50">
                    {tagEntries.map((entry) => (
                      <div
                        key={entry.key}
                        className="flex items-start justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <span className="shrink-0 font-medium text-muted-foreground">
                          {entry.label}
                        </span>
                        <span className="text-right font-semibold text-foreground break-words min-w-0">
                          {entry.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Image EXIF */}
              {exifEntries.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                    Camera &amp; EXIF Data
                  </p>
                  <div className="rounded-xl border border-border/75 bg-background/55 divide-y divide-border/50">
                    {exifEntries.map((entry) => (
                      <div
                        key={entry.key}
                        className="flex items-start justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <span className="shrink-0 font-medium text-muted-foreground">
                          {entry.label}
                        </span>
                        <span className="text-right font-semibold text-foreground break-words min-w-0">
                          {entry.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Cover Art Preview in Viewer Mode */}
              {coverPreviewUrl && (
                <div className="rounded-xl border border-border/75 bg-background/55 p-3 flex items-center gap-3">
                  <img
                    src={coverPreviewUrl}
                    alt="Embedded cover art"
                    className="h-14 w-14 rounded-lg object-cover border border-border shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground">Embedded Cover Art</p>
                    <p className="text-[11px] text-muted-foreground">
                      {metadata.coverArt
                        ? `${metadata.coverArt.mimeType} · ${formatBytesReadable(metadata.coverArt.data.length)}`
                        : "Present"}
                    </p>
                  </div>
                </div>
              )}

              {tagEntries.length === 0 && exifEntries.length === 0 && (
                <div className="rounded-xl border border-border/60 bg-background/40 px-3 py-2.5 text-xs text-muted-foreground">
                  No embedded text tags or EXIF fields found in this file.
                  {metadata.taggableFormat
                    ? " Switch to Audio Tag Changer above to add Title, Artist, Album, and Cover Art."
                    : ""}
                </div>
              )}

              {/* SHA-256 Fingerprint */}
              {sha256 && (
                <div className="rounded-xl border border-border/70 bg-background/50 px-3 py-2 space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                    <Hash className="w-3 h-3 text-primary" />
                    <span>SHA-256 Checksum</span>
                  </p>
                  <p className="font-mono text-[10px] text-foreground/85 break-all select-all">
                    {sha256}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
