import { useState } from "react";
import { Archive, ArrowRightLeft, Check, ChevronDown, Crop, FolderCheck, Tags, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TaoCompressorSection } from "@/components/tao-compressor";
import { TaoConverterSection } from "@/components/tao-converter";
import { TaoCropperSection } from "@/components/tao-cropper";
import { TaoMetadataSection } from "@/components/tao-metadata";
import { CompanionMascot } from "@/components/companion-mascot";
import {
  createAndSetDeviceFolder,
  getStoredFolderName,
  openDeviceStorageFolderPicker,
} from "@/lib/download-folder";
import { useToast } from "@/hooks/use-toast";

export type TaotoolsTab = "converter" | "cropper" | "compressor" | "metadata";

const TAOTOOLS_OPTIONS: Array<{
  id: TaotoolsTab;
  label: string;
  summary: string;
  icon: typeof ArrowRightLeft;
  testId: string;
}> = [
  {
    id: "converter",
    label: "TaoConverter",
    summary: "Convert video, audio, GIF, WebP & images",
    icon: ArrowRightLeft,
    testId: "taotools-tab-converter",
  },
  {
    id: "cropper",
    label: "TaoCropper",
    summary: "Crop videos, GIFs, WebPs & images",
    icon: Crop,
    testId: "taotools-tab-cropper",
  },
  {
    id: "compressor",
    label: "TaoCompressor",
    summary: "Shrink video file size (H.264 MP4)",
    icon: Archive,
    testId: "taotools-tab-compressor",
  },
  {
    id: "metadata",
    label: "TaoMetadata",
    summary: "Metadata viewer & lossless audio tag changer",
    icon: Tags,
    testId: "taotools-tab-metadata",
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

  return (
    <div className="space-y-3.5 max-w-2xl mx-auto">
      {/* Compact Tool Dropdown Card (matches Home platform selector) */}
      <div className="animate-card-bounce-in bg-card rounded-2xl border border-border p-3.5 space-y-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-primary" />
            <span>Taotools</span>
          </p>

          <button
            type="button"
            onClick={() => void handleOpenFolderPicker()}
            className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary transition-colors truncate max-w-[62%] cursor-pointer"
            title="Change save folder"
          >
            <FolderCheck className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">{folderName || "HutaoTik Downloads"}</span>
          </button>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              data-testid="taotools-tool-dropdown"
              aria-label={`Selected tool: ${currentTool.label}. Choose another tool`}
              className="group w-full h-10 justify-between rounded-xl border-primary/40 bg-primary/5 px-3 text-xs font-bold hover:bg-primary/10 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <CurrentIcon className="h-4 w-4 text-primary shrink-0 transition-transform duration-200 group-hover:scale-110" />
                <span className="truncate">{currentTool.label}</span>
                <span className="hidden sm:inline text-[11px] font-normal text-muted-foreground truncate">
                  — {currentTool.summary}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0 transition-transform duration-200 ease-[var(--spring-bounce)] group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-[var(--radix-dropdown-menu-trigger-width)]"
          >
            <DropdownMenuLabel className="text-xs">Choose tool</DropdownMenuLabel>
            {TAOTOOLS_OPTIONS.map((tool) => {
              const Icon = tool.icon;
              const isSelected = activeTab === tool.id;
              return (
                <DropdownMenuItem
                  key={tool.id}
                  data-testid={tool.testId}
                  aria-selected={isSelected}
                  onSelect={() => setActiveTab(tool.id)}
                  className="flex items-center justify-between gap-2 py-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">{tool.label}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{tool.summary}</p>
                    </div>
                  </div>
                  {isSelected && <Check className="h-4 w-4 text-primary shrink-0" />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Keep all tool panels mounted so active conversions, crops & compressions never abort */}
      <div className="relative !mt-14">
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
      </div>
    </div>
  );
}
