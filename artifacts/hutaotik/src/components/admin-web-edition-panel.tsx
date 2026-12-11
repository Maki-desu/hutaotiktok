import { useEffect, useRef, useState } from "react";
import type { WebAdMode, WebSponsorAd } from "@workspace/api-client-react";
import {
  Check,
  Clock,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Link2,
  Loader2,
  Megaphone,
  Plus,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { apiUrl } from "@/lib/api-url";
import {
  RENDER_WEB_ORIGIN,
  WEB_AD_MAX_ALLOWED_SECONDS,
  WEB_AD_MIN_ALLOWED_SECONDS,
  clampWebAdDuration,
  sanitizeWebUrl,
} from "@/lib/web-edition";

export interface WebEditionSettingsPayload {
  webAppDownloadUrl: string | null;
  webAdsEnabled: boolean;
  webAdMinSeconds: number;
  webAdMaxSeconds: number;
  webAdNetworkUrl: string | null;
  webAdMode: WebAdMode;
  webSponsorAds: WebSponsorAd[];
}

export interface AdminWebEditionPanelProps {
  value: WebEditionSettingsPayload;
  latestReleaseVersion?: string | null;
  saving?: boolean;
  getUploadHeaders: () => Record<string, string>;
  onSave: (next: WebEditionSettingsPayload) => Promise<void> | void;
}

function resolvePreviewUrl(url: string): string {
  if (url.startsWith("/api/uploads/")) return apiUrl(url);
  return url;
}

export function AdminWebEditionPanel({
  value,
  latestReleaseVersion,
  saving = false,
  getUploadHeaders,
  onSave,
}: AdminWebEditionPanelProps) {
  const [appUrl, setAppUrl] = useState(value.webAppDownloadUrl ?? "");
  const [adsEnabled, setAdsEnabled] = useState(value.webAdsEnabled !== false);
  const [minSec, setMinSec] = useState(String(value.webAdMinSeconds ?? 10));
  const [maxSec, setMaxSec] = useState(String(value.webAdMaxSeconds ?? 30));
  const [networkUrl, setNetworkUrl] = useState(value.webAdNetworkUrl ?? "");
  const [adMode, setAdMode] = useState<WebAdMode>(value.webAdMode ?? "both");
  const [sponsors, setSponsors] = useState<WebSponsorAd[]>(value.webSponsorAds ?? []);

  // New sponsor form
  const [newTitle, setNewTitle] = useState("");
  const [newSubtitle, setNewSubtitle] = useState("");
  const [newMediaType, setNewMediaType] = useState<"image" | "video">("image");
  const [newMediaUrl, setNewMediaUrl] = useState("");
  const [newClickUrl, setNewClickUrl] = useState("");
  const [newCtaLabel, setNewCtaLabel] = useState("");
  const [newDuration, setNewDuration] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAppUrl(value.webAppDownloadUrl ?? "");
    setAdsEnabled(value.webAdsEnabled !== false);
    setMinSec(String(value.webAdMinSeconds ?? 10));
    setMaxSec(String(value.webAdMaxSeconds ?? 30));
    setNetworkUrl(value.webAdNetworkUrl ?? "");
    setAdMode(value.webAdMode ?? "both");
    setSponsors(value.webSponsorAds ?? []);
  }, [
    value.webAppDownloadUrl,
    value.webAdsEnabled,
    value.webAdMinSeconds,
    value.webAdMaxSeconds,
    value.webAdNetworkUrl,
    value.webAdMode,
    value.webSponsorAds,
  ]);

  const buildPayload = (overrides?: {
    sponsors?: WebSponsorAd[];
    adsEnabled?: boolean;
  }): WebEditionSettingsPayload | null => {
    const trimmedApp = appUrl.trim();
    if (trimmedApp && !sanitizeWebUrl(trimmedApp)) {
      setLocalError("Custom App Download URL must start with https:// or http://.");
      return null;
    }
    const trimmedNet = networkUrl.trim();
    if (trimmedNet && !sanitizeWebUrl(trimmedNet)) {
      setLocalError("Third-party Ad Network URL must start with https:// or http://.");
      return null;
    }

    const clampedMin = clampWebAdDuration(Number(minSec), WEB_AD_MIN_ALLOWED_SECONDS);
    const clampedMax = Math.max(
      clampedMin,
      clampWebAdDuration(Number(maxSec), WEB_AD_MAX_ALLOWED_SECONDS),
    );
    setMinSec(String(clampedMin));
    setMaxSec(String(clampedMax));
    setLocalError(null);

    return {
      webAppDownloadUrl: trimmedApp || null,
      webAdsEnabled: overrides?.adsEnabled ?? adsEnabled,
      webAdMinSeconds: clampedMin,
      webAdMaxSeconds: clampedMax,
      webAdNetworkUrl: trimmedNet || null,
      webAdMode: adMode,
      webSponsorAds: overrides?.sponsors ?? sponsors,
    };
  };

  const handleToggleWebAds = async (nextEnabled: boolean) => {
    setAdsEnabled(nextEnabled);
    const payload = buildPayload({ adsEnabled: nextEnabled });
    if (!payload) return;
    await onSave(payload);
  };

  const handleSaveSettings = async () => {
    const payload = buildPayload();
    if (!payload) return;
    await onSave(payload);
  };

  const handleUploadFile = async (file: File) => {
    setUploadingMedia(true);
    setLocalError(null);
    try {
      const formData = new FormData();
      formData.append("media", file);
      const res = await fetch(apiUrl("/api/admin/upload-ad-media"), {
        method: "POST",
        headers: getUploadHeaders(),
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        mediaType?: "image" | "video";
        error?: string;
      };
      if (!res.ok || !data.url) {
        throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
      }
      setNewMediaUrl(data.url);
      if (data.mediaType === "video" || data.mediaType === "image") {
        setNewMediaType(data.mediaType);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Could not upload ad media.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleAddSponsor = async () => {
    const title = newTitle.trim();
    const mediaUrl = newMediaUrl.trim();
    if (!title) {
      setLocalError("Enter a title for the sponsor ad.");
      return;
    }
    if (!sanitizeWebUrl(mediaUrl, { allowRelativeUploads: true })) {
      setLocalError("Upload an image/video or enter a valid http(s) media URL.");
      return;
    }
    const trimmedClick = newClickUrl.trim();
    if (trimmedClick && !sanitizeWebUrl(trimmedClick)) {
      setLocalError("Sponsor click-through URL must be a valid http(s) link.");
      return;
    }
    const parsedDur = newDuration.trim() ? Number(newDuration.trim()) : undefined;
    const durationSeconds =
      parsedDur !== undefined && Number.isFinite(parsedDur)
        ? clampWebAdDuration(parsedDur, 15)
        : undefined;

    const newItem: WebSponsorAd = {
      id: `ad_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: title.slice(0, 80),
      ...(newSubtitle.trim() ? { subtitle: newSubtitle.trim().slice(0, 160) } : {}),
      mediaType: newMediaType,
      mediaUrl,
      ...(newCtaLabel.trim() ? { ctaLabel: newCtaLabel.trim().slice(0, 40) } : {}),
      ...(trimmedClick ? { clickUrl: trimmedClick } : {}),
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
      enabled: true,
    };

    const nextSponsors = [newItem, ...sponsors];
    const payload = buildPayload({ sponsors: nextSponsors });
    if (!payload) return;

    setSponsors(nextSponsors);
    setNewTitle("");
    setNewSubtitle("");
    setNewMediaUrl("");
    setNewClickUrl("");
    setNewCtaLabel("");
    setNewDuration("");
    await onSave(payload);
  };

  const handleToggleSponsor = async (id: string, enabled: boolean) => {
    const nextSponsors = sponsors.map((ad) => (ad.id === id ? { ...ad, enabled } : ad));
    const payload = buildPayload({ sponsors: nextSponsors });
    if (!payload) return;
    setSponsors(nextSponsors);
    await onSave(payload);
  };

  const handleDeleteSponsor = async (id: string) => {
    const nextSponsors = sponsors.filter((ad) => ad.id !== id);
    const payload = buildPayload({ sponsors: nextSponsors });
    if (!payload) return;
    setSponsors(nextSponsors);
    await onSave(payload);
  };

  const activeSponsorCount = sponsors.filter((s) => s.enabled).length;

  return (
    <div className="space-y-4" data-testid="admin-web-edition-panel">
      {/* Live Render Web Edition Card */}
      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Globe className="h-4 w-4 shrink-0 text-primary" />
                <span>Web Edition &amp; Pre-Download Ads</span>
              </CardTitle>
              <CardDescription className="text-xs leading-relaxed">
                Controls the browser version hosted on Render (TaoTools removed, full-app banner,
                and 10–30s ads before every download). The Android APK stays 100% ad-free.
              </CardDescription>
            </div>
            <a
              href={RENDER_WEB_ORIGIN}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-primary/35 bg-primary/10 px-2.5 text-[11px] font-bold text-primary hover:bg-primary/20"
            >
              <span>Open Web</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {localError && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {localError}
            </div>
          )}

          {/* Master Toggle: Turn Web Download Ads ON / OFF */}
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
              adsEnabled
                ? "border-primary/35 bg-primary/[0.06]"
                : "border-border/80 bg-background/60"
            }`}
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-foreground">Web Download Ads</span>
                <span
                  data-testid="admin-web-ads-status"
                  className={`text-[10px] font-bold uppercase tracking-wider ${
                    adsEnabled ? "text-primary" : "text-emerald-400"
                  }`}
                >
                  {adsEnabled ? "ON" : "OFF"}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {adsEnabled
                  ? "Web visitors see a 10–30s ad countdown before each download. Turn off anytime for instant ad-free web downloads."
                  : "Ads are turned OFF on HutaoTik Web. Visitors download immediately without any countdown (your saved ad settings are kept)."}
              </p>
            </div>
            <Switch
              id="admin-web-ads-enabled-switch"
              data-testid="admin-web-ads-enabled-switch"
              aria-label="Enable pre-download ads on HutaoTik Web"
              checked={adsEnabled}
              disabled={saving}
              onCheckedChange={(checked) => void handleToggleWebAds(checked)}
            />
          </div>

          {/* APK Download Link Override */}
          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Smartphone className="h-3.5 w-3.5 text-primary" />
                <span>&ldquo;Download the App&rdquo; Link Override</span>
              </label>
              <span className="text-[11px] text-muted-foreground">
                {latestReleaseVersion
                  ? `Auto fallback: Latest APK v${latestReleaseVersion}`
                  : "Auto fallback: Latest APK from Updates"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Input
                value={appUrl}
                onChange={(e) => setAppUrl(e.target.value)}
                placeholder="Leave empty to auto-use latest APK release (or paste custom https://... link)"
                className="h-9 text-xs bg-background/90"
              />
              {appUrl && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setAppUrl("")}
                  className="h-9 shrink-0 px-2.5 text-xs"
                >
                  Auto
                </Button>
              )}
            </div>
          </div>

          {/* Ad Timer Bounds + Ad Source Mode */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" />
                <span>Ad Countdown Range (10–30s)</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                    Min (sec)
                  </span>
                  <Input
                    type="number"
                    min={WEB_AD_MIN_ALLOWED_SECONDS}
                    max={WEB_AD_MAX_ALLOWED_SECONDS}
                    value={minSec}
                    onChange={(e) => setMinSec(e.target.value)}
                    className="h-9 text-xs bg-background/90 font-mono"
                  />
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                    Max (sec)
                  </span>
                  <Input
                    type="number"
                    min={WEB_AD_MIN_ALLOWED_SECONDS}
                    max={WEB_AD_MAX_ALLOWED_SECONDS}
                    value={maxSec}
                    onChange={(e) => setMaxSec(e.target.value)}
                    className="h-9 text-xs bg-background/90 font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Megaphone className="h-3.5 w-3.5 text-primary" />
                <span>Ad Rotation Mode</span>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "both", label: "Both" },
                    { id: "sponsors", label: "Sponsors" },
                    { id: "network", label: "Network" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setAdMode(option.id)}
                    className={`h-9 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                      adMode === option.id
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border/80 bg-background/70 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">
                Falls back to built-in HutaoTik App Promo if no active ad is set.
              </p>
            </div>
          </div>

          {/* Third-Party Ad Network Embed URL */}
          <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3.5">
            <label className="flex items-center gap-1.5 text-xs font-bold text-foreground">
              <Link2 className="h-3.5 w-3.5 text-primary" />
              <span>Third-Party Ad Network Embed URL (Optional)</span>
            </label>
            <Input
              value={networkUrl}
              onChange={(e) => setNetworkUrl(e.target.value)}
              placeholder="https://... (rendered safely inside a sandboxed ad frame)"
              className="h-9 text-xs bg-background/90"
            />
          </div>

          <Button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveSettings()}
            data-testid="admin-web-edition-save-btn"
            className="h-10 w-full gap-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            <span>Save Web Edition Settings</span>
          </Button>
        </CardContent>
      </Card>

      {/* Custom Sponsor Ads Manager */}
      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Film className="h-4 w-4 shrink-0 text-primary" />
                <span>Custom Sponsor Ads</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Upload or link sponsor images &amp; videos that rotate during every Web download countdown.
              </CardDescription>
            </div>
            <span className="rounded-lg border border-primary/35 bg-primary/10 px-2 py-1 font-mono text-[11px] font-bold text-primary tabular-nums">
              {activeSponsorCount} active
            </span>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Add New Sponsor Ad Form */}
          <div className="space-y-3 rounded-xl border border-border/80 bg-background/50 p-3.5">
            <p className="text-xs font-bold text-foreground">Add New Sponsor Creative</p>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Sponsor title (required)"
                maxLength={80}
                className="h-9 text-xs bg-background/90"
              />
              <Input
                value={newSubtitle}
                onChange={(e) => setNewSubtitle(e.target.value)}
                placeholder="Short tagline (optional)"
                maxLength={160}
                className="h-9 text-xs bg-background/90"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border/80 bg-background/80 p-0.5">
                <button
                  type="button"
                  onClick={() => setNewMediaType("image")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    newMediaType === "image"
                      ? "bg-primary/20 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  Image
                </button>
                <button
                  type="button"
                  onClick={() => setNewMediaType("video")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    newMediaType === "video"
                      ? "bg-primary/20 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Film className="h-3.5 w-3.5" />
                  Video
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) void handleUploadFile(picked);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploadingMedia}
                onClick={() => fileInputRef.current?.click()}
                className="h-8 gap-1.5 text-xs font-semibold cursor-pointer"
              >
                {uploadingMedia ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>Upload Image / Video</span>
              </Button>
            </div>

            <Input
              value={newMediaUrl}
              onChange={(e) => setNewMediaUrl(e.target.value)}
              placeholder="Media URL (https://... or uploaded /api/uploads/...)"
              className="h-9 text-xs bg-background/90"
            />

            <div className="grid gap-2.5 sm:grid-cols-3">
              <Input
                value={newClickUrl}
                onChange={(e) => setNewClickUrl(e.target.value)}
                placeholder="Click URL (optional)"
                className="h-9 text-xs bg-background/90 sm:col-span-1"
              />
              <Input
                value={newCtaLabel}
                onChange={(e) => setNewCtaLabel(e.target.value)}
                placeholder="Button text (e.g. Visit)"
                maxLength={40}
                className="h-9 text-xs bg-background/90"
              />
              <Input
                type="number"
                min={WEB_AD_MIN_ALLOWED_SECONDS}
                max={WEB_AD_MAX_ALLOWED_SECONDS}
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                placeholder="Duration 10–30s (auto)"
                className="h-9 text-xs bg-background/90 font-mono"
              />
            </div>

            <Button
              type="button"
              disabled={saving || uploadingMedia}
              onClick={() => void handleAddSponsor()}
              data-testid="admin-add-sponsor-ad-btn"
              className="h-9 w-full gap-1.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Sponsor Ad</span>
            </Button>
          </div>

          {/* Existing Sponsor Ads List */}
          {sponsors.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border/80 py-6 text-center text-xs text-muted-foreground">
              No custom sponsor ads yet. While empty, Web Edition shows your Ad Network slot (if set)
              or the built-in HutaoTik App Promo.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sponsors.map((ad) => (
                <div
                  key={ad.id}
                  data-testid={`admin-sponsor-ad-${ad.id}`}
                  className={`flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border p-3 ${
                    ad.enabled
                      ? "border-primary/30 bg-primary/[0.04]"
                      : "border-border/70 bg-background/40 opacity-70"
                  }`}
                >
                  <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-black/50 flex items-center justify-center">
                    {ad.mediaType === "video" ? (
                      <video
                        src={resolvePreviewUrl(ad.mediaUrl)}
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <img
                        src={resolvePreviewUrl(ad.mediaUrl)}
                        alt={ad.title}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-foreground truncate">{ad.title}</span>
                      <span className="rounded-md border border-border/70 bg-secondary/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                        {ad.mediaType}
                      </span>
                      {ad.durationSeconds && (
                        <span className="font-mono text-[10px] font-semibold text-primary">
                          {ad.durationSeconds}s
                        </span>
                      )}
                    </div>
                    {ad.subtitle && (
                      <p className="text-[11px] text-muted-foreground truncate">{ad.subtitle}</p>
                    )}
                    {ad.clickUrl && (
                      <p className="text-[10px] text-primary/85 truncate">{ad.clickUrl}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                    <Switch
                      aria-label={`Enable sponsor ad ${ad.title}`}
                      checked={ad.enabled}
                      disabled={saving}
                      onCheckedChange={(checked) => void handleToggleSponsor(ad.id, checked)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={saving}
                      onClick={() => void handleDeleteSponsor(ad.id)}
                      aria-label={`Delete sponsor ad ${ad.title}`}
                      className="h-8 w-8 text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
