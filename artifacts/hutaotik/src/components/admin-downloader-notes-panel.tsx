import { useState, type ReactNode } from "react";
import {
  Check,
  HardDrive,
  Info,
  Loader2,
  Pencil,
  Sparkles,
  StickyNote,
  Trash2,
} from "lucide-react";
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
import { Button } from "@/components/ui/button";
import {
  DEFAULT_DOWNLOADER_NOTE_TEMPLATES,
  DOWNLOADER_NOTE_MAX_LENGTH,
  DOWNLOAD_PLATFORMS,
  countActiveDownloaderNotes,
  normalizeDownloaderNotes,
  type DownloadPlatformId,
  type DownloaderNotesMap,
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

export interface AdminDownloaderNotesPanelProps {
  value: Record<string, { enabled?: boolean; text?: string } | null | undefined> | null | undefined;
  savingPlatform?: DownloadPlatformId | null;
  disabled?: boolean;
  onChange: (next: DownloaderNotesMap, changedPlatform: DownloadPlatformId) => void;
}

export function AdminDownloaderNotesPanel({
  value,
  savingPlatform = null,
  disabled = false,
  onChange,
}: AdminDownloaderNotesPanelProps) {
  const notesMap = normalizeDownloaderNotes(value);
  const [expandedId, setExpandedId] = useState<DownloadPlatformId | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<DownloadPlatformId, string>>>({});
  const [enableOnSave, setEnableOnSave] = useState<Partial<Record<DownloadPlatformId, boolean>>>({});
  const activeCount = countActiveDownloaderNotes(notesMap);

  const openEditor = (platformId: DownloadPlatformId, shouldEnableOnSave?: boolean) => {
    const existing = notesMap[platformId];
    setDrafts((prev) => ({
      ...prev,
      [platformId]: prev[platformId] ?? existing?.text ?? "",
    }));
    if (shouldEnableOnSave !== undefined) {
      setEnableOnSave((prev) => ({ ...prev, [platformId]: shouldEnableOnSave }));
    } else if (existing) {
      setEnableOnSave((prev) => ({ ...prev, [platformId]: existing.enabled }));
    } else {
      setEnableOnSave((prev) => ({ ...prev, [platformId]: true }));
    }
    setExpandedId(platformId);
  };

  const handleToggle = (platformId: DownloadPlatformId, checked: boolean) => {
    const existing = notesMap[platformId];
    const draftText = (drafts[platformId] ?? existing?.text ?? "").trim();

    if (checked && !draftText) {
      openEditor(platformId, true);
      return;
    }

    if (!existing && !checked) {
      setEnableOnSave((prev) => ({ ...prev, [platformId]: false }));
      return;
    }

    const nextText = (existing?.text ?? draftText).slice(0, DOWNLOADER_NOTE_MAX_LENGTH);
    if (!nextText) return;

    const next: DownloaderNotesMap = {
      ...notesMap,
      [platformId]: {
        enabled: checked,
        text: nextText,
      },
    };
    setEnableOnSave((prev) => ({ ...prev, [platformId]: checked }));
    onChange(next, platformId);
  };

  const handleSaveNote = (platformId: DownloadPlatformId) => {
    const rawDraft = drafts[platformId] ?? notesMap[platformId]?.text ?? "";
    const cleaned = rawDraft
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, DOWNLOADER_NOTE_MAX_LENGTH);

    if (!cleaned) return;

    const existing = notesMap[platformId];
    const desiredEnabled = enableOnSave[platformId] ?? existing?.enabled ?? true;
    const next: DownloaderNotesMap = {
      ...notesMap,
      [platformId]: {
        enabled: desiredEnabled,
        text: cleaned,
      },
    };
    setDrafts((prev) => ({ ...prev, [platformId]: cleaned }));
    onChange(next, platformId);
  };

  const handleClearNote = (platformId: DownloadPlatformId) => {
    const next: DownloaderNotesMap = { ...notesMap };
    delete next[platformId];
    setDrafts((prev) => {
      const copy = { ...prev };
      delete copy[platformId];
      return copy;
    });
    setEnableOnSave((prev) => {
      const copy = { ...prev };
      delete copy[platformId];
      return copy;
    });
    if (expandedId === platformId) {
      setExpandedId(null);
    }
    onChange(next, platformId);
  };

  return (
    <Card
      data-testid="admin-downloader-notes-panel"
      className="rounded-2xl border-border bg-card"
    >
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <StickyNote className="h-4 w-4 shrink-0 text-sky-400" />
              <span>Download Section Notes &amp; Guides</span>
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              Add helpful reminders or step-by-step notes for any download option. When turned{" "}
              <span className="font-semibold text-foreground">ON</span>, users see your note
              immediately whenever they choose that downloader. Turning it{" "}
              <span className="font-semibold text-foreground">OFF</span> hides it without erasing
              your saved text.
            </CardDescription>
          </div>
          <span
            data-testid="admin-downloader-notes-count"
            className={`shrink-0 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold tabular-nums ${
              activeCount > 0
                ? "border-sky-500/40 bg-sky-500/15 text-sky-400"
                : "border-border bg-secondary/70 text-muted-foreground"
            }`}
          >
            {activeCount > 0 ? `${activeCount} active` : "All off"}
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {DOWNLOAD_PLATFORMS.map((item) => {
          const savedEntry = notesMap[item.id] ?? null;
          const isEnabled = Boolean(savedEntry?.enabled && savedEntry.text);
          const hasSavedText = Boolean(savedEntry?.text);
          const isExpanded = expandedId === item.id;
          const isSaving = savingPlatform === item.id;
          const draftValue = drafts[item.id] ?? savedEntry?.text ?? "";
          const trimmedDraft = draftValue.trim();
          const willEnableOnSave = enableOnSave[item.id] ?? savedEntry?.enabled ?? true;
          const isDraftDirty =
            trimmedDraft.length > 0 &&
            (trimmedDraft !== (savedEntry?.text ?? "") ||
              willEnableOnSave !== (savedEntry?.enabled ?? false));

          return (
            <div
              key={item.id}
              data-testid={`admin-downloader-note-${item.id}`}
              className={`rounded-xl border p-3 transition-colors ${
                isEnabled
                  ? "border-sky-500/40 bg-sky-500/[0.06]"
                  : "border-border/80 bg-background/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      isEnabled
                        ? "border-sky-500/40 bg-sky-500/15"
                        : "border-border/70 bg-secondary/70"
                    }`}
                  >
                    {renderPlatformIcon(item.id)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-foreground">{item.label}</span>
                      {isEnabled ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-400">
                          <Info className="h-2.5 w-2.5 shrink-0" />
                          <span>Visible to users</span>
                        </span>
                      ) : hasSavedText ? (
                        <span className="rounded-md border border-border bg-secondary/80 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          Saved · Hidden
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium text-muted-foreground/80">
                          No note
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {hasSavedText ? savedEntry!.text : item.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={isExpanded ? "secondary" : "outline"}
                    disabled={disabled || savingPlatform !== null}
                    onClick={() => {
                      if (isExpanded) {
                        setExpandedId(null);
                      } else {
                        openEditor(item.id);
                      }
                    }}
                    data-testid={`admin-downloader-note-edit-${item.id}`}
                    className="h-7 gap-1 rounded-lg px-2 text-[11px] font-semibold"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>{isExpanded ? "Close" : hasSavedText ? "Edit" : "Add note"}</span>
                  </Button>
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  ) : (
                    <Switch
                      aria-label={`Show note for ${item.label}`}
                      data-testid={`admin-downloader-note-toggle-${item.id}`}
                      checked={isEnabled}
                      disabled={disabled || savingPlatform !== null}
                      onCheckedChange={(checked) => handleToggle(item.id, checked)}
                    />
                  )}
                </div>
              </div>

              {isExpanded && (
                <div className="mt-3 space-y-2.5 border-t border-border/60 pt-2.5">
                  {!hasSavedText && (
                    <p className="text-[11px] text-sky-400/90">
                      Write a reminder explaining how {item.label} downloads work, or load a starter
                      tip below.
                    </p>
                  )}
                  <textarea
                    value={draftValue}
                    maxLength={DOWNLOADER_NOTE_MAX_LENGTH}
                    rows={3}
                    disabled={disabled || savingPlatform !== null}
                    aria-label={`Note text for ${item.label}`}
                    data-testid={`admin-downloader-note-input-${item.id}`}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    placeholder={`e.g. ${DEFAULT_DOWNLOADER_NOTE_TEMPLATES[item.id]}`}
                    className="w-full resize-y rounded-xl border border-input bg-background/90 px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={disabled || savingPlatform !== null}
                        onClick={() =>
                          setDrafts((prev) => ({
                            ...prev,
                            [item.id]: DEFAULT_DOWNLOADER_NOTE_TEMPLATES[item.id],
                          }))
                        }
                        data-testid={`admin-downloader-note-template-${item.id}`}
                        className="h-7 gap-1 rounded-lg px-2 text-[11px] font-semibold"
                      >
                        <Sparkles className="h-3 w-3 text-sky-400" />
                        <span>Use starter tip</span>
                      </Button>
                      {hasSavedText && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={disabled || savingPlatform !== null}
                          onClick={() => handleClearNote(item.id)}
                          data-testid={`admin-downloader-note-clear-${item.id}`}
                          className="h-7 gap-1 rounded-lg px-2 text-[11px] font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </Button>
                      )}
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {draftValue.length}/{DOWNLOADER_NOTE_MAX_LENGTH}
                      </span>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant={isDraftDirty ? "default" : "outline"}
                      disabled={disabled || savingPlatform !== null || !isDraftDirty}
                      onClick={() => handleSaveNote(item.id)}
                      data-testid={`admin-downloader-note-save-${item.id}`}
                      className="h-8 gap-1 rounded-lg px-3 text-xs font-bold"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>
                        {!hasSavedText && willEnableOnSave ? "Save & Turn On" : "Save Note"}
                      </span>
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
