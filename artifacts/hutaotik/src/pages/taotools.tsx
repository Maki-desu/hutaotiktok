import { useEffect, useState } from "react";
import {
  Activity,
  Archive,
  ArrowRightLeft,
  Crop,
  ExternalLink,
  FolderCheck,
  FolderOpen,
  Rewind,
  Tags,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TaoAudioMuteSection } from "@/components/tao-audio-mute";
import { TaoCompressorSection, type CompressorSubMode } from "@/components/tao-compressor";
import { TaoConverterSection } from "@/components/tao-converter";
import { TaoCropperSection } from "@/components/tao-cropper";
import { TaoMetadataSection } from "@/components/tao-metadata";
import { TaoReverserSection } from "@/components/tao-reverser";
import { CompanionMascot } from "@/components/companion-mascot";
import {
  createAndSetDeviceFolder,
  getStoredFolderName,
  openDeviceStorageFolderPicker,
} from "@/lib/download-folder";
import { useToast } from "@/hooks/use-toast";
import {
  canOpenPcDownloadsFolder,
  isDesktopPcEdition,
  openPcDownloadsFolder,
  openTaoMotionStudioWindow,
} from "@/lib/web-edition";

export type TaotoolsTab =
  | "converter"
  | "cropper"
  | "compressor"
  | "reverser"
  | "metadata"
  | "audiomute"
  | "presetsizer"
  | "batchimages";

type PrimaryTaotoolsTab =
  | "converter"
  | "cropper"
  | "compressor"
  | "reverser"
  | "metadata"
  | "audiomute";

const TAOTOOLS_OPTIONS: Array<{
  id: PrimaryTaotoolsTab;
  label: string;
  shortLabel: string;
  summary: string;
  icon: typeof ArrowRightLeft;
}> = [
  {
    id: "converter",
    label: "TaoConverter",
    shortLabel: "Convert",
    summary: "Convert video, audio, GIF, WebP & images",
    icon: ArrowRightLeft,
  },
  {
    id: "cropper",
    label: "TaoCropper",
    shortLabel: "Crop",
    summary: "Crop videos, GIFs, WebPs & images",
    icon: Crop,
  },
  {
    id: "compressor",
    label: "TaoCompressor",
    shortLabel: "Compress",
    summary: "Shrink videos, apply size presets & batch compress photos",
    icon: Archive,
  },
  {
    id: "reverser",
    label: "TaoReverser",
    shortLabel: "Reverse",
    summary: "Reverse video & audio or build boomerangs",
    icon: Rewind,
  },
  {
    id: "metadata",
    label: "TaoMetadata",
    shortLabel: "Metadata",
    summary: "Metadata viewer & lossless audio tag changer",
    icon: Tags,
  },
  {
    id: "audiomute",
    label: "Audio / Mute",
    shortLabel: "Audio",
    summary: "Extract audio or mute a video",
    icon: VolumeX,
  },
];

function normalizeInitialTab(tab: TaotoolsTab): {
  primaryTab: PrimaryTaotoolsTab;
  compressorSubMode: CompressorSubMode;
} {
  if (tab === "presetsizer") {
    return { primaryTab: "compressor", compressorSubMode: "presets" };
  }
  if (tab === "batchimages") {
    return { primaryTab: "compressor", compressorSubMode: "batch" };
  }
  return { primaryTab: tab, compressorSubMode: "video" };
}

export default function TaotoolsPage({ initialTab = "converter" }: { initialTab?: TaotoolsTab } = {}) {
  const initial = normalizeInitialTab(initialTab);
  const [activeTab, setActiveTab] = useState<PrimaryTaotoolsTab>(initial.primaryTab);
  const [compressorSubMode, setCompressorSubMode] = useState<CompressorSubMode>(
    initial.compressorSubMode,
  );
  const [folderName, setFolderName] = useState<string | null>(
    () => getStoredFolderName() || "HutaoTik Downloads",
  );
  const { toast } = useToast();

  useEffect(() => {
    const next = normalizeInitialTab(initialTab);
    setActiveTab(next.primaryTab);
    setCompressorSubMode(next.compressorSubMode);
  }, [initialTab]);

  const handleOpenFolderPicker = async () => {
    const selected = await openDeviceStorageFolderPicker();
    if (selected) {
      await createAndSetDeviceFolder(selected);
      setFolderName(selected);
      toast({
        title: "Download Location Updated",
        description: `Folder set to: ${selected}`,
      });
    }
  };

  const currentTool =
    TAOTOOLS_OPTIONS.find((item) => item.id === activeTab) ?? TAOTOOLS_OPTIONS[0];
  const CurrentIcon = currentTool.icon;
  const pcMode = isDesktopPcEdition();
  const canOpenNativePcFolder = canOpenPcDownloadsFolder();

  return (
    <div className={pcMode ? "space-y-4 w-full" : "space-y-4 max-w-4xl mx-auto"}>
      {/* Clean Header: Static Active Tool Title + Quiet Save Folder */}
      <div className="space-y-3">
        <h1 className="sr-only">Taotools</h1>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/12 text-primary shrink-0">
              <CurrentIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-base sm:text-lg font-bold tracking-tight text-foreground leading-tight truncate">
                {currentTool.label}
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {currentTool.summary}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleOpenFolderPicker()}
              className="inline-flex min-h-[40px] sm:h-9 items-center gap-1.5 rounded-xl border border-border/65 bg-card/80 px-2.5 sm:px-3 text-xs font-medium text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors max-w-[132px] sm:max-w-[200px] cursor-pointer whitespace-nowrap"
              title={`Save folder: ${folderName || "HutaoTik Downloads"}`}
            >
              <FolderCheck className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">{folderName || "HutaoTik Downloads"}</span>
            </button>

            {canOpenNativePcFolder && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="taotools-open-pc-folder-btn"
                onClick={() => openPcDownloadsFolder()}
                className="h-9 rounded-xl border-border/65 bg-card/80 px-2.5 sm:px-3 text-xs font-medium text-foreground hover:border-primary/40 hover:text-primary gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                title="Open downloads folder in Explorer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="hidden sm:inline">Open Folder</span>
              </Button>
            )}
          </div>
        </div>

        {/* Clean 6-Tool Grid: 3x2 on mobile, single 6-col bar on tablet/desktop */}
        <div
          role="tablist"
          aria-label="TaoTools switcher"
          className="grid grid-cols-3 sm:grid-cols-6 gap-1 rounded-2xl border border-border/65 bg-card/75 p-1"
        >
          {TAOTOOLS_OPTIONS.map((tool) => {
            const Icon = tool.icon;
            const isSelected = activeTab === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={`taotools-quick-${tool.id}`}
                onClick={() => setActiveTab(tool.id)}
                className={`inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs leading-tight whitespace-nowrap transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-primary text-primary-foreground font-semibold shadow-sm"
                    : "font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tool.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Dedicated TaoMotion Studio New-Window Launcher */}
        <button
          type="button"
          data-testid="taotools-open-taomotion"
          onClick={() => {
            const mode = openTaoMotionStudioWindow();
            if (mode === "popup" || mode === "electron") {
              toast({
                title: "TaoMotion Studio",
                description: "Opened in a new window.",
              });
            }
          }}
          className="w-full min-h-[54px] flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/[0.06] hover:bg-primary/[0.11] hover:border-primary/50 px-3.5 py-2.5 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15 text-primary shrink-0">
              <Activity className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-foreground leading-tight truncate">
                TaoMotion
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                Velocity speed graph, song sync &amp; beat marks
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary shrink-0 whitespace-nowrap">
            <span>New Window</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>

      {/* Keep all tool panels mounted so active conversions, crops, reverses & compressions never abort */}
      <div className="relative !mt-16">
        <CompanionMascot pose="thinking" variant="card-top" slot="taotools" />
        <div
          data-testid="taotools-panel-converter"
          hidden={activeTab !== "converter"}
          aria-hidden={activeTab !== "converter"}
          className={activeTab === "converter" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoConverterSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>

        <div
          data-testid="taotools-panel-cropper"
          hidden={activeTab !== "cropper"}
          aria-hidden={activeTab !== "cropper"}
          className={activeTab === "cropper" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoCropperSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>

        <div
          data-testid="taotools-panel-compressor"
          hidden={activeTab !== "compressor"}
          aria-hidden={activeTab !== "compressor"}
          className={activeTab === "compressor" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoCompressorSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
            initialSubMode={compressorSubMode}
          />
        </div>

        <div
          data-testid="taotools-panel-reverser"
          hidden={activeTab !== "reverser"}
          aria-hidden={activeTab !== "reverser"}
          className={activeTab === "reverser" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoReverserSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>

        <div
          data-testid="taotools-panel-metadata"
          hidden={activeTab !== "metadata"}
          aria-hidden={activeTab !== "metadata"}
          className={activeTab === "metadata" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoMetadataSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>

        <div
          data-testid="taotools-panel-audiomute"
          hidden={activeTab !== "audiomute"}
          aria-hidden={activeTab !== "audiomute"}
          className={activeTab === "audiomute" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoAudioMuteSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>
      </div>
    </div>
  );
}
