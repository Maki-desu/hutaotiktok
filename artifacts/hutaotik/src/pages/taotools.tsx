import { useState } from "react";
import {
  Archive,
  ArrowRightLeft,
  Check,
  ChevronDown,
  Crop,
  FolderCheck,
  FolderOpen,
  Images,
  Maximize2,
  Rewind,
  Tags,
  VolumeX,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TaoAudioMuteSection } from "@/components/tao-audio-mute";
import { TaoBatchImagesSection } from "@/components/tao-batch-images";
import { TaoCompressorSection } from "@/components/tao-compressor";
import { TaoConverterSection } from "@/components/tao-converter";
import { TaoCropperSection } from "@/components/tao-cropper";
import { TaoMetadataSection } from "@/components/tao-metadata";
import { TaoPresetSizerSection } from "@/components/tao-preset-sizer";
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

const TAOTOOLS_OPTIONS: Array<{
  id: TaotoolsTab;
  label: string;
  shortLabel: string;
  summary: string;
  icon: typeof ArrowRightLeft;
  testId: string;
}> = [
  {
    id: "converter",
    label: "TaoConverter",
    shortLabel: "Convert",
    summary: "Convert video, audio, GIF, WebP & images",
    icon: ArrowRightLeft,
    testId: "taotools-tab-converter",
  },
  {
    id: "cropper",
    label: "TaoCropper",
    shortLabel: "Crop",
    summary: "Crop videos, GIFs, WebPs & images",
    icon: Crop,
    testId: "taotools-tab-cropper",
  },
  {
    id: "compressor",
    label: "TaoCompressor",
    shortLabel: "Compress",
    summary: "Shrink video file size (H.264 MP4)",
    icon: Archive,
    testId: "taotools-tab-compressor",
  },
  {
    id: "reverser",
    label: "TaoReverser",
    shortLabel: "Reverse",
    summary: "Reverse video & audio or build boomerangs",
    icon: Rewind,
    testId: "taotools-tab-reverser",
  },
  {
    id: "metadata",
    label: "TaoMetadata",
    shortLabel: "Metadata",
    summary: "Metadata viewer & lossless audio tag changer",
    icon: Tags,
    testId: "taotools-tab-metadata",
  },
  {
    id: "audiomute",
    label: "Audio / Mute",
    shortLabel: "Audio/Mute",
    summary: "Extract WAV/audio or strip sound for silent clips",
    icon: VolumeX,
    testId: "taotools-tab-audiomute",
  },
  {
    id: "presetsizer",
    label: "Preset Sizer",
    shortLabel: "Presets",
    summary: "Discord 10/50MB, 1:1 PFP, 16:9 & 9:16, 512px sticker",
    icon: Maximize2,
    testId: "taotools-tab-presetsizer",
  },
  {
    id: "batchimages",
    label: "Batch Images",
    shortLabel: "Batch Img",
    summary: "Convert & shrink up to 20 photos at once (ZIP)",
    icon: Images,
    testId: "taotools-tab-batchimages",
  },
];

export default function TaotoolsPage({ initialTab = "converter" }: { initialTab?: TaotoolsTab } = {}) {
  const [activeTab, setActiveTab] = useState<TaotoolsTab>(initialTab);
  const [folderName, setFolderName] = useState<string | null>(
    () => getStoredFolderName() || "HutaoTik Downloads",
  );
  const { toast } = useToast();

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
      {/* Unified Studio Header & Unclipped Desktop Tool Rail */}
      <div className="animate-card-bounce-in bg-card rounded-3xl border border-border/75 p-4 sm:p-5 space-y-3.5 shadow-sm">
        {/* Top Row: Studio Title + Folder + Quick Menu */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/12 text-primary shrink-0">
              <Wand2 className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground leading-tight">
                Taotools
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground truncate">
                <span className="font-semibold text-foreground/85">{currentTool.label}</span>
                <span aria-hidden="true" className="mx-1.5 opacity-50">·</span>
                <span>{currentTool.summary}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleOpenFolderPicker()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border/70 bg-background/60 px-2.5 sm:px-3 text-xs font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors max-w-[140px] sm:max-w-[220px] cursor-pointer"
              title={`Save folder: ${folderName || "HutaoTik Downloads"}`}
            >
              <FolderCheck className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{folderName || "HutaoTik Downloads"}</span>
            </button>

            {canOpenNativePcFolder && (
              <button
                type="button"
                data-testid="taotools-open-pc-folder-btn"
                onClick={() => openPcDownloadsFolder()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                title="Open downloads folder in Explorer"
              >
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Open Folder</span>
              </button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="taotools-tool-dropdown"
                  aria-label={`Selected tool: ${currentTool.label}. Choose another tool`}
                  className="group h-10 rounded-xl border-border/70 bg-background/60 px-2.5 text-xs font-semibold text-foreground hover:border-primary/40 hover:bg-primary/5 gap-1.5 shrink-0 cursor-pointer"
                >
                  <CurrentIcon className="h-4 w-4 text-primary shrink-0" />
                  <span className="hidden sm:inline">Tools</span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">
                  Switch tool
                </DropdownMenuLabel>
                {TAOTOOLS_OPTIONS.map((tool) => {
                  const Icon = tool.icon;
                  const isSelected = activeTab === tool.id;
                  return (
                    <DropdownMenuItem
                      key={tool.id}
                      data-testid={tool.testId}
                      aria-selected={isSelected}
                      onSelect={() => setActiveTab(tool.id)}
                      className="flex items-center justify-between gap-2.5 py-2.5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 text-primary shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold leading-tight">{tool.label}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{tool.summary}</p>
                        </div>
                      </div>
                      {isSelected && <Check className="h-4 w-4 text-primary shrink-0" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Tool Tab Bar: horizontally scrollable on mobile/Android; unclipped 4/8-col grid on HutaoTik PC */}
        <div
          role="tablist"
          aria-label="TaoTools switcher"
          className={`flex items-center gap-1.5 overflow-x-auto rounded-2xl bg-muted/45 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            pcMode ? "lg:grid lg:grid-cols-4 xl:grid-cols-8 lg:overflow-visible" : ""
          }`}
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
                className={`inline-flex min-h-[42px] flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  pcMode ? "lg:flex-none lg:px-2.5" : ""
                } ${
                  isSelected
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{tool.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Keep all tool panels mounted so active conversions, crops, reverses & compressions never abort */}
      <div className={pcMode ? "relative !mt-14" : "relative mt-9"}>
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

        <div
          data-testid="taotools-panel-presetsizer"
          hidden={activeTab !== "presetsizer"}
          aria-hidden={activeTab !== "presetsizer"}
          className={activeTab === "presetsizer" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoPresetSizerSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>

        <div
          data-testid="taotools-panel-batchimages"
          hidden={activeTab !== "batchimages"}
          aria-hidden={activeTab !== "batchimages"}
          className={activeTab === "batchimages" ? "animate-card-bounce-in" : "hidden"}
        >
          <TaoBatchImagesSection
            folderName={folderName}
            onOpenFolderPicker={handleOpenFolderPicker}
          />
        </div>
      </div>
    </div>
  );
}
