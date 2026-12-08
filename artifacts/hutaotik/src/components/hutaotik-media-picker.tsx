import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import {
  Check,
  Clock,
  Film,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Music,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  browseWebDirectoryMedia,
  clearMediaVault,
  formatMediaDuration,
  formatMediaSize,
  getNativeMediaBridge,
  hasNativeMediaGallery,
  inferMediaKind,
  listNativeDeviceMedia,
  loadNativeThumbnailDataUrl,
  loadRecentMediaVault,
  matchesAcceptFilter,
  materializeNativeMediaFile,
  parseAcceptedMediaKinds,
  rememberMediaFilesInVault,
  removeMediaFromVault,
  supportsWebDirectoryBrowser,
  type HutaoMediaItem,
  type HutaoMediaKind,
} from "@/lib/media-library";

export interface HutaoMediaPickerOptions {
  accept?: string;
  multiple?: boolean;
  maxCount?: number;
  title?: string;
  subtitle?: string;
}

interface HutaoMediaPickerContextValue {
  openMediaPicker: (options?: HutaoMediaPickerOptions) => Promise<File[]>;
}

const HutaoMediaPickerContext = createContext<HutaoMediaPickerContextValue | null>(null);

export function useHutaoMediaPicker(): HutaoMediaPickerContextValue {
  const ctx = useContext(HutaoMediaPickerContext);
  if (ctx) return ctx;
  return {
    openMediaPicker: async () => [],
  };
}

type PickerSourceTab = "gallery" | "recent" | "folder";

function MediaGridTile({
  item,
  selectedOrder,
  multiple,
  onToggle,
  onDeleteVaultItem,
}: {
  item: HutaoMediaItem;
  selectedOrder: number;
  multiple: boolean;
  onToggle: (item: HutaoMediaItem) => void;
  onDeleteVaultItem?: (id: string) => void;
}) {
  const [nativeThumb, setNativeThumb] = useState<string | null>(item.thumbnailUrl ?? null);
  const selected = selectedOrder > 0;

  useEffect(() => {
    if (item.thumbnailUrl) {
      setNativeThumb(item.thumbnailUrl);
      return;
    }
    if (item.source === "android-gallery" && item.nativeUri && item.kind !== "audio") {
      let cancelled = false;
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        const loaded = loadNativeThumbnailDataUrl(item.nativeUri!, 220);
        if (!cancelled && loaded) setNativeThumb(loaded);
      }, 15);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }
    return undefined;
  }, [item.kind, item.nativeUri, item.source, item.thumbnailUrl]);

  const durationText = formatMediaDuration(item.durationMs);

  return (
    <div className="group relative">
      <button
        type="button"
        data-testid={`media-picker-tile-${item.kind}`}
        aria-pressed={selected}
        onClick={() => onToggle(item)}
        className={`relative block w-full aspect-square overflow-hidden rounded-xl border-2 bg-background/80 text-left transition-transform duration-150 active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          selected
            ? "border-primary ring-2 ring-primary/35"
            : "border-border/70 hover:border-primary/50"
        }`}
      >
        {nativeThumb ? (
          <img
            src={nativeThumb}
            alt={item.name}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-card via-background to-primary/10 px-2 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary">
              {item.kind === "audio" ? (
                <Music className="h-4 w-4" />
              ) : item.kind === "video" ? (
                <Film className="h-4 w-4" />
              ) : (
                <ImageIcon className="h-4 w-4" />
              )}
            </span>
            <span className="line-clamp-2 break-all text-[10px] font-medium leading-tight text-foreground/85">
              {item.name}
            </span>
          </div>
        )}

        {/* Measured bottom scrim for legibility */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/85 via-black/45 to-transparent"
        />

        {/* Selection indicator */}
        <span
          aria-hidden="true"
          className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold tabular-nums transition-colors ${
            selected
              ? "border-primary bg-primary text-primary-foreground shadow"
              : "border-white/50 bg-black/45 text-transparent"
          }`}
        >
          {selected ? (multiple ? selectedOrder : <Check className="h-3.5 w-3.5" />) : null}
        </span>

        {/* Video duration / kind cue */}
        {item.kind === "video" && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white backdrop-blur-sm">
            <Film className="h-2.5 w-2.5 text-primary" />
            {durationText || "Video"}
          </span>
        )}

        {item.kind === "audio" && (
          <span className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white backdrop-blur-sm">
            <Music className="h-2.5 w-2.5 text-primary" />
            {durationText || "Audio"}
          </span>
        )}

        {/* Clean filename + size footer */}
        <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 min-w-0">
          <p className="truncate text-[10.5px] font-semibold leading-tight text-white">
            {item.name}
          </p>
          <p className="truncate text-[9.5px] tabular-nums text-white/75">
            {formatMediaSize(item.size)}
          </p>
        </div>
      </button>

      {onDeleteVaultItem && item.source === "recent-vault" && (
        <button
          type="button"
          aria-label={`Remove ${item.name} from HutaoTik recent media`}
          onClick={(e) => {
            e.stopPropagation();
            onDeleteVaultItem(item.id);
          }}
          className="absolute bottom-1.5 right-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-md bg-black/75 text-white/85 opacity-0 transition-opacity hover:bg-destructive hover:text-destructive-foreground group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

export function HutaoMediaPickerProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<HutaoMediaPickerOptions>({});
  const resolverRef = useRef<((files: File[]) => void) | null>(null);
  const systemInputRef = useRef<HTMLInputElement | null>(null);

  const isNativeGalleryAvailable = useMemo(() => hasNativeMediaGallery(), []);
  const canBrowseWebFolder = useMemo(() => supportsWebDirectoryBrowser(), []);

  const [sourceTab, setSourceTab] = useState<PickerSourceTab>(() =>
    isNativeGalleryAvailable ? "gallery" : "recent",
  );
  const [kindFilter, setKindFilter] = useState<"all" | HutaoMediaKind>("all");
  const [albumFilter, setAlbumFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [materializing, setMaterializing] = useState(false);
  const [permissionNeeded, setPermissionNeeded] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [galleryItems, setGalleryItems] = useState<HutaoMediaItem[]>([]);
  const [galleryAlbums, setGalleryAlbums] = useState<string[]>([]);
  const [recentItems, setRecentItems] = useState<HutaoMediaItem[]>([]);
  const [folderItems, setFolderItems] = useState<HutaoMediaItem[]>([]);
  const [folderName, setFolderName] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const allowedKinds = useMemo(
    () => parseAcceptedMediaKinds(options.accept),
    [options.accept],
  );
  const multiple = Boolean(options.multiple);
  const maxCount = options.maxCount ?? (multiple ? 10 : 1);

  const finishPicker = useCallback((files: File[]) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOpen(false);
    setSelectedIds([]);
    setMaterializing(false);
    if (files.length > 0) {
      void rememberMediaFilesInVault(files);
    }
    resolve?.(files);
  }, []);

  const refreshRecent = useCallback(async () => {
    const items = await loadRecentMediaVault();
    setRecentItems(items);
  }, []);

  const refreshNativeGallery = useCallback(
    (nextKind: "all" | HutaoMediaKind = kindFilter, nextAlbum = albumFilter) => {
      if (!hasNativeMediaGallery()) return;
      setLoading(true);
      try {
        const result = listNativeDeviceMedia(nextKind, nextAlbum, 120, 0);
        setPermissionNeeded(!result.permissionGranted);
        setGalleryItems(result.items);
        setGalleryAlbums(result.albums);
      } finally {
        setLoading(false);
      }
    },
    [albumFilter, kindFilter],
  );

  const openMediaPicker = useCallback(
    (nextOptions: HutaoMediaPickerOptions = {}): Promise<File[]> => {
      // Cancel any previous pending picker cleanly
      if (resolverRef.current) {
        resolverRef.current([]);
        resolverRef.current = null;
      }

      const nextAllowed = parseAcceptedMediaKinds(nextOptions.accept);
      const initialKind: "all" | HutaoMediaKind =
        nextAllowed.size === 1 ? Array.from(nextAllowed)[0] : "all";

      setOptions(nextOptions);
      setKindFilter(initialKind);
      setAlbumFilter("");
      setSearchQuery("");
      setSelectedIds([]);
      setDragActive(false);

      const hasNative = hasNativeMediaGallery();
      setSourceTab(hasNative ? "gallery" : "recent");
      setOpen(true);

      void loadRecentMediaVault().then(setRecentItems);
      if (hasNative) {
        const result = listNativeDeviceMedia(initialKind, "", 120, 0);
        setPermissionNeeded(!result.permissionGranted);
        setGalleryItems(result.items);
        setGalleryAlbums(result.albums);
      }

      return new Promise<File[]>((resolve) => {
        resolverRef.current = resolve;
      });
    },
    [],
  );

  // Clean up object URLs from web folder browsing on close/unmount
  useEffect(() => {
    return () => {
      for (const item of folderItems) {
        if (item.thumbnailUrl?.startsWith("blob:")) {
          URL.revokeObjectURL(item.thumbnailUrl);
        }
      }
    };
  }, [folderItems]);

  const activeRawItems =
    sourceTab === "gallery"
      ? galleryItems
      : sourceTab === "folder"
        ? folderItems
        : recentItems;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeRawItems.filter((item) => {
      if (!matchesAcceptFilter(item, options.accept)) return false;
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      if (albumFilter && item.album !== albumFilter) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.album.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeRawItems, albumFilter, kindFilter, options.accept, searchQuery]);

  const itemById = useMemo(() => {
    const map = new Map<string, HutaoMediaItem>();
    for (const item of [...galleryItems, ...recentItems, ...folderItems]) {
      map.set(item.id, item);
    }
    return map;
  }, [folderItems, galleryItems, recentItems]);

  const selectedItems = useMemo(
    () =>
      selectedIds
        .map((id) => itemById.get(id))
        .filter((item): item is HutaoMediaItem => Boolean(item)),
    [itemById, selectedIds],
  );

  const selectedTotalBytes = useMemo(
    () => selectedItems.reduce((sum, item) => sum + (item.size || 0), 0),
    [selectedItems],
  );

  const handleToggleItem = useCallback(
    (item: HutaoMediaItem) => {
      setSelectedIds((prev) => {
        if (prev.includes(item.id)) {
          return prev.filter((id) => id !== item.id);
        }
        if (!multiple) {
          return [item.id];
        }
        if (prev.length >= maxCount) {
          return [...prev.slice(1), item.id];
        }
        return [...prev, item.id];
      });
    },
    [maxCount, multiple],
  );

  const handleConfirmSelection = useCallback(() => {
    if (selectedItems.length === 0) return;
    setMaterializing(true);
    window.setTimeout(() => {
      const files: File[] = [];
      for (const item of selectedItems) {
        const file = materializeNativeMediaFile(item);
        if (file) files.push(file);
      }
      finishPicker(files);
    }, 10);
  }, [finishPicker, selectedItems]);

  const acceptIncomingRawFiles = useCallback(
    (rawFiles: FileList | File[] | null) => {
      if (!rawFiles) return;
      const list = Array.from(rawFiles).filter((file) =>
        matchesAcceptFilter(
          {
            name: file.name,
            mimeType: file.type,
            kind: inferMediaKind(file.type, file.name),
          },
          options.accept,
        ),
      );
      if (list.length === 0) return;
      const capped = multiple ? list.slice(0, maxCount) : list.slice(0, 1);
      finishPicker(capped);
    },
    [finishPicker, maxCount, multiple, options.accept],
  );

  const handleDrop = useCallback(
    (e: ReactDragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragActive(false);
      acceptIncomingRawFiles(e.dataTransfer.files);
    },
    [acceptIncomingRawFiles],
  );

  const handlePaste = useCallback(
    (e: ReactClipboardEvent<HTMLDivElement>) => {
      if (!e.clipboardData?.files?.length) return;
      e.preventDefault();
      acceptIncomingRawFiles(e.clipboardData.files);
    },
    [acceptIncomingRawFiles],
  );

  const handleBrowseWebFolder = useCallback(async () => {
    setLoading(true);
    try {
      const result = await browseWebDirectoryMedia(options.accept, 100);
      if (result) {
        setFolderName(result.folderName);
        setFolderItems(result.items);
        setSourceTab("folder");
        setAlbumFilter("");
      }
    } finally {
      setLoading(false);
    }
  }, [options.accept]);

  const handleRequestGalleryPermission = useCallback(() => {
    const bridge = getNativeMediaBridge();
    bridge?.requestMediaGalleryAccess?.();
    window.setTimeout(() => {
      refreshNativeGallery(kindFilter, albumFilter);
    }, 650);
  }, [albumFilter, kindFilter, refreshNativeGallery]);

  const handleDeleteVaultItem = useCallback(async (id: string) => {
    await removeMediaFromVault(id);
    setSelectedIds((prev) => prev.filter((item) => item !== id));
    await refreshRecent();
  }, [refreshRecent]);

  const handleClearVault = useCallback(async () => {
    await clearMediaVault();
    setSelectedIds([]);
    await refreshRecent();
  }, [refreshRecent]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        finishPicker([]);
      }
    },
    [finishPicker],
  );

  const kindButtons = useMemo(() => {
    const list: Array<{ id: "all" | HutaoMediaKind; label: string }> = [];
    if (allowedKinds.size > 1) {
      list.push({ id: "all", label: "All" });
    }
    if (allowedKinds.has("image")) list.push({ id: "image", label: "Photos" });
    if (allowedKinds.has("video")) list.push({ id: "video", label: "Videos" });
    if (allowedKinds.has("audio")) list.push({ id: "audio", label: "Audio" });
    return list;
  }, [allowedKinds]);

  const contextValue = useMemo(
    () => ({ openMediaPicker }),
    [openMediaPicker],
  );

  return (
    <HutaoMediaPickerContext.Provider value={contextValue}>
      {children}

      <input
        ref={systemInputRef}
        type="file"
        accept={options.accept || "*/*"}
        multiple={multiple}
        className="sr-only"
        onChange={(e) => {
          acceptIncomingRawFiles(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          data-testid="hutaotik-media-picker-modal"
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onPaste={handlePaste}
          className="flex max-h-[88dvh] w-[calc(100vw-1rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-3xl border border-border/85 bg-card p-0 shadow-2xl"
        >
          {/* Header */}
          <DialogHeader className="flex-row items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5 text-left sm:px-5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <DialogTitle className="truncate text-base font-bold tracking-tight text-foreground">
                {options.title || "HutaoTik Media Picker"}
              </DialogTitle>
              <DialogDescription className="truncate text-xs text-muted-foreground">
                {options.subtitle ||
                  (multiple
                    ? `Select up to ${maxCount} items · Tap thumbnails or drop files here`
                    : "Choose from gallery, recent HutaoTik media, or browse files")}
              </DialogDescription>
            </div>
            <button
              type="button"
              aria-label="Close media picker"
              onClick={() => finishPicker([])}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background/70 text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>

          {/* Source Switcher + Filter Toolbar */}
          <div className="space-y-2.5 border-b border-border/70 bg-background/40 px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Source Segmented Control */}
              <div
                role="tablist"
                aria-label="Media source"
                className="inline-flex items-center gap-1 rounded-xl border border-border/70 bg-background/80 p-1"
              >
                {isNativeGalleryAvailable && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceTab === "gallery"}
                    onClick={() => {
                      setSourceTab("gallery");
                      refreshNativeGallery(kindFilter, albumFilter);
                    }}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      sourceTab === "gallery"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>Gallery</span>
                  </button>
                )}

                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceTab === "recent"}
                  data-testid="media-picker-tab-recent"
                  onClick={() => {
                    setSourceTab("recent");
                    setAlbumFilter("");
                    void refreshRecent();
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    sourceTab === "recent"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>Recent ({recentItems.length})</span>
                </button>

                {canBrowseWebFolder && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceTab === "folder"}
                    onClick={() => {
                      if (folderItems.length > 0) {
                        setSourceTab("folder");
                      } else {
                        void handleBrowseWebFolder();
                      }
                    }}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      sourceTab === "folder"
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                    <span>{folderName ? folderName : "Open Folder"}</span>
                  </button>
                )}
              </div>

              {/* Kind Segmented Filter */}
              {kindButtons.length > 1 && (
                <div className="inline-flex items-center gap-1 rounded-xl border border-border/70 bg-background/80 p-1">
                  {kindButtons.map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => {
                        setKindFilter(btn.id);
                        if (sourceTab === "gallery") {
                          refreshNativeGallery(btn.id, albumFilter);
                        }
                      }}
                      className={`h-8 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        kindFilter === btn.id
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Search + Album Filter Row */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[10rem] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search media by filename..."
                  className="h-9 rounded-xl bg-background/85 pl-8 text-xs"
                />
              </div>

              {sourceTab === "gallery" && galleryAlbums.length > 0 && (
                <select
                  aria-label="Filter by album"
                  value={albumFilter}
                  onChange={(e) => {
                    const next = e.target.value;
                    setAlbumFilter(next);
                    refreshNativeGallery(kindFilter, next);
                  }}
                  className="h-9 max-w-[10.5rem] rounded-xl border border-border bg-background/85 px-2.5 text-xs font-medium text-foreground outline-none focus:border-primary"
                >
                  <option value="">All Albums</option>
                  {galleryAlbums.map((alb) => (
                    <option key={alb} value={alb}>
                      {alb}
                    </option>
                  ))}
                </select>
              )}

              {sourceTab === "folder" && canBrowseWebFolder && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleBrowseWebFolder()}
                  className="h-9 rounded-xl px-3 text-xs"
                >
                  <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                  Change Folder
                </Button>
              )}

              {sourceTab === "recent" && recentItems.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleClearVault()}
                  className="h-9 rounded-xl px-2.5 text-xs text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                  Clear
                </Button>
              )}

              {sourceTab === "gallery" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => refreshNativeGallery(kindFilter, albumFilter)}
                  className="h-9 w-9 rounded-xl p-0 text-muted-foreground hover:text-foreground"
                  aria-label="Refresh gallery"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                </Button>
              )}
            </div>
          </div>

          {/* Scrollable Visual Grid Body */}
          <div
            className={`relative min-h-[16rem] flex-1 overflow-y-auto p-4 sm:p-5 transition-colors ${
              dragActive ? "bg-primary/10" : ""
            }`}
          >
            {dragActive && (
              <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/90 backdrop-blur-sm">
                <Upload className="h-7 w-7 text-primary" />
                <p className="mt-2 text-sm font-bold text-foreground">Drop media to select</p>
              </div>
            )}

            {loading ? (
              <div className="flex min-h-[14rem] flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <p className="text-xs font-medium">Loading media gallery…</p>
              </div>
            ) : sourceTab === "gallery" && permissionNeeded ? (
              <div className="flex min-h-[14rem] flex-col items-center justify-center gap-3 rounded-2xl border border-border/70 bg-background/60 p-6 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">
                    Allow Gallery Access for HutaoTik
                  </p>
                  <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Grant photo, video, and audio permission so HutaoTik can show your visual albums directly inside this picker.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    onClick={handleRequestGalleryPermission}
                    className="h-10 rounded-xl px-4 text-xs font-semibold"
                  >
                    Allow Gallery Access
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => systemInputRef.current?.click()}
                    className="h-10 rounded-xl px-4 text-xs font-semibold"
                  >
                    Browse System Files
                  </Button>
                </div>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex min-h-[14rem] flex-col items-center justify-center gap-3.5 rounded-2xl border border-dashed border-border/80 bg-background/50 p-6 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                  <Upload className="h-5 w-5" />
                </span>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">
                    {searchQuery.trim()
                      ? "No matching media found"
                      : sourceTab === "recent"
                        ? "Your HutaoTik Recent Vault is empty"
                        : "No media in this view yet"}
                  </p>
                  <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Pick a file from your device, open a local folder, or drag &amp; drop / paste media here. Everything you pick is saved in Recent for 1-tap reuse.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    data-testid="media-picker-browse-device-empty"
                    onClick={() => systemInputRef.current?.click()}
                    className="h-10 rounded-xl px-4 text-xs font-semibold"
                  >
                    <Upload className="mr-1.5 h-3.5 w-3.5" />
                    Choose from Device
                  </Button>
                  {canBrowseWebFolder && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleBrowseWebFolder()}
                      className="h-10 rounded-xl px-4 text-xs font-semibold"
                    >
                      <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                      Browse Local Folder
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {filteredItems.map((item) => (
                  <MediaGridTile
                    key={item.id}
                    item={item}
                    multiple={multiple}
                    selectedOrder={selectedIds.indexOf(item.id) + 1}
                    onToggle={handleToggleItem}
                    onDeleteVaultItem={
                      sourceTab === "recent" ? handleDeleteVaultItem : undefined
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {/* Sticky Bottom Thumb-Zone Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border/70 bg-background/75 px-4 py-3 backdrop-blur-md sm:px-5">
            <Button
              type="button"
              variant="outline"
              data-testid="media-picker-browse-device"
              onClick={() => systemInputRef.current?.click()}
              className="h-11 rounded-xl px-3.5 text-xs font-semibold"
            >
              <HardDrive className="mr-1.5 h-3.5 w-3.5 text-primary" />
              <span>Device Files</span>
            </Button>

            <div className="flex items-center gap-2.5">
              {selectedItems.length > 0 && (
                <span className="hidden text-xs font-medium tabular-nums text-muted-foreground sm:inline">
                  {selectedItems.length} selected · {formatMediaSize(selectedTotalBytes)}
                </span>
              )}
              <Button
                type="button"
                data-testid="media-picker-confirm"
                disabled={selectedItems.length === 0 || materializing}
                onClick={handleConfirmSelection}
                className="h-11 min-w-[8.5rem] rounded-xl px-5 text-xs font-bold"
              >
                {materializing ? (
                  <>
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    Loading…
                  </>
                ) : selectedItems.length > 0 ? (
                  `Use ${selectedItems.length} ${selectedItems.length === 1 ? "Item" : "Items"}`
                ) : (
                  "Select Media"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </HutaoMediaPickerContext.Provider>
  );
}
