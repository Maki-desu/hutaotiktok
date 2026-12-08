import { useState, type FormEvent } from "react";
import {
  BellRing,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Loader2,
  Megaphone,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatRelativeTime } from "@/lib/suggestions";
import type { CloudBroadcastAccent, CloudBroadcastKind } from "@/lib/cloud-broadcasts";

export interface AdminCloudBroadcastItem {
  id: string;
  kind: CloudBroadcastKind;
  versionName: string | null;
  title: string;
  message: string;
  accentType: CloudBroadcastAccent;
  actionUrl: string | null;
  sendPush: boolean;
  fcmDeliveredCount: number;
  fcmDeviceCount: number;
  createdAt: string;
}

export interface AdminCloudBroadcastPanelProps {
  kind: CloudBroadcastKind;
  onKindChange: (next: CloudBroadcastKind) => void;
  items: AdminCloudBroadcastItem[];
  storageSource: "database+mirror" | "mirror_fallback" | null;
  connectedUserStreams: number;
  sending: boolean;
  deletingId: string | null;
  onSend: (payload: {
    kind: CloudBroadcastKind;
    versionName?: string;
    title: string;
    message: string;
    accentType: CloudBroadcastAccent;
    actionUrl?: string;
    sendPush: boolean;
  }) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}

export function AdminCloudBroadcastPanel({
  kind,
  onKindChange,
  items,
  storageSource,
  connectedUserStreams,
  sending,
  deletingId,
  onSend,
  onDelete,
}: AdminCloudBroadcastPanelProps) {
  const [versionName, setVersionName] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [accentType, setAccentType] = useState<CloudBroadcastAccent>("update");
  const [actionUrl, setActionUrl] = useState("");
  const [sendPush, setSendPush] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSwitchKind = (next: CloudBroadcastKind) => {
    onKindChange(next);
    setAccentType(next === "update" ? "update" : "info");
    setLocalError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    const trimmedTitle = title.trim();
    const trimmedMessage = message.trim();
    const trimmedUrl = actionUrl.trim();

    if (!trimmedTitle) {
      setLocalError("Enter a clear title for users.");
      return;
    }
    if (!trimmedMessage) {
      setLocalError("Enter the update message or announcement text.");
      return;
    }
    if (trimmedUrl && !trimmedUrl.startsWith("https://")) {
      setLocalError("Optional link must start with https://");
      return;
    }

    const ok = await onSend({
      kind,
      versionName: kind === "update" ? versionName.trim() || undefined : undefined,
      title: trimmedTitle,
      message: trimmedMessage,
      accentType,
      actionUrl: trimmedUrl || undefined,
      sendPush,
    });

    if (ok) {
      setTitle("");
      setMessage("");
      setActionUrl("");
      if (kind === "update") setVersionName("");
    }
  };

  const handleReuse = (item: AdminCloudBroadcastItem) => {
    onKindChange(item.kind);
    setVersionName(item.versionName ?? "");
    setTitle(item.title);
    setMessage(item.message);
    setAccentType(item.accentType);
    setActionUrl(item.actionUrl ?? "");
    setSendPush(true);
    setLocalError(null);
  };

  const filteredCount = {
    updates: items.filter((item) => item.kind === "update").length,
    announcements: items.filter((item) => item.kind === "announcement").length,
  };

  return (
    <div className="space-y-4">
      <Card
        data-testid="admin-cloud-broadcast-card"
        className="rounded-2xl border-border/80 bg-card shadow-none"
      >
        <CardHeader className="pb-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base font-bold">
              <Cloud className="h-4 w-4 text-primary shrink-0" />
              OPT Cloud Broadcasts
            </CardTitle>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <span
                className={`h-2 w-2 rounded-full ${
                  storageSource === "mirror_fallback"
                    ? "bg-amber-400"
                    : "bg-emerald-400"
                }`}
              />
              {storageSource === "mirror_fallback"
                ? "Cloud Mirror Active (DB-Independent)"
                : "Database + Cloud Mirror Ready"}
              {connectedUserStreams > 0 && (
                <span className="font-mono text-foreground/80">
                  · {connectedUserStreams} live
                </span>
              )}
            </span>
          </div>
          <CardDescription className="text-xs leading-relaxed">
            Delivered over the cloud with push alerts and saved permanently in each user&apos;s OPT dropdown — stays visible on their device even if your database is deleted or offline.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border/80 bg-background/60 p-1">
            <button
              type="button"
              data-testid="admin-cloud-mode-update"
              onClick={() => handleSwitchKind("update")}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                kind === "update"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Cloud Update</span>
            </button>
            <button
              type="button"
              data-testid="admin-cloud-mode-announcement"
              onClick={() => handleSwitchKind("announcement")}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                kind === "announcement"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Megaphone className="h-3.5 w-3.5 shrink-0" />
              <span>Local Announcement</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {kind === "update" && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cloud-version-name" className="text-xs">
                    Version Name (optional)
                  </Label>
                  <Input
                    id="cloud-version-name"
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                    placeholder="e.g. 1.2.43"
                    maxLength={32}
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cloud-action-url" className="text-xs">
                    Download / Update Link (optional HTTPS)
                  </Label>
                  <Input
                    id="cloud-action-url"
                    type="url"
                    value={actionUrl}
                    onChange={(e) => setActionUrl(e.target.value)}
                    placeholder="https://github.com/..."
                    maxLength={2048}
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="cloud-broadcast-title" className="text-xs">
                  {kind === "update" ? "Update Title" : "Announcement Title"}
                </Label>
                <Input
                  id="cloud-broadcast-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    kind === "update"
                      ? "e.g. New HutaoTik Update Available"
                      : "e.g. New Database Link / Maintenance Notice"
                  }
                  maxLength={120}
                  required
                  className="h-9 rounded-xl text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Style</Label>
                <Select
                  value={accentType}
                  onValueChange={(v) => setAccentType(v as CloudBroadcastAccent)}
                >
                  <SelectTrigger className="h-9 rounded-xl text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="update">Update (Primary)</SelectItem>
                    <SelectItem value="info">Info (Sky Blue)</SelectItem>
                    <SelectItem value="warning">Warning (Amber)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {kind === "announcement" && (
              <div className="space-y-1.5">
                <Label htmlFor="cloud-announcement-url" className="text-xs">
                  Optional Link (HTTPS)
                </Label>
                <Input
                  id="cloud-announcement-url"
                  type="url"
                  value={actionUrl}
                  onChange={(e) => setActionUrl(e.target.value)}
                  placeholder="https://discord.gg/..."
                  maxLength={2048}
                  className="h-9 rounded-xl text-xs"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="cloud-broadcast-message" className="text-xs">
                {kind === "update" ? "Update Message & Instructions" : "Announcement Message"}
              </Label>
              <Textarea
                id="cloud-broadcast-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                maxLength={3000}
                required
                placeholder={
                  kind === "update"
                    ? "Write update notes or download instructions. This saves permanently inside every user's OPT dropdown even if your database goes offline."
                    : "Write an announcement that saves locally on each user's device until they delete it."
                }
                className="rounded-xl text-xs leading-relaxed"
              />
              <p className="text-right font-mono text-[10px] text-muted-foreground tabular-nums">
                {message.length}/3000
              </p>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border/80 bg-background/50 px-3 py-2.5">
              <div className="space-y-0.5 pr-3">
                <Label
                  htmlFor="cloud-send-push-switch"
                  className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
                >
                  <BellRing className="h-3.5 w-3.5 text-primary" />
                  Send Push Notification
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Alerts active users immediately and saves permanently into their OPT menu.
                </p>
              </div>
              <Switch
                id="cloud-send-push-switch"
                checked={sendPush}
                onCheckedChange={setSendPush}
              />
            </div>

            {/* Live User OPT Preview */}
            {(title.trim() || message.trim()) && (
              <div className="rounded-xl border border-border/80 bg-background/60 p-3 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  User OPT Dropdown Preview
                </p>
                <div className="border-l-2 border-l-primary pl-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    {kind === "update" && versionName.trim() && (
                      <span className="font-mono font-bold text-primary">
                        {versionName.trim().startsWith("v")
                          ? versionName.trim()
                          : `v${versionName.trim()}`}
                      </span>
                    )}
                    <span>Saved locally on user device</span>
                  </div>
                  <p className="text-xs font-bold text-foreground">
                    {title.trim() || "Untitled"}
                  </p>
                  <p className="whitespace-pre-wrap text-[11px] text-muted-foreground">
                    {message.trim() || "Message preview…"}
                  </p>
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground">
                      <Trash2 className="h-2.5 w-2.5" />
                      {kind === "update"
                        ? "Delete this if you've updated to the new version"
                        : "Delete"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {localError && (
              <p role="alert" className="text-xs text-destructive">
                {localError}
              </p>
            )}

            <Button
              type="submit"
              disabled={sending}
              data-testid="admin-send-cloud-broadcast-btn"
              className="h-10 w-full gap-2 rounded-xl text-xs font-bold"
            >
              {sending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sending to Cloud &amp; Pushing…
                </>
              ) : kind === "update" ? (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send Cloud Update + Push Notification
                </>
              ) : (
                <>
                  <Megaphone className="h-3.5 w-3.5" />
                  Send Local Announcement + Push Notification
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Sent History */}
      <Card className="rounded-2xl border-border/80 bg-card shadow-none">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm font-bold">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Active Cloud Feed ({items.length})
            </CardTitle>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {filteredCount.updates} updates · {filteredCount.announcements} announcements
            </span>
          </div>
          <CardDescription className="text-xs">
            New devices sync from this resilient cloud feed. Deleting an entry here stops future devices from receiving it; devices that already saved it keep their local copy until the user deletes it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/80 px-4 py-6 text-center text-xs text-muted-foreground">
              No cloud updates or local announcements sent yet.
            </p>
          ) : (
            <div className="divide-y divide-border/70">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        className={`font-semibold ${
                          item.kind === "update" ? "text-primary" : "text-sky-400"
                        }`}
                      >
                        {item.kind === "update" ? "Cloud Update" : "Local Announcement"}
                      </span>
                      {item.versionName && (
                        <>
                          <span>·</span>
                          <span className="font-mono font-semibold text-foreground">
                            v{item.versionName.replace(/^v/i, "")}
                          </span>
                        </>
                      )}
                      <span>·</span>
                      <span>{formatRelativeTime(item.createdAt)}</span>
                      {item.sendPush && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-0.5 text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            Push
                            {item.fcmDeviceCount > 0
                              ? ` (${item.fcmDeliveredCount}/${item.fcmDeviceCount})`
                              : ""}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-xs font-bold text-foreground break-words">
                      {item.title}
                    </p>
                    <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground line-clamp-3">
                      {item.message}
                    </p>
                    {item.actionUrl && (
                      <a
                        href={item.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span className="truncate max-w-[260px]">{item.actionUrl}</span>
                      </a>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Load into composer"
                      onClick={() => handleReuse(item)}
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={deletingId === item.id}
                      title="Remove from cloud feed"
                      onClick={() => void onDelete(item.id)}
                      className="h-7 w-7 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                    >
                      {deletingId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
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
