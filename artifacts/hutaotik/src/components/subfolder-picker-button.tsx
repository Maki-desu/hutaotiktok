import { useEffect, useState } from "react";
import { Check, FolderOpen, FolderPlus, Settings2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  getSubfoldersForPlatform,
  loadSubfolderRules,
  onSubfolderRulesChanged,
  type SubfolderPlatformId,
  type SubfolderRule,
} from "@/lib/subfolder-prefs";

interface SubfolderPickerButtonProps {
  platform: SubfolderPlatformId;
  baseFolder: string;
  selectedSubfolder: SubfolderRule | null;
  onSelect: (subfolder: SubfolderRule | null) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Compact, opt-in "Save to subfolder" button.
 * Never pops up automatically on paste — only opens when the user explicitly clicks it.
 */
export function SubfolderPickerButton({
  platform,
  baseFolder,
  selectedSubfolder,
  onSelect,
  compact = false,
  className = "",
}: SubfolderPickerButtonProps) {
  const [rules, setRules] = useState<SubfolderRule[]>(() => loadSubfolderRules());

  useEffect(() => {
    setRules(loadSubfolderRules());
    return onSubfolderRulesChanged((next) => setRules(next));
  }, []);

  const options = getSubfoldersForPlatform(platform, rules);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid={`btn-save-subfolder-${platform}`}
          className={`inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            selectedSubfolder
              ? "border-primary/50 bg-primary/14 text-primary hover:bg-primary/20"
              : "border-border bg-secondary/50 text-muted-foreground hover:border-primary/40 hover:text-foreground"
          } ${compact ? "h-7 px-2" : "h-8 px-2.5"} ${className}`}
        >
          <FolderPlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate max-w-[140px]">
            {selectedSubfolder ? `Folder: ${selectedSubfolder.name}` : "Save to subfolder"}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-56 rounded-xl border border-border bg-popover p-1.5 shadow-xl"
      >
        <DropdownMenuLabel className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          Choose save folder
        </DropdownMenuLabel>
        <DropdownMenuItem
          data-testid={`subfolder-opt-default-${platform}`}
          onSelect={() => onSelect(null)}
          className="cursor-pointer rounded-lg px-2 py-1.5 gap-2"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-foreground">Default</p>
            <p className="truncate text-[10px] text-muted-foreground">{baseFolder}</p>
          </div>
          {!selectedSubfolder && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
        </DropdownMenuItem>

        {options.length > 0 && <DropdownMenuSeparator className="my-1" />}

        {options.map((sub) => {
          const active = selectedSubfolder?.id === sub.id;
          return (
            <DropdownMenuItem
              key={sub.id}
              data-testid={`subfolder-opt-${sub.name.toLowerCase().replace(/\s+/g, "-")}`}
              onSelect={() => onSelect(sub)}
              className="cursor-pointer rounded-lg px-2 py-1.5 gap-2"
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-foreground">{sub.name}</p>
                <p className="truncate text-[10px] text-muted-foreground">
                  {sub.treeUri ? "Existing folder" : `${baseFolder}/${sub.folderPath || sub.name}`}
                </p>
              </div>
              {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
            </DropdownMenuItem>
          );
        })}

        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem
          data-testid="subfolder-manage-link"
          onSelect={() => {
            window.location.hash = "#/taopreferences";
            window.dispatchEvent(new HashChangeEvent("hashchange"));
          }}
          className="cursor-pointer rounded-lg px-2 py-1.5 gap-2 text-xs font-semibold text-primary"
        >
          <Settings2 className="h-3.5 w-3.5 shrink-0" />
          <span>Manage in Taopreferences</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
