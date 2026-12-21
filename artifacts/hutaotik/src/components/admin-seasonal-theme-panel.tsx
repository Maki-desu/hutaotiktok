import { useCallback, useEffect, useState } from "react";
import { Loader2, Save, Snowflake } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ChristmasSnowCanvas, FestiveTrim } from "@/components/christmas-snow-overlay";
import {
  fetchAdminSeasonalTheme,
  saveAdminSeasonalTheme,
  type SeasonalThemeConfig,
  type SnowIntensity,
} from "@/lib/seasonal-theme";
import { useToast } from "@/hooks/use-toast";

const INTENSITY_OPTIONS: ReadonlyArray<{
  id: SnowIntensity;
  label: string;
  hint: string;
}> = [
  { id: "gentle", label: "Gentle", hint: "Light drift" },
  { id: "normal", label: "Normal", hint: "Balanced" },
  { id: "heavy", label: "Heavy", hint: "Snowfall" },
];

export function AdminSeasonalThemePanel({
  adminToken = "",
  getAdminHeaders,
}: {
  adminToken?: string;
  getAdminHeaders?: (includeJson?: boolean) => Record<string, string>;
}) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedConfig, setSavedConfig] = useState<SeasonalThemeConfig | null>(null);
  const [christmasEnabled, setChristmasEnabled] = useState(false);
  const [snowIntensity, setSnowIntensity] = useState<SnowIntensity>("normal");

  const resolveAuthHeaders = useCallback((): Record<string, string> => {
    if (getAdminHeaders) {
      return getAdminHeaders(false);
    }
    const trimmed = adminToken.trim();
    return trimmed ? { "x-admin-token": trimmed } : {};
  }, [adminToken, getAdminHeaders]);

  const loadCurrent = useCallback(async () => {
    setLoading(true);
    try {
      const config = await fetchAdminSeasonalTheme(resolveAuthHeaders());
      setSavedConfig(config);
      setChristmasEnabled(config.christmasEnabled);
      setSnowIntensity(config.snowIntensity);
    } catch (err) {
      toast({
        title: "Could not load seasonal theme",
        description: err instanceof Error ? err.message : "Check your admin session.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [resolveAuthHeaders, toast]);

  useEffect(() => {
    void loadCurrent();
  }, [loadCurrent]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await saveAdminSeasonalTheme(resolveAuthHeaders(), {
        christmasEnabled,
        snowIntensity,
      });
      setSavedConfig(saved);
      setChristmasEnabled(saved.christmasEnabled);
      setSnowIntensity(saved.snowIntensity);
      toast({
        title: saved.christmasEnabled ? "Christmas theme enabled" : "Christmas theme turned off",
        description: saved.christmasEnabled
          ? `Snow intensity set to ${saved.snowIntensity}. Layered over every character theme.`
          : "Snow and festive accents are now hidden for all users.",
      });
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save seasonal theme.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const isDirty =
    !savedConfig ||
    savedConfig.christmasEnabled !== christmasEnabled ||
    savedConfig.snowIntensity !== snowIntensity;

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 shrink-0">
            <Snowflake className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Christmas Theme</h3>
            <p className="text-xs text-muted-foreground">
              Layer falling snow and festive accents over every user&apos;s character theme.
            </p>
          </div>
        </div>
        {savedConfig && (
          <span
            className={`text-xs font-semibold ${
              savedConfig.christmasEnabled ? "text-emerald-400" : "text-muted-foreground"
            }`}
          >
            {savedConfig.christmasEnabled
              ? `Live · ${savedConfig.snowIntensity[0].toUpperCase()}${savedConfig.snowIntensity.slice(1)}`
              : "Off"}
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-6 text-center text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1.5 text-primary" />
          Loading seasonal theme…
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl border border-border/80 bg-secondary/25 px-3.5 py-2.5">
            <label htmlFor="admin-christmas-theme-switch" className="cursor-pointer space-y-0.5">
              <span className="block text-xs font-semibold text-foreground">
                Enable Christmas Theme
              </span>
              <span className="block text-[11px] leading-tight text-muted-foreground">
                Users can only hide falling snow; festive look stays on until you turn this off.
              </span>
            </label>
            <Switch
              id="admin-christmas-theme-switch"
              data-testid="admin-christmas-theme-switch"
              checked={christmasEnabled}
              onCheckedChange={setChristmasEnabled}
              aria-label="Enable Christmas theme"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
              Snow Intensity
            </p>
            <div className="grid grid-cols-3 gap-2">
              {INTENSITY_OPTIONS.map((opt) => {
                const selected = snowIntensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`admin-snow-intensity-${opt.id}`}
                    aria-pressed={selected}
                    onClick={() => setSnowIntensity(opt.id)}
                    className={`flex min-h-[44px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors cursor-pointer ${
                      selected
                        ? "border-sky-400/70 bg-sky-500/15 text-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <span className="text-xs font-bold leading-tight">{opt.label}</span>
                    <span className="text-[10px] leading-tight text-muted-foreground">
                      {opt.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live snow preview */}
          <div className="relative h-24 overflow-hidden rounded-xl border border-border/80 bg-gradient-to-br from-[#0f172a] via-[#131826] to-[#1e1b2e]">
            <FestiveTrim active={christmasEnabled} />
            <ChristmasSnowCanvas
              active={christmasEnabled}
              intensity={snowIntensity}
              scoped
              className="z-10"
            />
            <div className="relative z-20 flex h-full flex-col items-center justify-center px-4 text-center">
              <span className="text-xs font-semibold text-white/90">
                {christmasEnabled ? "Previewing Christmas overlay" : "Christmas theme is turned off"}
              </span>
              <span className="mt-0.5 text-[11px] text-white/60">
                {christmasEnabled
                  ? `${snowIntensity[0].toUpperCase()}${snowIntensity.slice(1)} snowfall · keeps character colors underneath`
                  : "Switch on to preview snow and festive trim"}
              </span>
            </div>
          </div>

          <Button
            type="button"
            data-testid="admin-christmas-theme-save-btn"
            disabled={saving || !isDirty}
            onClick={() => void handleSave()}
            className="w-full h-11 rounded-xl font-bold text-sm gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Save Seasonal Theme</span>
          </Button>
        </div>
      )}
    </div>
  );
}
