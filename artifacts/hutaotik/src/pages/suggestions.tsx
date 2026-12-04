import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  Archive,
  Bug,
  CheckCircle2,
  Clock,
  Flame,
  ImagePlus,
  Lightbulb,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  ThumbsUp,
  X,
  XCircle,
} from "lucide-react";
import { ReportImageGallery } from "@/components/report-image-gallery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  fetchSuggestions,
  formatArchiveCountdown,
  formatImageSize,
  formatRelativeTime,
  getSuggestionStatusLabel,
  MAX_REPORT_IMAGES,
  stripBugTagPrefix,
  submitSuggestion,
  toggleSuggestionUpvote,
  validateReportImages,
  type SuggestionCounts,
  type SuggestionItem,
  type SuggestionSort,
  type SuggestionStatus,
} from "@/lib/suggestions";

const SAVED_AUTHOR_KEY = "hutaotik_suggestion_author";

type FilterValue = "all" | SuggestionStatus;
type EntryType = "suggestion" | "bug";
type TypeFilter = "all" | "bugs" | "ideas";

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
}

export interface SuggestionsInitialState {
  suggestions?: SuggestionItem[];
  counts?: SuggestionCounts;
  loading?: boolean;
  error?: string | null;
  filter?: FilterValue;
  entryType?: EntryType;
  autoArchiveDays?: number;
}

export function isBugReportContent(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return false;
  return /^\s*\[bug\]/i.test(trimmed) || /\b(bug(?:\s*-?\s*fix(?:es)?)?|bugfix)\b/i.test(trimmed);
}

function StatusMeta({ status }: { status: SuggestionStatus }) {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {getSuggestionStatusLabel(status)}
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400 whitespace-nowrap">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        {getSuggestionStatusLabel(status)}
      </span>
    );
  }
  if (status === "archived") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground whitespace-nowrap">
        <Archive className="h-3.5 w-3.5 shrink-0" />
        {getSuggestionStatusLabel(status)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      {getSuggestionStatusLabel(status)}
    </span>
  );
}

export default function Suggestions({
  initialState,
}: {
  initialState?: SuggestionsInitialState;
} = {}) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImagesRef = useRef<PendingImage[]>([]);

  const [authorName, setAuthorName] = useState(() => {
    try {
      return typeof localStorage !== "undefined" ? (localStorage.getItem(SAVED_AUTHOR_KEY) ?? "") : "";
    } catch {
      return "";
    }
  });
  const [entryType, setEntryType] = useState<EntryType>(initialState?.entryType ?? "suggestion");
  const [content, setContent] = useState("");
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [suggestions, setSuggestions] = useState<SuggestionItem[]>(initialState?.suggestions ?? []);
  const [counts, setCounts] = useState<SuggestionCounts>(
    initialState?.counts ?? {
      total: 0,
      reviewing: 0,
      approved: 0,
      rejected: 0,
      archived: 0,
    },
  );
  const [autoArchiveDays, setAutoArchiveDays] = useState(initialState?.autoArchiveDays ?? 3);
  const [filter, setFilter] = useState<FilterValue>(initialState?.filter ?? "all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sort, setSort] = useState<SuggestionSort>("top");
  const [votingIds, setVotingIds] = useState<Record<number, boolean>>({});
  const [loading, setLoading] = useState<boolean>(initialState?.loading ?? true);
  const [error, setError] = useState<string | null>(initialState?.error ?? null);

  useEffect(() => {
    pendingImagesRef.current = pendingImages;
  }, [pendingImages]);

  useEffect(() => {
    return () => {
      for (const item of pendingImagesRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const addFiles = useCallback((files: File[]) => {
    if (files.length === 0) return;
    setPendingImages((prev) => {
      const { acceptedIndices, errors } = validateReportImages(prev.length, files);
      setImageError(errors.length > 0 ? errors[0] : null);
      if (acceptedIndices.length === 0) return prev;
      const added: PendingImage[] = acceptedIndices.map((index) => {
        const file = files[index];
        return {
          id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl: URL.createObjectURL(file),
        };
      });
      return [...prev, ...added];
    });
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    addFiles(selected);
    event.target.value = "";
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(event.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      addFiles(imageFiles);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const dropped = Array.from(event.dataTransfer?.files ?? []);
    addFiles(dropped);
  };

  const removePendingImage = (id: string) => {
    setImageError(null);
    setPendingImages((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((img) => img.id !== id);
    });
  };

  const loadSuggestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSuggestions(sort);
      setSuggestions(data.suggestions);
      setCounts(data.counts);
      setAutoArchiveDays(data.autoArchiveDays);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load bug reports and suggestions.");
    } finally {
      setLoading(false);
    }
  }, [sort]);

  useEffect(() => {
    if (initialState === undefined) {
      void loadSuggestions();
    }
  }, [initialState, loadSuggestions]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = content.trim();
    if (trimmed.length < 3) {
      toast({
        title: entryType === "bug" ? "Bug report is too short" : "Suggestion is too short",
        description: "Write at least 3 characters before sending.",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    setImageError(null);
    try {
      const trimmedAuthor = authorName.trim();
      try {
        if (typeof localStorage !== "undefined") {
          if (trimmedAuthor) {
            localStorage.setItem(SAVED_AUTHOR_KEY, trimmedAuthor);
          } else {
            localStorage.removeItem(SAVED_AUTHOR_KEY);
          }
        }
      } catch {
        /* ignore storage write errors */
      }

      const submissionContent =
        entryType === "bug" && !/^\s*\[bug\]/i.test(trimmed) ? `[Bug] ${trimmed}` : trimmed;

      const created = await submitSuggestion({
        authorName: trimmedAuthor,
        content: submissionContent,
        images: pendingImages.map((img) => img.file),
      });

      for (const img of pendingImages) {
        URL.revokeObjectURL(img.previewUrl);
      }

      setSuggestions((prev) => [created, ...prev]);
      setCounts((prev) => ({
        ...prev,
        total: prev.total + 1,
        reviewing: prev.reviewing + 1,
      }));
      setContent("");
      setPendingImages([]);
      setFilter("all");
      setTypeFilter("all");
      toast({
        title: entryType === "bug" ? "Bug report sent!" : "Suggestion sent!",
        description: "Sent to Hutaotik Admin — status is now Reviewing.",
      });
    } catch (err) {
      toast({
        title: "Could not send submission",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpvote = async (item: SuggestionItem) => {
    if (votingIds[item.id]) return;
    const prevUpvotes = item.upvotes;
    const prevVoted = item.hasUpvoted;

    setVotingIds((prev) => ({ ...prev, [item.id]: true }));
    setSuggestions((prev) =>
      prev.map((s) =>
        s.id === item.id
          ? {
              ...s,
              hasUpvoted: !prevVoted,
              upvotes: Math.max(0, prevUpvotes + (prevVoted ? -1 : 1)),
            }
          : s,
      ),
    );

    try {
      const updated = await toggleSuggestionUpvote(item.id);
      setSuggestions((prev) =>
        prev.map((s) =>
          s.id === item.id
            ? { ...s, upvotes: updated.upvotes, hasUpvoted: updated.hasUpvoted }
            : s,
        ),
      );
    } catch (err) {
      setSuggestions((prev) =>
        prev.map((s) =>
          s.id === item.id ? { ...s, upvotes: prevUpvotes, hasUpvoted: prevVoted } : s,
        ),
      );
      toast({
        title: "Could not update upvote",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setVotingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const filteredSuggestions = suggestions.filter((item) => {
    const statusMatch = filter === "all" ? item.status !== "archived" : item.status === filter;
    if (!statusMatch) return false;
    if (typeFilter === "all") return true;
    const isBug = isBugReportContent(item.content) || isBugReportContent(item.adminNote ?? "");
    return typeFilter === "bugs" ? isBug : !isBug;
  });

  const activeCount = counts.reviewing + counts.approved + counts.rejected;

  const filterButtons: Array<{ key: FilterValue; label: string; count: number }> = [
    { key: "all", label: "All", count: activeCount },
    { key: "reviewing", label: "Reviewing", count: counts.reviewing },
    { key: "approved", label: "Approved", count: counts.approved },
    { key: "rejected", label: "Rejected", count: counts.rejected },
    { key: "archived", label: "Archived", count: counts.archived },
  ];

  const remainingSlots = Math.max(0, MAX_REPORT_IMAGES - pendingImages.length);

  return (
    <div className="space-y-6">
      {/* Clean Page Header */}
      <header className="flex items-start justify-between gap-4 animate-card-bounce-in">
        <div className="min-w-0 space-y-1">
          <h2 className="font-syne text-2xl font-extrabold tracking-tight text-foreground text-balance">
            Bug Report &amp; Suggestions
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Report bugs with screenshots or suggest features for the next HutaoTik release.
          </p>
          <p className="pt-0.5 text-xs text-muted-foreground tabular-nums">
            <span>{activeCount} active</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{counts.reviewing} reviewing</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>{counts.approved} approved</span>
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => void loadSuggestions()}
          disabled={loading}
          aria-label="Refresh bug reports and suggestions"
          title="Refresh bug reports and suggestions"
          className="h-10 w-10 shrink-0 rounded-xl"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </header>

      {/* Composer Card */}
      <section
        className={`rounded-2xl border bg-card p-5 sm:p-6 shadow-sm transition-colors animate-card-bounce-in ${
          entryType === "bug" ? "border-rose-500/35" : "border-border"
        }`}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Top bar: Segmented mode toggle + char count */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Submission type"
              className="inline-grid grid-cols-2 rounded-xl border border-border bg-background/70 p-1"
            >
              <button
                type="button"
                data-testid="mode-suggestion-btn"
                onClick={() => setEntryType("suggestion")}
                aria-pressed={entryType === "suggestion"}
                className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  entryType === "suggestion"
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Lightbulb className="h-3.5 w-3.5 shrink-0" />
                Suggestion
              </button>
              <button
                type="button"
                data-testid="mode-bug-btn"
                onClick={() => setEntryType("bug")}
                aria-pressed={entryType === "bug"}
                className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  entryType === "bug"
                    ? "bg-rose-500 text-white shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Bug className="h-3.5 w-3.5 shrink-0" />
                Bug Report
              </button>
            </div>

            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {content.trim().length} / 1000
            </span>
          </div>

          {/* Author & Description */}
          <div className="space-y-3">
            <div>
              <label htmlFor="report-author" className="sr-only">
                Your name (optional)
              </label>
              <Input
                id="report-author"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                maxLength={40}
                placeholder="Your name (optional — defaults to Anonymous)"
                className="h-11 rounded-xl bg-background/60 text-sm"
              />
            </div>

            <div>
              <label htmlFor="report-content" className="sr-only">
                {entryType === "bug" ? "Bug details" : "Suggestion details"}
              </label>
              <Textarea
                id="report-content"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                onPaste={handlePaste}
                maxLength={1000}
                rows={3}
                placeholder={
                  entryType === "bug"
                    ? "Describe what went wrong, how to reproduce it, and what you expected… (you can also paste a screenshot)"
                    : "Share a feature idea or improvement for HutaoTik… (optional screenshots supported)"
                }
                className="min-h-[104px] rounded-xl bg-background/60 text-sm leading-relaxed"
                required
              />
            </div>
          </div>

          {/* Image Attachment Dropzone + Preview Strip */}
          <div className="space-y-2.5">
            <input
              ref={fileInputRef}
              id="report-images-input"
              data-testid="report-images-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              onChange={handleFileChange}
              className="sr-only"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (remainingSlots > 0) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`rounded-xl border border-dashed p-3 transition-colors ${
                dragActive
                  ? "border-primary bg-primary/10"
                  : "border-border/90 bg-background/40"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    Screenshots &amp; Images{" "}
                    <span className="font-normal text-muted-foreground tabular-nums">
                      ({pendingImages.length}/{MAX_REPORT_IMAGES})
                    </span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    PNG, JPG, WebP, or GIF up to 5 MB each — click, drop, or paste.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={remainingSlots === 0 || submitting}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {pendingImages.length > 0 ? "Add More" : "Attach Image"}
                </Button>
              </div>

              {pendingImages.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {pendingImages.map((img) => (
                    <div
                      key={img.id}
                      data-testid="pending-image-preview"
                      className="group relative overflow-hidden rounded-lg border border-border bg-card"
                    >
                      <div className="aspect-[16/10] w-full overflow-hidden bg-muted/40">
                        <img
                          src={img.previewUrl}
                          alt={img.file.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 text-[11px]">
                        <span className="truncate font-medium text-foreground/90">
                          {img.file.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                          {formatImageSize(img.file.size)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePendingImage(img.id)}
                        aria-label={`Remove image ${img.file.name}`}
                        className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white transition-colors hover:bg-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {imageError && (
              <p role="alert" className="text-xs font-medium text-rose-400">
                {imageError}
              </p>
            )}
          </div>

          {/* Submit Footer */}
          <div className="flex flex-col gap-3 border-t border-border/60 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Unnoticed requests auto-archive after {autoArchiveDays} days.
            </p>
            <Button
              type="submit"
              disabled={submitting || content.trim().length < 3}
              className="h-11 w-full gap-2 rounded-xl px-5 text-sm font-semibold whitespace-nowrap sm:w-auto"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  {entryType === "bug" ? "Send Bug Report" : "Send Suggestion"}
                </>
              )}
            </Button>
          </div>
        </form>
      </section>

      {/* Unified Filter & Sort Toolbar */}
      <div className="space-y-2.5 border-b border-border/70 pb-3.5">
        {/* Row 1: Status Tabs */}
        <div
          role="tablist"
          aria-label="Filter by status"
          className="flex flex-wrap items-center gap-1"
        >
          {filterButtons.map((btn) => {
            const active = filter === btn.key;
            return (
              <button
                key={btn.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(btn.key)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:px-3 ${
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                }`}
              >
                <span>{btn.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">
                  {btn.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 2: Category Filter & Sort Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filter by category"
            className="inline-flex items-center rounded-lg border border-border bg-card p-0.5"
          >
            {(
              [
                { key: "all", label: "All Types" },
                { key: "bugs", label: "Bugs" },
                { key: "ideas", label: "Ideas" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTypeFilter(tab.key)}
                aria-pressed={typeFilter === tab.key}
                className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  typeFilter === tab.key
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Sort submissions"
            className="inline-flex items-center rounded-lg border border-border bg-card p-0.5"
          >
            <button
              type="button"
              onClick={() => setSort("top")}
              aria-pressed={sort === "top"}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                sort === "top"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              Top
            </button>
            <button
              type="button"
              onClick={() => setSort("newest")}
              aria-pressed={sort === "newest"}
              className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                sort === "newest"
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Newest
            </button>
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-destructive/35 bg-destructive/10 p-4 text-xs text-destructive"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="break-words">{error}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadSuggestions()}
              className="h-8 rounded-lg text-xs"
            >
              Try again
            </Button>
          </div>
        </div>
      )}

      {/* Community Feed */}
      {loading && suggestions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-border bg-card p-12 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <p className="text-xs">Loading bug reports and suggestions…</p>
        </div>
      ) : filteredSuggestions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/50 p-12 text-center">
          <MessageSquareText className="h-7 w-7 text-muted-foreground/60" />
          <p className="text-sm font-semibold text-foreground">
            {filter === "all" && typeFilter === "all"
              ? "No bug reports or suggestions yet"
              : "No matching reports in this view"}
          </p>
          <p className="max-w-sm text-xs text-muted-foreground leading-relaxed">
            {filter === "all" && typeFilter === "all"
              ? "Be the first to report a bug with screenshots or share a feature idea above."
              : "Try switching the status or category filter, or submit a new report above."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSuggestions.map((item) => {
            const countdown =
              item.status === "reviewing" ? formatArchiveCountdown(item.autoArchiveAt) : null;
            const isVoting = Boolean(votingIds[item.id]);
            const isBug =
              isBugReportContent(item.content) || isBugReportContent(item.adminNote ?? "");
            const displayBody = isBug ? stripBugTagPrefix(item.content) : item.content;

            return (
              <article
                key={item.id}
                className={`rounded-2xl border bg-card p-4 sm:p-5 transition-colors ${
                  isBug ? "border-rose-500/25" : "border-border"
                }`}
              >
                <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:gap-4">
                  {/* Left Upvote Rail (Desktop) */}
                  <button
                    type="button"
                    disabled={isVoting}
                    onClick={() => void handleUpvote(item)}
                    aria-pressed={item.hasUpvoted}
                    aria-label={`${item.hasUpvoted ? "Remove upvote from" : "Upvote"} report by ${item.authorName} (${item.upvotes} votes)`}
                    className={`hidden sm:flex min-h-[56px] w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border transition-colors ${
                      item.hasUpvoted
                        ? "border-primary/60 bg-primary/15 text-primary"
                        : "border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <ThumbsUp className={`h-4 w-4 ${item.hasUpvoted ? "fill-current" : ""}`} />
                    <span className="font-mono text-xs font-bold tabular-nums">{item.upvotes}</span>
                  </button>

                  {/* Main Body */}
                  <div className="min-w-0 flex-1 space-y-2.5">
                    {/* Clean Unboxed Metadata Row */}
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground min-w-0">
                        <span className="font-semibold text-foreground truncate max-w-[180px]">
                          {item.authorName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            isBug ? "text-rose-400" : "text-primary"
                          }`}
                        >
                          {isBug ? (
                            <>
                              <Bug className="h-3 w-3 shrink-0" />
                              Bug Report
                            </>
                          ) : (
                            <>
                              <Lightbulb className="h-3 w-3 shrink-0" />
                              Idea
                            </>
                          )}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(item.createdAt)}</span>
                        {countdown && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{countdown}</span>
                          </>
                        )}
                      </div>

                      <StatusMeta status={item.status} />
                    </div>

                    {/* Report Text */}
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/95">
                      {displayBody}
                    </p>

                    {/* Attached Screenshots */}
                    {item.imageUrls && item.imageUrls.length > 0 && (
                      <div className="pt-0.5">
                        <ReportImageGallery imageUrls={item.imageUrls} />
                      </div>
                    )}

                    {/* Admin Response */}
                    {item.adminNote && (
                      <div className="rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 text-xs">
                        <p className="font-semibold text-primary">Admin reply</p>
                        <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
                          {item.adminNote}
                        </p>
                      </div>
                    )}

                    {/* Mobile Upvote Row */}
                    <div className="flex items-center justify-between pt-1 sm:hidden">
                      <button
                        type="button"
                        disabled={isVoting}
                        onClick={() => void handleUpvote(item)}
                        aria-pressed={item.hasUpvoted}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                          item.hasUpvoted
                            ? "border-primary/60 bg-primary/15 text-primary"
                            : "border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                        }`}
                      >
                        <ThumbsUp className={`h-3.5 w-3.5 ${item.hasUpvoted ? "fill-current" : ""}`} />
                        <span className="font-mono tabular-nums">{item.upvotes}</span>
                        <span>{item.hasUpvoted ? "Upvoted" : "Upvote"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
