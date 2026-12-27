import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Settings as SettingsIcon,
  Sliders,
  Sparkles,
  Trash2,
  User,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  COMPANION_CATEGORY_OPTIONS,
  COMPANION_CHARACTER_IDS,
  getCompanionCharacterMeta,
  loadCompanionCharacter,
  loadCompanionThemeSync,
  saveCompanionCharacter,
  saveCompanionThemeSync,
  type CompanionCategoryId,
  type CompanionCharacterId,
} from "@/lib/companion-character";
import {
  clearStoredFolderName,
  getStoredFolderName,
  openDeviceStorageFolderPicker,
  setStoredFolderName,
} from "@/lib/download-folder";
import {
  FAST_LANE_DEFAULT_QUALITY_OPTIONS,
  loadShareFastLanePrefs,
  saveShareFastLanePrefs,
  type ShareFastLanePrefs,
} from "@/lib/share-fast-lane";
import {
  dispatchFloatingWindowPreviewToggle,
  loadFloatingWindowPrefs,
  saveFloatingWindowPrefs,
  type FloatingWindowPrefs,
} from "@/lib/floating-window";
import {
  SUBFOLDER_PLATFORM_OPTIONS,
  addSubfolderRule,
  loadSubfolderRules,
  onSubfolderRulesChanged,
  removeSubfolderRule,
  type SubfolderPlatformId,
  type SubfolderRule,
} from "@/lib/subfolder-prefs";
import {
  loadUserProfile,
  onUserProfileChanged,
  saveUserProfile,
  syncUserProfileToServer,
  validateTaotikUsername,
  type TaotikUserProfile,
} from "@/lib/user-profile";

const PLATFORM_LABEL_MAP = new Map(SUBFOLDER_PLATFORM_OPTIONS.map((p) => [p.id, p.label]));

type PreferenceSectionId = "preset" | "folders" | "theme" | "floating";

interface CollapsiblePreferenceSectionProps {
  id: PreferenceSectionId;
  title: string;
  subtitle: string;
  summary: ReactNode;
  icon: ReactNode;
  iconClassName: string;
  open: boolean;
  onToggle: (id: PreferenceSectionId) => void;
  children: ReactNode;
}

function CollapsiblePreferenceSection({
  id,
  title,
  subtitle,
  summary,
  icon,
  iconClassName,
  open,
  onToggle,
  children,
}: CollapsiblePreferenceSectionProps) {
  const panelId = `taopref-panel-${id}`;
  return (
    <section
      className="overflow-hidden rounded-2xl border border-border bg-card/90 transition-colors"
      data-testid={`taopref-section-${id}`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-testid={`taopref-toggle-${id}`}
        onClick={() => onToggle(id)}
        className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-secondary/35 sm:px-5 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconClassName}`}
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-foreground">{title}</h2>
            <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden rounded-lg border border-border/70 bg-secondary/50 px-2.5 py-1 text-[11px] font-semibold text-foreground sm:inline-flex sm:items-center sm:gap-1.5">
            {summary}
          </span>
          <ChevronDown
            className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${
              open ? "rotate-180 text-primary" : ""
            }`}
          />
        </div>
      </button>
      {open && (
        <div
          id={panelId}
          data-testid={`taopref-content-${id}`}
          className="space-y-4 border-t border-border/70 p-4 sm:p-5"
        >
          {children}
        </div>
      )}
    </section>
  );
}

export default function TaopreferencesPage() {
  const { toast } = useToast();

  // User profile
  const [profile, setProfile] = useState<TaotikUserProfile | null>(() => loadUserProfile());
  const [editingUsername, setEditingUsername] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState(profile?.username ?? "");
  const [usernameError, setUsernameError] = useState<string | null>(null);

  // Character theme
  const [activeCharId, setActiveCharId] = useState<CompanionCharacterId>(() =>
    loadCompanionCharacter(),
  );
  const [themeSync, setThemeSync] = useState<boolean>(() => loadCompanionThemeSync());
  const [charCategory, setCharCategory] = useState<CompanionCategoryId | "all">("all");

  // Default One-Tap Preset / Share Fast Lane
  const [fastLanePrefs, setFastLanePrefs] = useState<ShareFastLanePrefs>(() =>
    loadShareFastLanePrefs(),
  );

  // Base download folder
  const [baseFolder, setBaseFolder] = useState<string>(
    () => getStoredFolderName() || "Taotik Downloads",
  );
  const [customBaseInput, setCustomBaseInput] = useState<string>(
    () => getStoredFolderName() || "Taotik Downloads",
  );

  // Subfolder rules
  const [subfolders, setSubfolders] = useState<SubfolderRule[]>(() => loadSubfolderRules());
  const [newPlatform, setNewPlatform] = useState<SubfolderPlatformId>("twitter");
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderPath, setNewFolderPath] = useState("");
  const [subfolderError, setSubfolderError] = useState<string | null>(null);

  // Floating Window
  const [floatingPrefs, setFloatingPrefs] = useState<FloatingWindowPrefs>(() =>
    loadFloatingWindowPrefs(),
  );

  // Collapsible dropdown sections (all collapsed by default for a clean menu list)
  const [openSections, setOpenSections] = useState<Record<PreferenceSectionId, boolean>>({
    preset: false,
    folders: false,
    theme: false,
    floating: false,
  });

  const toggleSection = (id: PreferenceSectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activePresetLabel = useMemo(() => {
    return (
      FAST_LANE_DEFAULT_QUALITY_OPTIONS.find((opt) => opt.id === fastLanePrefs.defaultQuality)
        ?.label ?? "Highest"
    );
  }, [fastLanePrefs.defaultQuality]);

  const activeCharMeta = useMemo(
    () => getCompanionCharacterMeta(activeCharId),
    [activeCharId],
  );

  useEffect(() => {
    const unsubProfile = onUserProfileChanged((next) => {
      setProfile(next);
      if (next?.username) setUsernameDraft(next.username);
    });
    const unsubSubfolders = onSubfolderRulesChanged((next) => setSubfolders(next));
    return () => {
      unsubProfile();
      unsubSubfolders();
    };
  }, []);

  const characterList = useMemo(() => {
    const all = COMPANION_CHARACTER_IDS.map((id) => getCompanionCharacterMeta(id));
    if (charCategory === "all") return all;
    return all.filter((c) => c.category === charCategory || c.id === "off");
  }, [charCategory]);

  const handleSaveUsername = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateTaotikUsername(usernameDraft);
    if (!check.valid) {
      setUsernameError(check.error);
      return;
    }
    const saved = saveUserProfile(check.normalized);
    setProfile(saved);
    setUsernameError(null);
    setEditingUsername(false);
    void syncUserProfileToServer(saved);
    toast({
      title: "Username updated",
      description: `Signed in as @${saved.username}`,
    });
  };

  const handleSelectCharacter = (id: CompanionCharacterId) => {
    const meta = saveCompanionCharacter(id);
    setActiveCharId(id);
    toast({
      title: id === "off" ? "Theme reset to Taotik default" : `${meta.name} theme active`,
      description:
        id === "off"
          ? "Default Taotik appearance enabled."
          : "Character theme and icons updated across Taotik.",
    });
  };

  const handleToggleThemeSync = (checked: boolean) => {
    setThemeSync(saveCompanionThemeSync(checked));
    toast({
      title: checked ? "Theme sync enabled" : "Theme sync disabled",
      description: checked
        ? "App colors follow your selected Character Theme."
        : "Keep your custom colors when switching characters.",
    });
  };

  const handleUpdateFastLane = (patch: Partial<ShareFastLanePrefs>) => {
    const next = saveShareFastLanePrefs(patch);
    setFastLanePrefs(next);
  };

  const handlePickBaseFolder = async () => {
    const picked = await openDeviceStorageFolderPicker();
    if (!picked) return;
    setStoredFolderName(picked);
    setBaseFolder(picked);
    setCustomBaseInput(picked);
    toast({
      title: "Base download folder updated",
      description: `New downloads will default to ${picked}.`,
    });
  };

  const handleSaveCustomBaseFolder = () => {
    const cleaned = customBaseInput.trim();
    if (!cleaned) return;
    setStoredFolderName(cleaned);
    setBaseFolder(cleaned);
    toast({
      title: "Base folder saved",
      description: `Default folder set to ${cleaned}.`,
    });
  };

  const handleResetBaseFolder = () => {
    clearStoredFolderName();
    setBaseFolder("Taotik Downloads");
    setCustomBaseInput("Taotik Downloads");
    toast({
      title: "Folder reset",
      description: "Restored default folder: Taotik Downloads.",
    });
  };

  const handleAddSubfolder = (e: FormEvent) => {
    e.preventDefault();
    try {
      const next = addSubfolderRule({
        platform: newPlatform,
        name: newFolderName,
        folderPath: newFolderPath.trim() || undefined,
      });
      setSubfolders(next);
      setNewFolderName("");
      setNewFolderPath("");
      setSubfolderError(null);
      toast({
        title: "Subfolder added",
        description: `Use the "Save to subfolder" button when pasting or sharing from ${
          PLATFORM_LABEL_MAP.get(newPlatform) ?? newPlatform
        }.`,
      });
    } catch (err) {
      setSubfolderError(err instanceof Error ? err.message : "Could not add subfolder.");
    }
  };

  const handleRemoveSubfolder = (rule: SubfolderRule) => {
    const next = removeSubfolderRule(rule.id);
    setSubfolders(next);
    toast({
      title: "Subfolder removed",
      description: `Removed "${rule.name}" from saved locations.`,
    });
  };

  const handleUpdateFloating = (patch: Partial<FloatingWindowPrefs>) => {
    const next = saveFloatingWindowPrefs(patch);
    setFloatingPrefs(next);
  };

  return (
    <div className="space-y-4" data-testid="taopreferences-page">
      {/* Page Header */}
      <section className="rounded-2xl border border-border bg-card/90 p-4 sm:p-5 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-syne text-xl font-bold tracking-tight text-foreground">
              <Sliders className="h-5 w-5 text-primary" />
              <span>Taopreferences</span>
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Customize your Character Theme, Default One-Tap Preset, Subfolder save locations,
              and Floating Window.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              window.location.hash = "#/settings";
            }}
            className="h-9 gap-1.5 rounded-xl text-xs"
          >
            <SettingsIcon className="h-3.5 w-3.5" />
            <span>System Settings</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Account Username Card */}
        <div className="mt-4 rounded-xl border border-border/80 bg-secondary/40 p-3">
          {!editingUsername ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <User className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Signed in as
                  </p>
                  <p
                    data-testid="taopreferences-username"
                    className="text-sm font-bold text-foreground"
                  >
                    @{profile?.username || "Guest"}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setUsernameDraft(profile?.username ?? "");
                  setUsernameError(null);
                  setEditingUsername(true);
                }}
                className="h-8 rounded-lg text-xs"
              >
                Change Username
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSaveUsername(e)} className="space-y-2">
              <Label htmlFor="pref-username-input" className="text-xs font-semibold">
                Update Username
              </Label>
              <div className="flex gap-2">
                <Input
                  id="pref-username-input"
                  value={usernameDraft}
                  onChange={(e) => {
                    setUsernameDraft(e.target.value);
                    setUsernameError(null);
                  }}
                  maxLength={24}
                  className="h-9 rounded-xl text-xs"
                />
                <Button type="submit" size="sm" className="h-9 rounded-xl text-xs font-bold">
                  Save
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingUsername(false)}
                  className="h-9 rounded-xl text-xs"
                >
                  Cancel
                </Button>
              </div>
              {usernameError && (
                <p className="text-[11px] font-medium text-destructive">{usernameError}</p>
              )}
            </form>
          )}
        </div>
      </section>

      {/* Default One-Tap Preset & Smart Quality Fallback */}
      <CollapsiblePreferenceSection
        id="preset"
        title="Default One-Tap Preset"
        subtitle="Quality preset & smart fallback when sharing or saving"
        summary={
          <>
            <span>{activePresetLabel}</span>
            {fastLanePrefs.autoSaveOnShare && (
              <span className="text-[10px] text-primary">· Auto</span>
            )}
          </>
        }
        icon={<Zap className="h-4 w-4" />}
        iconClassName="bg-primary/15 text-primary"
        open={openSections.preset}
        onToggle={toggleSection}
      >
        <p className="text-[11px] text-muted-foreground">
          Choose your preferred download quality. Smart Quality Fallback automatically grabs the
          closest lower option if 4K or 1080p60 isn&apos;t available on a clip.
        </p>

        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          data-testid="taopreferences-preset-grid"
        >
          {FAST_LANE_DEFAULT_QUALITY_OPTIONS.map((opt) => {
            const active = fastLanePrefs.defaultQuality === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`preset-option-${opt.id}`}
                aria-pressed={active}
                onClick={() => handleUpdateFastLane({ defaultQuality: opt.id })}
                className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-secondary/40 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                <span className="flex w-full items-center justify-between text-xs font-bold text-foreground">
                  <span>{opt.label}</span>
                  {active && <Check className="h-3.5 w-3.5 text-primary" />}
                </span>
                <span className="mt-0.5 text-[10px] leading-tight text-muted-foreground">
                  {opt.hint}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5 rounded-xl border border-border/70 bg-secondary/30 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="pref-fast-lane-enabled" className="text-xs font-semibold">
                Share-Sheet Fast Lane
              </Label>
              <p className="text-[10.5px] text-muted-foreground">
                Show the compact bottom sheet when sharing links into Taotik.
              </p>
            </div>
            <Switch
              id="pref-fast-lane-enabled"
              checked={fastLanePrefs.enabled}
              onCheckedChange={(checked) => handleUpdateFastLane({ enabled: checked })}
            />
          </div>
          <div className="border-t border-border/60 pt-2.5 flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="pref-auto-save" className="text-xs font-semibold">
                Instant 1-Tap Auto-Save
              </Label>
              <p className="text-[10.5px] text-muted-foreground">
                Start saving immediately with your default preset and smart fallback.
              </p>
            </div>
            <Switch
              id="pref-auto-save"
              checked={fastLanePrefs.autoSaveOnShare}
              onCheckedChange={(checked) => handleUpdateFastLane({ autoSaveOnShare: checked })}
            />
          </div>
        </div>
      </CollapsiblePreferenceSection>

      {/* Base Download Folder & Subfolder Save Locations */}
      <CollapsiblePreferenceSection
        id="folders"
        title="Folders & Subfolders"
        subtitle="Main save location & platform-specific subfolders"
        summary={
          <span>
            {baseFolder} · {subfolders.length + 1} {subfolders.length === 0 ? "folder" : "folders"}
          </span>
        }
        icon={<FolderPlus className="h-4 w-4" />}
        iconClassName="bg-sky-500/15 text-sky-400"
        open={openSections.folders}
        onToggle={toggleSection}
      >
        <p className="text-[11px] text-muted-foreground">
          Set your main save folder and add platform-specific subfolders (for example, a{" "}
          <span className="font-semibold text-foreground">memes</span> folder for X / Twitter). On
          paste or share, tap the small{" "}
          <span className="font-semibold text-foreground">Save to subfolder</span> button whenever
          you want to pick one — it never pops up automatically.
        </p>

        {/* Base Folder */}
        <div className="rounded-xl border border-border/75 bg-secondary/35 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Base Download Folder
              </p>
              <p className="flex items-center gap-1.5 text-xs font-bold text-foreground mt-0.5">
                <FolderOpen className="h-3.5 w-3.5 text-primary" />
                <span data-testid="taopreferences-base-folder">{baseFolder}</span>
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handlePickBaseFolder()}
                className="h-8 rounded-lg text-[11px]"
              >
                Choose Folder
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetBaseFolder}
                className="h-8 rounded-lg text-[11px]"
              >
                <RotateCcw className="h-3 w-3 mr-1" />
                Reset
              </Button>
            </div>
          </div>
          <div className="flex gap-2">
            <Input
              value={customBaseInput}
              onChange={(e) => setCustomBaseInput(e.target.value)}
              placeholder="Taotik Downloads"
              aria-label="Base download folder name"
              className="h-8 rounded-lg text-xs"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleSaveCustomBaseFolder}
              className="h-8 rounded-lg text-xs font-semibold"
            >
              Apply
            </Button>
          </div>
        </div>

        {/* Add Subfolder Rule Form */}
        <form
          onSubmit={handleAddSubfolder}
          className="rounded-xl border border-border/75 bg-secondary/25 p-3 space-y-3"
          data-testid="add-subfolder-form"
        >
          <p className="text-xs font-bold text-foreground">Add New Subfolder Location</p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="sf-platform" className="text-[11px] font-semibold">
                Platform
              </Label>
              <select
                id="sf-platform"
                data-testid="subfolder-platform-select"
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value as SubfolderPlatformId)}
                className="h-9 w-full rounded-xl border border-border bg-background px-2.5 text-xs text-foreground"
              >
                {SUBFOLDER_PLATFORM_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="sf-name" className="text-[11px] font-semibold">
                Folder Name
              </Label>
              <Input
                id="sf-name"
                data-testid="subfolder-name-input"
                value={newFolderName}
                onChange={(e) => {
                  setNewFolderName(e.target.value);
                  setSubfolderError(null);
                }}
                placeholder="e.g. memes"
                className="h-9 rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sf-path" className="text-[11px] font-semibold">
                Save Path (optional)
              </Label>
              <Input
                id="sf-path"
                data-testid="subfolder-path-input"
                value={newFolderPath}
                onChange={(e) => setNewFolderPath(e.target.value)}
                placeholder="Defaults to folder name"
                className="h-9 rounded-xl text-xs"
              />
            </div>
          </div>

          {subfolderError && (
            <p className="text-[11px] font-medium text-destructive">{subfolderError}</p>
          )}

          <Button
            type="submit"
            size="sm"
            data-testid="add-subfolder-btn"
            className="h-9 gap-1.5 rounded-xl text-xs font-bold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Subfolder</span>
          </Button>
        </form>

        {/* Saved Subfolders List */}
        <div className="space-y-2" data-testid="subfolder-rules-list">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-semibold">Configured Subfolders</span>
            <span>{subfolders.length + 1} total (includes Default)</span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border/70 bg-background/50 px-3 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-foreground">Default</p>
                <p className="truncate text-[10px] text-muted-foreground">
                  All Platforms · {baseFolder}
                </p>
              </div>
            </div>
            <span className="rounded-md bg-secondary px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
              Built-in
            </span>
          </div>

          {subfolders.map((rule) => (
            <div
              key={rule.id}
              data-testid={`subfolder-rule-${rule.name.toLowerCase().replace(/\s+/g, "-")}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-secondary/30 px-3 py-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FolderOpen className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-foreground">{rule.name}</p>
                  <p className="truncate text-[10px] text-muted-foreground">
                    {PLATFORM_LABEL_MAP.get(rule.platform) ?? rule.platform} · {baseFolder}/
                    {rule.folderPath || rule.name}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove subfolder ${rule.name}`}
                data-testid={`remove-subfolder-${rule.name.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => handleRemoveSubfolder(rule)}
                className="h-7 w-7 shrink-0 rounded-lg text-destructive hover:bg-destructive/15 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </CollapsiblePreferenceSection>

      {/* Character Theme Picker */}
      <CollapsiblePreferenceSection
        id="theme"
        title="Character Theme"
        subtitle="Companion theme, colors, Share Sheet & Floating Icon"
        summary={
          <>
            {activeCharMeta.staticPath ? (
              <img
                src={activeCharMeta.staticPath}
                alt=""
                className="h-4 w-4 rounded object-cover"
              />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-primary" />
            )}
            <span>{activeCharMeta.id === "off" ? "Default" : activeCharMeta.name}</span>
          </>
        }
        icon={<Palette className="h-4 w-4" />}
        iconClassName="bg-fuchsia-500/15 text-fuchsia-400"
        open={openSections.theme}
        onToggle={toggleSection}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">
            Pick a companion theme to update colors, icons, Share Sheet, and Floating Window.
          </p>
          <div className="flex items-center gap-2">
            <Label htmlFor="pref-theme-sync" className="text-[11px] text-muted-foreground">
              Sync colors
            </Label>
            <Switch
              id="pref-theme-sync"
              checked={themeSync}
              onCheckedChange={handleToggleThemeSync}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCharCategory("all")}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
              charCategory === "all"
                ? "border-primary bg-primary/15 text-primary"
                : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
            }`}
          >
            All
          </button>
          {COMPANION_CATEGORY_OPTIONS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCharCategory(cat.id)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                charCategory === cat.id
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
              }`}
            >
              {cat.shortLabel}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {characterList.map((char) => {
            const selected = activeCharId === char.id;
            return (
              <button
                key={char.id}
                type="button"
                data-testid={`pref-character-${char.id}`}
                aria-pressed={selected}
                onClick={() => handleSelectCharacter(char.id)}
                className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-colors cursor-pointer ${
                  selected
                    ? "border-primary bg-primary/14 text-foreground"
                    : "border-border/80 bg-secondary/35 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                <div className="relative h-11 w-11 overflow-hidden rounded-lg border border-border/70 bg-background/80 flex items-center justify-center">
                  {char.staticPath ? (
                    <img
                      src={char.staticPath}
                      alt={char.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Sparkles className="h-4 w-4 text-primary" />
                  )}
                  {char.swatchColor && (
                    <span
                      className="absolute right-0.5 bottom-0.5 h-2.5 w-2.5 rounded-full border border-black/60"
                      style={{ backgroundColor: char.swatchColor }}
                    />
                  )}
                </div>
                <span className="w-full truncate text-[10.5px] font-semibold leading-tight">
                  {char.id === "off" ? "Default" : char.name}
                </span>
              </button>
            );
          })}
        </div>
      </CollapsiblePreferenceSection>

      {/* Floating Window Controls */}
      <CollapsiblePreferenceSection
        id="floating"
        title="Floating Window"
        subtitle="Optional floating Character Theme icon for quick video detection"
        summary={
          <span className={floatingPrefs.enabled ? "text-primary" : "text-muted-foreground"}>
            {floatingPrefs.enabled ? "On" : "Off"}
          </span>
        }
        icon={<Layers className="h-4 w-4" />}
        iconClassName="bg-amber-500/15 text-amber-400"
        open={openSections.floating}
        onToggle={toggleSection}
      >
        <p className="text-[11px] text-muted-foreground">
          Optional floating Character Theme icon that detects videos on screen in X, TikTok, or
          YouTube.
        </p>

        <div className="space-y-2.5 rounded-xl border border-border/70 bg-secondary/30 p-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="pref-floating-enabled" className="text-xs font-semibold">
              Enable Floating Window
            </Label>
            <Switch
              id="pref-floating-enabled"
              checked={floatingPrefs.enabled}
              onCheckedChange={(checked) => handleUpdateFloating({ enabled: checked })}
            />
          </div>
          <div className="border-t border-border/60 pt-2.5 flex items-center justify-between gap-3">
            <Label htmlFor="pref-floating-autodetect" className="text-xs font-semibold">
              Auto-detect link when tapped
            </Label>
            <Switch
              id="pref-floating-autodetect"
              checked={floatingPrefs.autoDetectOnTap}
              onCheckedChange={(checked) => handleUpdateFloating({ autoDetectOnTap: checked })}
            />
          </div>
          <div className="border-t border-border/60 pt-2.5 flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="pref-floating-autohide" className="text-xs font-semibold">
                Hide to side when idle
              </Label>
              <p className="text-[10.5px] text-muted-foreground">
                Tucks off the screen edge until tapped or hovered.
              </p>
            </div>
            <Switch
              id="pref-floating-autohide"
              data-testid="pref-floating-autohide-switch"
              checked={floatingPrefs.autoHideToEdge}
              onCheckedChange={(checked) => handleUpdateFloating({ autoHideToEdge: checked })}
            />
          </div>
          <div className="border-t border-border/60 pt-2.5 flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="pref-floating-supported-only" className="text-xs font-semibold">
                Only show in supported apps
              </Label>
              <p className="text-[10.5px] text-muted-foreground">
                Appears only in X, TikTok, YouTube, Instagram, Spotify, and other supported apps.
              </p>
            </div>
            <Switch
              id="pref-floating-supported-only"
              data-testid="pref-floating-supported-only-switch"
              checked={floatingPrefs.onlyInSupportedApps}
              onCheckedChange={(checked) => handleUpdateFloating({ onlyInSupportedApps: checked })}
            />
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => dispatchFloatingWindowPreviewToggle(true)}
          className="h-9 rounded-xl text-xs font-semibold"
        >
          Preview Floating Bubble
        </Button>
      </CollapsiblePreferenceSection>
    </div>
  );
}
