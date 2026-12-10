import { useState, type ReactNode } from "react";
import { AlertTriangle, Check, HardDrive, Loader2 } from "lucide-react";
import {
  SiFacebook,
  SiInstagram,
  SiPinterest,
  SiReddit,
  SiSpotify,
  SiThreads,
  SiTiktok,
  SiX,
  SiYoutube,
} from "react-icons/si";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_UNAVAILABLE_DOWNLOADER_LABEL,
  DOWNLOAD_PLATFORMS,
  UNAVAILABLE_STATUS_PRESETS,
  normalizeUnavailableDownloaders,
  type DownloadPlatformId,
  type UnavailableDownloadersMap,
} from "@/lib/downloader-status";

function renderPlatformIcon(id: DownloadPlatformId): ReactNode {
  switch (id) {
    case "tiktok":
      return <SiTiktok className="h-4 w-4 text-primary" />;
    case "facebook":
      return <SiFacebook className="h-4 w-4 text-blue-500" />;
    case "youtube":
      return <SiYoutube className="h-4 w-4 text-red-500" />;
    case "spotify":
      return <SiSpotify className="h-4 w-4 text-emerald-500" />;
    case "twitter":
      return <SiX className="h-3.5 w-3.5 text-foreground" />;
    case "pinterest":
      return <SiPinterest className="h-4 w-4 text-red-600" />;
    case "instagram":
      return <SiInstagram className="h-4 w-4 text-pink-500" />;
    case "reddit":
      return <SiReddit className="h-4 w-4 text-orange-500" />;
    case "threads":
      return <SiThreads className="h-4 w-4 text-foreground" />;
    case "terabox":
      return <HardDrive className="h-4 w-4 text-sky-500" />;
  }
}

export interface AdminDownloaderStatusPanelProps {
  value: Record<string, string> | null | undefined;
  savingPlatform?: DownloadPlatformId | null;
  disabled?: boolean;
  onChange: (next: UnavailableDownloadersMap, changedPlatform: DownloadPlatformId) => void;
}

export function AdminDownloaderStatusPanel({
  value,
  savingPlatform = null,
  disabled = false,
  onChange,
}: AdminDownloaderStatusPanelProps) {
  const statusMap = normalizeUnavailableDownloaders(value);
  const [drafts, setDrafts] = useState<Partial<Record<DownloadPlatformId, string>>>({});
  const unavailableCount = Object.keys(statusMap).length;

  const handleToggle = (platformId: DownloadPlatformId, markUnavailable: boolean) => {
    const next: UnavailableDownloadersMap = { ...statusMap };
    if (markUnavailable) {
      const existingDraft = drafts[platformId]?.trim();
      next[platformId] =
        existingDraft && existingDraft.length > 0
          ? existingDraft.slice(0, 60)
          : DEFAULT_UNAVAILABLE_DOWNLOADER_LABEL;
    } else {
      delete next[platformId];
    }
    onChange(next, platformId);
  };

  const handleApplyLabel = (platformId: DownloadPlatformId, rawLabel: string) => {
    const cleaned = rawLabel.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
    const label = cleaned || DEFAULT_UNAVAILABLE_DOWNLOADER_LABEL;
    setDrafts((prev) => ({ ...prev, [platformId]: label }));
    onChange({ ...statusMap, [platformId]: label }, platformId);
  };

  return (
    <Card className="rounded-2xl border-border bg-card">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
              <span>Choose Which Download Option Is Unavailable</span>
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              Turn on any downloader below that has an issue. HutaoTik will immediately show a warning label (e.g.{" "}
              <span className="font-semibold text-foreground">&ldquo;Problem · Not working properly&rdquo;</span> or{" "}
              <span className="font-semibold text-foreground">&ldquo;Broken&rdquo;</span>) next to its icon.
            </CardDescription>
          </div>
          <span
            className={`shrink-0 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold tabular-nums ${
              unavailableCount > 0
                ? "border-amber-500/40 bg-amber-500/15 text-amber-400"
                : "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
            }`}
          >
            {unavailableCount > 0 ? `${unavailableCount} flagged` : "All healthy"}
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {DOWNLOAD_PLATFORMS.map((item) => {
          const activeNotice = statusMap[item.id] ?? null;
          const isUnavailable = activeNotice !== null;
          const isSaving = savingPlatform === item.id;
          const draftValue = drafts[item.id] ?? activeNotice ?? DEFAULT_UNAVAILABLE_DOWNLOADER_LABEL;
          const isDraftDirty = isUnavailable && draftValue.trim() !== activeNotice;

          return (
            <div
              key={item.id}
              data-testid={`admin-downloader-status-${item.id}`}
              className={`rounded-xl border p-3 transition-colors ${
                isUnavailable
                  ? "border-amber-500/40 bg-amber-500/[0.06]"
                  : "border-border/80 bg-background/50"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      isUnavailable
                        ? "border-amber-500/40 bg-amber-500/15"
                        : "border-border/70 bg-secondary/70"
                    }`}
                  >
                    {renderPlatformIcon(item.id)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-foreground">{item.label}</span>
                      {isUnavailable ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate max-w-[180px]">{activeNotice}</span>
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-emerald-500/90">
                          Working normally
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{item.subtitle}</p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  ) : (
                    <Switch
                      aria-label={`Mark ${item.label} as unavailable`}
                      checked={isUnavailable}
                      disabled={disabled || savingPlatform !== null}
                      onCheckedChange={(checked) => handleToggle(item.id, checked)}
                    />
                  )}
                </div>
              </div>

              {isUnavailable && (
                <div className="mt-3 space-y-2 border-t border-amber-500/20 pt-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {UNAVAILABLE_STATUS_PRESETS.map((preset) => {
                      const selected = activeNotice === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={disabled || savingPlatform !== null}
                          onClick={() => handleApplyLabel(item.id, preset)}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                            selected
                              ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                              : "border-border/70 bg-background/70 text-muted-foreground hover:border-amber-500/40 hover:text-foreground"
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={draftValue}
                      maxLength={60}
                      disabled={disabled || savingPlatform !== null}
                      onChange={(e) =>
                        setDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyLabel(item.id, draftValue);
                        }
                      }}
                      placeholder="Custom status text (e.g. Broken, Problem…)"
                      className="h-8 text-xs bg-background/90"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant={isDraftDirty ? "default" : "outline"}
                      disabled={disabled || savingPlatform !== null || !isDraftDirty}
                      onClick={() => handleApplyLabel(item.id, draftValue)}
                      className="h-8 shrink-0 gap-1 px-2.5 text-xs font-bold"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
