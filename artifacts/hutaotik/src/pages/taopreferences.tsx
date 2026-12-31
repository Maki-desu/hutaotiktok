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
  ShieldCheck,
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
  getCompanionTheme,
  loadCompanionCharacter,
  loadCompanionThemeSync,
  saveCompanionCharacter,
  saveCompanionThemeSync,
  type CompanionCategoryId,
  type CompanionCharacterId,
} from "@/lib/companion-character";
import {
  applyThemeCustomization,
  clearThemeCustomization,
} from "@/lib/theme-customization";
import {
  clearStoredFolderName,
  getStoredFolderName,
  openDeviceStorageFolderPicker,
  openExistingSubfolderPicker,
  removeSubfolderUriMappingFromNative,
  setStoredFolderName,
  syncSubfolderUriMappingToNative,
} from "@/lib/download-folder";
import {
  FAST_LANE_DEFAULT_QUALITY_OPTIONS,
  loadShareFastLanePrefs,
  saveShareFastLanePrefs,
  syncShareFastLaneThemeToAndroid,
  type ShareFastLanePrefs,
} from "@/lib/share-fast-lane";
import {
  dispatchFloatingWindowPreviewToggle,
  getFloatingWindowPermissions,
  getFloatingWindowPlatformKind,
  loadFloatingWindowPrefs,
  openFloatingAccessibilitySettings,
  requestFloatingBackgroundPopupPermission,
  requestFloatingOverlayPermission,
  saveFloatingWindowPrefs,
  syncFloatingWindowThemeToNative,
  type FloatingWindowPermissions,
  type FloatingWindowPrefs,
} from "@/lib/floating-window";
import { subscribeAppPermissionsChanged } from "@/lib/app-permissions";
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
import { useSimpleMode } from "@/lib/simple-mode";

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
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-colors hover:border-primary/35"
      data-testid={`taopref-section-${id}`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        data-testid={`taopref-toggle-${id}`}
        onClick={() => onToggle(id)}
        className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors sm:px-5 cursor-pointer"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${iconClassName}`}
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-foreground">{title}</h2>
            <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="hidden rounded-full border border-border/80 bg-secondary/55 px-2.5 py-1 text-[11px] font-semibold text-foreground/90 sm:inline-flex sm:items-center sm:gap-1.5">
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
          className="space-y-4 border-t border-border/60 p-4 sm:p-5"
        >
          {children}
        </div>
      )}
    </section>
  );
}

export default function TaopreferencesPage() {
  const { toast } = useToast();
  const simpleMode = useSimpleMode();
  const isSimple = simpleMode.enabled;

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

  // Subfolder rules (choose existing folder)
  const [subfolders, setSubfolders] = useState<SubfolderRule[]>(() => loadSubfolderRules());
  const [newPlatform, setNewPlatform] = useState<SubfolderPlatformId>("twitter");
  const [pickedSubfolder, setPickedSubfolder] = useState<{ name: string; uri?: string } | null>(
    null,
  );
  const [pickingSubfolder, setPickingSubfolder] = useState(false);
  const [subfolderError, setSubfolderError] = useState<string | null>(null);

  // Floating Window
  const floatingPlatform = getFloatingWindowPlatformKind();
  const [floatingPrefs, setFloatingPrefs] = useState<FloatingWindowPrefs>(() =>
    loadFloatingWindowPrefs(),
  );
  const [floatingPerms, setFloatingPerms] = useState<FloatingWindowPermissions>(() =>
    getFloatingWindowPermissions(),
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
    const unsubPerms = subscribeAppPermissionsChanged(() => {
      setFloatingPerms(getFloatingWindowPermissions());
    });
    const unsubProfile = onUserProfileChanged((next) => {
      setProfile(next);
      if (next?.username) setUsernameDraft(next.username);
    });
    const unsubSubfolders = onSubfolderRulesChanged((next) => setSubfolders(next));
    return () => {
      unsubPerms();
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
    if (themeSync && !isSimple) {
      const companionTheme = getCompanionTheme(id);
      if (companionTheme) {
        applyThemeCustomization(companionTheme);
      } else {
        clearThemeCustomization();
      }
    }
    syncShareFastLaneThemeToAndroid();
    syncFloatingWindowThemeToNative();
    toast({
      title: id === "off" ? "Theme reset to Taotik default" : `${meta.name} theme active`,
      description:
        id === "off"
          ? "Default Taotik appearance enabled."
          : "Character theme and icons updated across Taotik.",
    });
  };

  const handleToggleThemeSync = (checked: boolean) => {
    const saved = saveCompanionThemeSync(checked);
    setThemeSync(saved);
    if (saved && !isSimple) {
      const companionTheme = getCompanionTheme(activeCharId);
      if (companionTheme) {
        applyThemeCustomization(companionTheme);
      }
    }
    syncShareFastLaneThemeToAndroid();
    syncFloatingWindowThemeToNative();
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

  const handlePickExistingSubfolder = async () => {
    setPickingSubfolder(true);
    setSubfolderError(null);
    try {
      const picked = await openExistingSubfolderPicker();
      if (!picked) return;
      setPickedSubfolder(picked);
    } finally {
      setPickingSubfolder(false);
    }
  };

  const handleAddSubfolder = (e: FormEvent) => {
    e.preventDefault();
    if (!pickedSubfolder?.name) {
      setSubfolderError("Please choose an existing folder first.");
      return;
    }
    try {
      const next = addSubfolderRule({
        platform: newPlatform,
        name: pickedSubfolder.name,
        folderPath: pickedSubfolder.name,
        treeUri: pickedSubfolder.uri,
      });
      if (pickedSubfolder.uri) {
        syncSubfolderUriMappingToNative(pickedSubfolder.name, pickedSubfolder.uri);
      }
      setSubfolders(next);
      setPickedSubfolder(null);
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
    if (
      rule.treeUri &&
      !next.some((item) => item.name.toLowerCase() === rule.name.toLowerCase() && item.treeUri)
    ) {
      removeSubfolderUriMappingFromNative(rule.name);
    }
    setSubfolders(next);
    toast({
      title: "Subfolder removed",
      description: `Removed "${rule.name}" from saved locations.`,
    });
  };

  const handleUpdateFloating = (patch: Partial<FloatingWindowPrefs>) => {
    const next = saveFloatingWindowPrefs(patch);
    setFloatingPrefs(next);
    if (floatingPlatform === "android" && patch.enabled === true) {
      const perms = getFloatingWindowPermissions();
      setFloatingPerms(perms);
      if (!perms.overlayGranted) {
        requestFloatingOverlayPermission();
        toast({
          title: "Allow Display over other apps",
          description:
            "Allow Display over other apps so the floating icon can appear over Facebook, X, and other apps.",
        });
      } else if (perms.isXiaomi && !perms.backgroundPopupGranted) {
        toast({
          title: "Allow Background pop-up windows",
          description:
            "Tap Allow next to Background pop-up windows below so tapping opens the download sheet.",
        });
      } else if (next.onlyInSupportedApps && !perms.accessibilityGranted) {
        toast({
          title: "Enable Screen Detection",
          description:
            "Enable Screen Detection below so the floating icon only appears inside supported apps.",
        });
      }
    }
  };

  return (
    <div className="space-y-4" data-testid="taopreferences-page">
      {/* Header Card */}
      <header className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5">
        <div className="space-y-2.5">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
              {!isSimple && <Sliders className="h-5 w-5 text-primary shrink-0" />}
              <span>Taopreferences</span>
            </h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {isSimple
                ? "Configure your Default One-Tap Preset, Subfolder save locations, and Floating Window."
                : "Customize your Character Theme, Default One-Tap Preset, Subfolder save locations, and Floating Window."}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              window.location.hash = "#/settings";
            }}
            className="h-9 gap-1.5 rounded-full border-border bg-secondary/45 px-3.5 text-xs font-semibold hover:border-primary/45"
          >
            <SettingsIcon className="h-3.5 w-3.5 text-muted-foreground" />
            <span>System Settings</span>
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          </Button>
        </div>

        {/* Account Username Card */}
        <div>
          {!editingUsername ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-background/55 px-3.5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <User className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Signed in as
                  </p>
                  <p
                    data-testid="taopreferences-username"
                    className="truncate text-sm font-bold text-foreground"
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
                className="h-8 rounded-full border-border bg-card px-3 text-xs font-semibold text-foreground hover:border-primary/45"
              >
                Change Username
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSaveUsername(e)} className="space-y-2 rounded-2xl border border-border/80 bg-background/55 p-3">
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
                  className="h-9 rounded-lg text-xs"
                />
                <Button type="submit" size="sm" className="h-9 rounded-lg text-xs font-semibold">
                  Save
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setEditingUsername(false)}
                  className="h-9 rounded-lg text-xs"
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
      </header>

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
        iconClassName={isSimple ? "bg-secondary text-foreground" : "bg-primary/15 text-primary"}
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
        iconClassName={isSimple ? "bg-secondary text-foreground" : "bg-sky-500/15 text-sky-400"}
        open={openSections.folders}
        onToggle={toggleSection}
      >
        <p className="text-[11px] text-muted-foreground">
          Set your main save folder and pick existing folders on your device to use as
          platform-specific subfolders (for example, an existing{" "}
          <span className="font-semibold text-foreground">Memes</span> folder for X / Twitter). On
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

        {/* Choose Existing Folder as Subfolder Form */}
        <form
          onSubmit={handleAddSubfolder}
          className="rounded-xl border border-border/75 bg-secondary/25 p-3 space-y-3"
          data-testid="add-subfolder-form"
        >
          <p className="text-xs font-bold text-foreground">Add Existing Folder as Subfolder</p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
              <Label className="text-[11px] font-semibold">Existing Folder</Label>
              <button
                type="button"
                data-testid="pick-existing-subfolder-btn"
                disabled={pickingSubfolder}
                onClick={() => void handlePickExistingSubfolder()}
                className={`flex h-9 w-full items-center justify-between gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  pickedSubfolder
                    ? "border-primary/50 bg-primary/12 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="truncate">
                    {pickedSubfolder
                      ? pickedSubfolder.name
                      : pickingSubfolder
                        ? "Opening picker…"
                        : "Choose Existing Folder"}
                  </span>
                </span>
                <span className="shrink-0 text-[10.5px] font-medium text-primary">
                  {pickedSubfolder ? "Change" : "Browse"}
                </span>
              </button>
            </div>
          </div>

          {subfolderError && (
            <p className="text-[11px] font-medium text-destructive">{subfolderError}</p>
          )}

          <Button
            type="submit"
            size="sm"
            data-testid="add-subfolder-btn"
            disabled={!pickedSubfolder}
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
                    {PLATFORM_LABEL_MAP.get(rule.platform) ?? rule.platform} ·{" "}
                    {rule.treeUri ? "Existing folder" : `${baseFolder}/${rule.folderPath || rule.name}`}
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

      {/* Character Theme Picker (hidden in Simple Mode) */}
      {!isSimple && (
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
        iconClassName="bg-purple-500/15 text-purple-400"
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
      )}

      {/* Floating Window Controls */}
      <CollapsiblePreferenceSection
        id="floating"
        title="Floating Window"
        subtitle={
          isSimple
            ? "Optional floating button for quick video detection"
            : "Optional floating Character Theme icon for quick video detection"
        }
        summary={
          <span className={floatingPrefs.enabled ? "text-primary" : "text-muted-foreground"}>
            {floatingPrefs.enabled ? "On" : "Off"}
          </span>
        }
        icon={<Layers className="h-4 w-4" />}
        iconClassName={isSimple ? "bg-secondary text-foreground" : "bg-amber-500/15 text-amber-400"}
        open={openSections.floating}
        onToggle={toggleSection}
      >
        <p className="text-[11px] text-muted-foreground">
          {isSimple
            ? "Optional floating button that detects videos on screen in X, TikTok, or YouTube."
            : "Optional floating Character Theme icon that detects videos on screen in X, TikTok, or YouTube."}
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

        {floatingPlatform === "android" && (
          <div className="space-y-2 rounded-xl border border-border/70 bg-secondary/30 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              <span>Android Permissions</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-foreground font-medium">Display over other apps</span>
              <button
                type="button"
                onClick={() => {
                  requestFloatingOverlayPermission();
                  setTimeout(() => setFloatingPerms(getFloatingWindowPermissions()), 600);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  floatingPerms.overlayGranted
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-primary text-primary-foreground"
                }`}
              >
                {floatingPerms.overlayGranted ? "Granted" : "Allow"}
              </button>
            </div>
            {floatingPerms.isXiaomi && (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-foreground font-medium">Background pop-up windows</span>
                <button
                  type="button"
                  onClick={() => {
                    requestFloatingBackgroundPopupPermission();
                    setTimeout(() => setFloatingPerms(getFloatingWindowPermissions()), 600);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    floatingPerms.backgroundPopupGranted
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-primary text-primary-foreground"
                  }`}
                >
                  {floatingPerms.backgroundPopupGranted ? "Allowed" : "Allow"}
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-foreground font-medium">Screen Detection</span>
              <button
                type="button"
                onClick={() => {
                  openFloatingAccessibilitySettings();
                  setTimeout(() => setFloatingPerms(getFloatingWindowPermissions()), 600);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  floatingPerms.accessibilityGranted
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "border border-border bg-card text-foreground"
                }`}
              >
                {floatingPerms.accessibilityGranted
                  ? floatingPerms.accessibilityConnected
                    ? "Active"
                    : "Enabled"
                  : "Enable"}
              </button>
            </div>
          </div>
        )}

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
