import { useCallback, useEffect, useState } from "react";
import {
  BellRing,
  CalendarClock,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
  Vote,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiUrl } from "@/lib/api-url";
import {
  calculateOptionPercent,
  createAdminPoll,
  deleteAdminPoll,
  fetchAdminPolls,
  getPollStatusBadge,
  notifyAdminPoll,
  updateAdminPoll,
  type LobbyPoll,
} from "@/lib/polls";
import { useToast } from "@/hooks/use-toast";

interface DraftOption {
  id: string;
  label: string;
  imageUrl: string;
  uploading?: boolean;
}

function makeDraftOption(index: number): DraftOption {
  return {
    id: `opt_${Date.now()}_${index}`,
    label: "",
    imageUrl: "",
  };
}

function toIsoOrNull(localDatetime: string): string | null {
  const trimmed = localDatetime.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function AdminPollsPanel({
  adminToken = "",
  getAdminHeaders,
}: {
  adminToken?: string;
  getAdminHeaders?: (includeJson?: boolean) => Record<string, string>;
}) {
  const { toast } = useToast();
  const [polls, setPolls] = useState<LobbyPoll[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notifyingId, setNotifyingId] = useState<string | null>(null);

  const resolveAuthHeaders = useCallback((): Record<string, string> => {
    if (getAdminHeaders) {
      return getAdminHeaders(false);
    }
    const trimmed = adminToken.trim();
    return trimmed ? { "x-admin-token": trimmed } : {};
  }, [adminToken, getAdminHeaders]);

  // Create form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState<DraftOption[]>([
    makeDraftOption(1),
    makeDraftOption(2),
  ]);
  const [isActive, setIsActive] = useState(true);
  const [allowVoteChange, setAllowVoteChange] = useState(true);
  const [startsAtLocal, setStartsAtLocal] = useState("");
  const [endsAtLocal, setEndsAtLocal] = useState("");
  const [notifyUsers, setNotifyUsers] = useState(true);

  const loadPolls = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchAdminPolls(resolveAuthHeaders());
      setPolls(list);
    } catch (err) {
      toast({
        title: "Failed to load polls",
        description: err instanceof Error ? err.message : "Could not load polls.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [resolveAuthHeaders, toast]);

  useEffect(() => {
    void loadPolls();
  }, [loadPolls]);

  const handleUploadOptionImage = async (optionId: string, file: File | null) => {
    if (!file) return;
    setOptions((prev) =>
      prev.map((opt) => (opt.id === optionId ? { ...opt, uploading: true } : opt)),
    );
    try {
      const form = new FormData();
      form.append("image", file);
      const res = await fetch(apiUrl("/api/admin/upload-image"), {
        method: "POST",
        headers: resolveAuthHeaders(),
        body: form,
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Image upload failed.");
      }
      setOptions((prev) =>
        prev.map((opt) =>
          opt.id === optionId ? { ...opt, imageUrl: data.url!, uploading: false } : opt,
        ),
      );
      toast({ title: "Option image uploaded!" });
    } catch (err) {
      setOptions((prev) =>
        prev.map((opt) => (opt.id === optionId ? { ...opt, uploading: false } : opt)),
      );
      toast({
        title: "Upload failed",
        description: err instanceof Error ? err.message : "Could not upload image.",
        variant: "destructive",
      });
    }
  };

  const handleCreatePoll = async () => {
    const cleanTitle = title.trim();
    const validOptions = options
      .map((o) => ({ label: o.label.trim(), imageUrl: o.imageUrl.trim() || null }))
      .filter((o) => o.label.length > 0);

    if (!cleanTitle) {
      toast({ title: "Enter a poll question/title", variant: "destructive" });
      return;
    }
    if (validOptions.length < 2) {
      toast({ title: "Add at least 2 poll options", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      const { poll, notifiedDevices } = await createAdminPoll(resolveAuthHeaders(), {
        title: cleanTitle,
        description: description.trim() || null,
        options: validOptions,
        isActive,
        allowVoteChange,
        startsAt: toIsoOrNull(startsAtLocal),
        endsAt: toIsoOrNull(endsAtLocal),
        notifyUsers,
      });
      setPolls((prev) => [poll, ...prev]);
      setTitle("");
      setDescription("");
      setOptions([makeDraftOption(1), makeDraftOption(2)]);
      setStartsAtLocal("");
      setEndsAtLocal("");
      toast({
        title: "Lobby Poll Published!",
        description:
          notifyUsers && notifiedDevices > 0
            ? `Live in Lobby & notified ${notifiedDevices} device(s).`
            : "Users will now see the Vote button in the Lobby when scheduled/active.",
      });
    } catch (err) {
      toast({
        title: "Could not publish poll",
        description: err instanceof Error ? err.message : "Please check your inputs.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (poll: LobbyPoll, nextActive: boolean) => {
    try {
      const updated = await updateAdminPoll(resolveAuthHeaders(), poll.id, { isActive: nextActive });
      setPolls((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      toast({
        title: nextActive ? "Poll turned ON" : "Poll paused",
        description: poll.title,
      });
    } catch (err) {
      toast({
        title: "Update failed",
        description: err instanceof Error ? err.message : "Could not toggle poll.",
        variant: "destructive",
      });
    }
  };

  const handleNotifyPoll = async (poll: LobbyPoll) => {
    setNotifyingId(poll.id);
    try {
      const res = await notifyAdminPoll(resolveAuthHeaders(), poll.id);
      toast({
        title: "Poll Notification Sent",
        description: `Delivered to ${res.notifiedDevices} registered device(s).`,
      });
    } catch (err) {
      toast({
        title: "Notification failed",
        description: err instanceof Error ? err.message : "Could not notify users.",
        variant: "destructive",
      });
    } finally {
      setNotifyingId(null);
    }
  };

  const handleDeletePoll = async (poll: LobbyPoll) => {
    try {
      await deleteAdminPoll(resolveAuthHeaders(), poll.id);
      setPolls((prev) => prev.filter((p) => p.id !== poll.id));
      toast({ title: "Poll deleted" });
    } catch (err) {
      toast({
        title: "Delete failed",
        description: err instanceof Error ? err.message : "Could not delete poll.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Create New Lobby Poll Card */}
      <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary shrink-0">
            <Vote className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Create Lobby Poll</h3>
            <p className="text-xs text-muted-foreground">
              Add an image to each choice, schedule start/end times or toggle manually, and notify all users.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <Input
            data-testid="admin-poll-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Poll title (e.g. Which character should we add next?)"
            className="h-10 text-sm bg-background"
          />
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional subtitle or voting note..."
            rows={2}
            className="text-xs bg-background resize-none"
          />

          {/* Dynamic Options with Image Upload + URL */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-foreground">Poll Options &amp; Images</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={options.length >= 10}
                onClick={() => setOptions((prev) => [...prev, makeDraftOption(prev.length + 1)])}
                className="h-7 text-xs gap-1 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Option
              </Button>
            </div>

            {options.map((opt, idx) => (
              <div
                key={opt.id}
                className="rounded-xl border border-border/80 bg-secondary/25 p-3 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-muted-foreground w-5 shrink-0">
                    #{idx + 1}
                  </span>
                  <Input
                    data-testid={`admin-poll-option-label-${idx}`}
                    value={opt.label}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o) => (o.id === opt.id ? { ...o, label: e.target.value } : o)),
                      )
                    }
                    placeholder={`Choice ${idx + 1} label`}
                    className="h-9 text-xs bg-background flex-1"
                  />
                  {options.length > 2 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setOptions((prev) => prev.filter((o) => o.id !== opt.id))}
                      aria-label={`Remove option ${idx + 1}`}
                      className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pl-7">
                  {opt.imageUrl && (
                    <img
                      src={opt.imageUrl.startsWith("/api/") ? apiUrl(opt.imageUrl) : opt.imageUrl}
                      alt=""
                      className="h-10 w-10 rounded-lg border border-border object-cover shrink-0"
                    />
                  )}
                  <Input
                    value={opt.imageUrl}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o) => (o.id === opt.id ? { ...o, imageUrl: e.target.value } : o)),
                      )
                    }
                    placeholder="Image URL (or upload →)"
                    className="h-8 text-xs bg-background flex-1 min-w-[160px]"
                  />
                  <label className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:border-primary/50 cursor-pointer shrink-0">
                    {opt.uploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>{opt.uploading ? "Uploading…" : "Upload Image"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleUploadOptionImage(opt.id, e.target.files?.[0] ?? null);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          {/* Schedule & Manual Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                <CalendarClock className="w-3 h-3 text-primary" />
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
              <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                <CalendarClock className="w-3 h-3 text-primary" />
                End Time (optional — blank = manual)
              </label>
              <Input
                type="datetime-local"
                value={endsAtLocal}
                onChange={(e) => setEndsAtLocal(e.target.value)}
                className="h-9 text-xs bg-background"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/25 px-3 py-2 text-xs cursor-pointer">
              <span className="font-semibold">Active in Lobby</span>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/25 px-3 py-2 text-xs cursor-pointer">
              <span className="font-semibold">Allow vote change</span>
              <Switch checked={allowVoteChange} onCheckedChange={setAllowVoteChange} />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-secondary/25 px-3 py-2 text-xs cursor-pointer">
              <span className="font-semibold">Notify all users</span>
              <Switch checked={notifyUsers} onCheckedChange={setNotifyUsers} />
            </label>
          </div>

          <Button
            type="button"
            data-testid="admin-poll-publish-btn"
            disabled={saving}
            onClick={() => void handleCreatePoll()}
            className="w-full h-10 rounded-xl font-bold text-sm gap-2 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Vote className="w-4 h-4" />}
            <span>{saving ? "Publishing Poll…" : "Publish Lobby Poll"}</span>
          </Button>
        </div>
      </div>

      {/* Existing Polls List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Active &amp; Past Polls ({polls.length})
          </h4>
        </div>

        {loading ? (
          <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin mx-auto mb-2 text-primary" />
            Loading polls…
          </div>
        ) : polls.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card/50 p-6 text-center text-xs text-muted-foreground">
            No polls yet. Create your first Lobby poll above!
          </div>
        ) : (
          polls.map((poll) => {
            const status = getPollStatusBadge(poll);
            return (
              <div
                key={poll.id}
                className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          status.state === "live"
                            ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                            : status.state === "scheduled"
                              ? "bg-sky-500/15 text-sky-400 border border-sky-500/30"
                              : "bg-secondary text-muted-foreground border border-border"
                        }`}
                      >
                        {status.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-foreground">{poll.title}</p>
                    {poll.description && (
                      <p className="text-xs text-muted-foreground">{poll.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Switch
                      checked={poll.isActive}
                      onCheckedChange={(checked) => void handleToggleActive(poll, checked)}
                      aria-label={`Toggle poll ${poll.title}`}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={notifyingId === poll.id}
                      onClick={() => void handleNotifyPoll(poll)}
                      className="h-8 text-xs gap-1 rounded-lg cursor-pointer"
                    >
                      {notifyingId === poll.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <BellRing className="w-3.5 h-3.5 text-primary" />
                      )}
                      <span>Notify</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => void handleDeletePoll(poll)}
                      aria-label={`Delete poll ${poll.title}`}
                      className="h-8 w-8 text-muted-foreground hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {poll.options.map((opt) => {
                    const pct = calculateOptionPercent(opt.votes, poll.totalVotes);
                    return (
                      <div
                        key={opt.id}
                        className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-secondary/20 px-2.5 py-1.5 text-xs"
                      >
                        {opt.imageUrl && (
                          <img
                            src={opt.imageUrl.startsWith("/api/") ? apiUrl(opt.imageUrl) : opt.imageUrl}
                            alt=""
                            className="h-7 w-7 rounded-md object-cover shrink-0 border border-border/70"
                          />
                        )}
                        <span className="truncate font-medium flex-1">{opt.label}</span>
                        <span className="font-mono text-[11px] font-bold text-primary tabular-nums">
                          {pct}% ({opt.votes})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
