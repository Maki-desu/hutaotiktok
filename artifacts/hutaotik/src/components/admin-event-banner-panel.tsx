import { useCallback, useEffect, useState } from "react";
import { Clock, Loader2, Save, Timer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteAdminEventBanner,
  fetchAdminEventBanner,
  formatCountdownLabel,
  isEventBannerActiveNow,
  saveAdminEventBanner,
  type EventBannerTone,
  type ScheduledEventBannerData,
} from "@/lib/event-banner";
import { useToast } from "@/hooks/use-toast";

function toLocalDatetimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function AdminEventBannerPanel({
  adminToken = "",
  getAdminHeaders,
}: {
  adminToken?: string;
  getAdminHeaders?: (includeJson?: boolean) => Record<string, string>;
}) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [current, setCurrent] = useState<ScheduledEventBannerData | null>(null);

  const resolveAuthHeaders = useCallback((): Record<string, string> => {
    if (getAdminHeaders) {
      return getAdminHeaders(false);
    }
    const trimmed = adminToken.trim();
    return trimmed ? { "x-admin-token": trimmed } : {};
  }, [adminToken, getAdminHeaders]);

  const [enabled, setEnabled] = useState(true);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [tone, setTone] = useState<EventBannerTone>("event");
  const [startsAtLocal, setStartsAtLocal] = useState("");
  const [endsAtLocal, setEndsAtLocal] = useState(() =>
    toLocalDatetimeInput(new Date(Date.now() + 60 * 60 * 1000).toISOString()),
  );

  const loadCurrent = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminEventBanner(resolveAuthHeaders());
      setCurrent(data);
      if (data) {
        setEnabled(data.enabled);
        setTitle(data.title);
        setMessage(data.message);
        setTone(data.tone);
        setStartsAtLocal(toLocalDatetimeInput(data.startsAt));
        setEndsAtLocal(toLocalDatetimeInput(data.endsAt));
      }
    } catch (err) {
      toast({
        title: "Could not load scheduled banner",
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

  const applyQuickDuration = (minutes: number) => {
    const target = new Date(Date.now() + minutes * 60 * 1000);
    setStartsAtLocal("");
    setEndsAtLocal(toLocalDatetimeInput(target.toISOString()));
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast({ title: "Enter a banner title", variant: "destructive" });
      return;
    }
    const endParsed = new Date(endsAtLocal);
    if (!endsAtLocal || Number.isNaN(endParsed.getTime())) {
      toast({ title: "Choose an expiry time for the countdown", variant: "destructive" });
      return;
    }
    const startParsed = startsAtLocal ? new Date(startsAtLocal) : null;
    setSaving(true);
    try {
      const saved = await saveAdminEventBanner(resolveAuthHeaders(), {
        enabled,
        title: title.trim(),
        message: message.trim(),
        tone,
        startsAt: startParsed && !Number.isNaN(startParsed.getTime()) ? startParsed.toISOString() : null,
        endsAt: endParsed.toISOString(),
      });
      setCurrent(saved);
      toast({
        title: "Scheduled Countdown Banner Saved!",
        description: "The banner will tick live for users and auto-expire when time runs out.",
      });
    } catch (err) {
      toast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save scheduled banner.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      await deleteAdminEventBanner(resolveAuthHeaders());
      setCurrent(null);
      setTitle("");
      setMessage("");
      setStartsAtLocal("");
      toast({ title: "Scheduled banner cleared" });
    } catch (err) {
      toast({
        title: "Could not clear banner",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const isLiveNow = isEventBannerActiveNow(current);
  const previewRemainingMs = current ? Math.max(0, Date.parse(current.endsAt) - Date.now()) : 0;

  return (
    <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
            <Timer className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Scheduled Maintenance / Event Countdown Banner
            </h3>
            <p className="text-xs text-muted-foreground">
              Show a live ticking countdown banner across HutaoTik that automatically expires.
            </p>
          </div>
        </div>
        {current && (
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
              isLiveNow
                ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                : "bg-secondary text-muted-foreground border border-border"
            }`}
          >
            {isLiveNow ? `Live · ${formatCountdownLabel(previewRemainingMs)}` : "Inactive / Expired"}
          </span>
        )}
      </div>

      {loading ? (
        <div className="py-6 text-center text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1.5 text-primary" />
          Loading scheduled banner…
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-border/80 bg-secondary/25 px-3 py-2">
            <span className="text-xs font-semibold text-foreground">Enable Scheduled Banner</span>
            <Switch checked={enabled} onCheckedChange={setEnabled} />
          </div>

          <Input
            data-testid="admin-event-banner-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. YouTube fix rolling out in 30m! or New character dropping Friday!"
            className="h-10 text-sm bg-background"
          />

          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Optional short detail shown under the countdown..."
            rows={2}
            className="text-xs bg-background resize-none"
          />

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Banner Style</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "maintenance", label: "Maintenance (Amber)" },
                  { id: "event", label: "Event (Theme)" },
                  { id: "release", label: "Release (Emerald)" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTone(opt.id)}
                  className={`rounded-lg border py-2 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    tone === opt.id
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
              Quick Countdown Presets
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "+30m", mins: 30 },
                { label: "+1h", mins: 60 },
                { label: "+6h", mins: 360 },
                { label: "+24h", mins: 1440 },
                { label: "+3 days", mins: 4320 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyQuickDuration(preset.mins)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-secondary/40 px-2.5 py-1 text-xs font-semibold text-foreground hover:border-primary/50 cursor-pointer"
                >
                  <Clock className="w-3 h-3 text-primary" />
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Start Time (optional — blank = now)
              </label>
              <Input
                type="datetime-local"
                value={startsAtLocal}
                onChange={(e) => setStartsAtLocal(e.target.value)}
                className="h-9 text-xs bg-background"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground">
                Auto-Expire Time (required)
              </label>
              <Input
                type="datetime-local"
                value={endsAtLocal}
                onChange={(e) => setEndsAtLocal(e.target.value)}
                className="h-9 text-xs bg-background"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Button
              type="button"
              data-testid="admin-event-banner-save-btn"
              disabled={saving}
              onClick={() => void handleSave()}
              className="flex-1 h-10 rounded-xl font-bold text-sm gap-2 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Save Countdown Banner</span>
            </Button>
            {current && (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => void handleClear()}
                className="h-10 rounded-xl text-xs gap-1.5 text-destructive hover:text-destructive cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
