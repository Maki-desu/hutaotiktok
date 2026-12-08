import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertTriangle,
  Archive,
  Bell,
  BellRing,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CornerDownRight,
  Flame,
  ImagePlus,
  Lightbulb,
  Loader2,
  MessageCircle,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  ThumbsUp,
  X,
  XCircle,
} from "lucide-react";
import { ReportImageGallery } from "@/components/report-image-gallery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useHutaoMediaPicker } from "@/components/hutaotik-media-picker";
import {
  fetchSuggestions,
  formatArchiveCountdown,
  formatImageSize,
  formatRelativeTime,
  getSuggestionStatusLabel,
  MAX_REPORT_IMAGES,
  stripBugTagPrefix,
  submitSuggestion,
  submitSuggestionComment,
  toggleSuggestionUpvote,
  validateReportImages,
  type SuggestionComment,
  type SuggestionCounts,
  type SuggestionItem,
  type SuggestionSort,
  type SuggestionStatus,
} from "@/lib/suggestions";
import {
  getUnreadCountForThread,
  isWatchingThread,
  loadReplyNotificationStore,
  markThreadNotificationsRead,
  onReplyNotificationsChanged,
  parseSuggestionDeepLink,
  syncReplyNotificationsFromSuggestions,
  unwatchSuggestionThread,
  watchSuggestionThread,
  type ReplyNotificationStore,
} from "@/lib/reply-notifications";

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

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "A";
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

function StatusMeta({ status }: { status: SuggestionStatus }) {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {getSuggestionStatusLabel(status)}
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-400 whitespace-nowrap shrink-0">
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        {getSuggestionStatusLabel(status)}
      </span>
    );
  }
  if (status === "archived") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground whitespace-nowrap shrink-0">
        <Archive className="h-3.5 w-3.5 shrink-0" />
        {getSuggestionStatusLabel(status)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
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
  const commentInputRefs = useRef<Record<number, HTMLTextAreaElement | null>>({});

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
  const [searchQuery, setSearchQuery] = useState("");
  const [votingIds, setVotingIds] = useState<Record<number, boolean>>({});

  // Discussion thread & inline comment state
  const [threadOverrides, setThreadOverrides] = useState<Record<number, boolean>>({});
  const [showAllComments, setShowAllComments] = useState<Record<number, boolean>>({});
  const [replyTargets, setReplyTargets] = useState<Record<number, "admin" | null>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const [submittingCommentIds, setSubmittingCommentIds] = useState<Record<number, boolean>>({});
  const [editingCommentAuthorFor, setEditingCommentAuthorFor] = useState<number | null>(null);

  const [loading, setLoading] = useState<boolean>(initialState?.loading ?? true);
  const [error, setError] = useState<string | null>(initialState?.error ?? null);

  // Local reply notification tracking & deep-link targeting
  const [replyStore, setReplyStore] = useState<ReplyNotificationStore>(() =>
    loadReplyNotificationStore(),
  );
  const [pendingDeepLink, setPendingDeepLink] = useState<{
    threadId: number;
    commentId: number | null;
    nonce: number;
  } | null>(() => {
    if (typeof window === "undefined") return null;
    const parsed = parseSuggestionDeepLink(window.location.hash);
    return parsed.threadId
      ? { threadId: parsed.threadId, commentId: parsed.commentId, nonce: 1 }
      : null;
  });
  const [highlightedThreadId, setHighlightedThreadId] = useState<number | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<number | null>(null);

  useEffect(() => {
    setReplyStore(loadReplyNotificationStore());
    return onReplyNotificationsChanged(() => {
      setReplyStore(loadReplyNotificationStore());
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHashChange = () => {
      const parsed = parseSuggestionDeepLink(window.location.hash);
      if (parsed.threadId) {
        setPendingDeepLink((prev) => ({
          threadId: parsed.threadId!,
          commentId: parsed.commentId,
          nonce: (prev?.nonce ?? 0) + 1,
        }));
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const persistAuthorName = useCallback((value: string) => {
    const trimmed = value.trim();
    try {
      if (typeof localStorage !== "undefined") {
        if (trimmed) {
          localStorage.setItem(SAVED_AUTHOR_KEY, trimmed);
        } else {
          localStorage.removeItem(SAVED_AUTHOR_KEY);
        }
      }
    } catch {
      /* ignore storage restrictions */
    }
  }, []);

  const isThreadOpen = useCallback(
    (item: SuggestionItem): boolean => {
      const override = threadOverrides[item.id];
      if (override !== undefined) return override;
      return (item.comments?.length ?? 0) > 0;
    },
    [threadOverrides],
  );

  const focusCommentInput = (suggestionId: number) => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const el = commentInputRefs.current[suggestionId];
      if (el) el.focus();
    });
  };

  const toggleThread = (item: SuggestionItem) => {
    const currentlyOpen = isThreadOpen(item);
    const nextOpen = !currentlyOpen;
    setThreadOverrides((prev) => ({ ...prev, [item.id]: nextOpen }));
    markThreadNotificationsRead(item.id);
    if (nextOpen && (item.comments?.length ?? 0) === 0) {
      focusCommentInput(item.id);
    }
    if (!nextOpen) {
      setReplyTargets((prev) => ({ ...prev, [item.id]: null }));
    }
  };

  const startReplyToAdmin = (suggestionId: number) => {
    setThreadOverrides((prev) => ({ ...prev, [suggestionId]: true }));
    setShowAllComments((prev) => ({ ...prev, [suggestionId]: true }));
    setReplyTargets((prev) => ({ ...prev, [suggestionId]: "admin" }));
    markThreadNotificationsRead(suggestionId);
    focusCommentInput(suggestionId);
  };

  const toggleFollowThread = (item: SuggestionItem) => {
    if (isWatchingThread(item.id, replyStore)) {
      unwatchSuggestionThread(item.id);
    } else {
      watchSuggestionThread(item, { role: "follower" });
    }
  };

  const handleSubmitComment = async (suggestion: SuggestionItem) => {
    const draft = (commentDrafts[suggestion.id] ?? "").trim();
    const replyTo = replyTargets[suggestion.id] ?? null;

    if (draft.length < 2) {
      toast({
        title: replyTo === "admin" ? "Reply is too short" : "Comment is too short",
        description: "Write at least 2 characters before posting.",
        variant: "destructive",
      });
      return;
    }

    setSubmittingCommentIds((prev) => ({ ...prev, [suggestion.id]: true }));
    try {
      const trimmedAuthor = authorName.trim();
      persistAuthorName(trimmedAuthor);

      const { comment, commentCount } = await submitSuggestionComment({
        suggestionId: suggestion.id,
        authorName: trimmedAuthor,
        content: draft,
        replyTo,
      });

      setSuggestions((prev) =>
        prev.map((entry) => {
          if (entry.id !== suggestion.id) return entry;
          const existing = entry.comments ?? [];
          return {
            ...entry,
            comments: [...existing, comment],
            commentCount: Math.max(commentCount, existing.length + 1),
          };
        }),
      );
      watchSuggestionThread(suggestion, {
        role: "participant",
        ownCommentId: comment.id,
      });
      markThreadNotificationsRead(suggestion.id);
      setCommentDrafts((prev) => ({ ...prev, [suggestion.id]: "" }));
      setReplyTargets((prev) => ({ ...prev, [suggestion.id]: null }));
      setThreadOverrides((prev) => ({ ...prev, [suggestion.id]: true }));
      setShowAllComments((prev) => ({ ...prev, [suggestion.id]: true }));
      setEditingCommentAuthorFor(null);

      toast({
        title: replyTo === "admin" ? "Reply sent" : "Comment posted",
        description:
          replyTo === "admin"
            ? "Your reply to the admin response is now live."
            : "Added to the discussion.",
      });
    } catch (err) {
      toast({
        title: "Could not post comment",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSubmittingCommentIds((prev) => ({ ...prev, [suggestion.id]: false }));
    }
  };

  const handleCommentKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
    suggestion: SuggestionItem,
  ) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!submittingCommentIds[suggestion.id] && (commentDrafts[suggestion.id] ?? "").trim().length >= 2) {
        void handleSubmitComment(suggestion);
      }
    }
  };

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

  const { openMediaPicker } = useHutaoMediaPicker();

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    addFiles(selected);
    event.target.value = "";
  };

  const handleOpenScreenshotPicker = async () => {
    if (remainingSlots <= 0) return;
    const files = await openMediaPicker({
      accept: "image/png,image/jpeg,image/webp,image/gif",
      multiple: true,
      maxCount: remainingSlots,
      title: "Attach Screenshots",
      subtitle: `Select up to ${remainingSlots} image${remainingSlots === 1 ? "" : "s"}`,
    });
    if (files.length > 0) addFiles(files);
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

  const handleDrop = (event: DragEvent<HTMLElement>) => {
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
      syncReplyNotificationsFromSuggestions(data.suggestions);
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

  const deepLinkTimersRef = useRef<{ scroll?: number; highlight?: number }>({});

  useEffect(() => {
    return () => {
      if (typeof window === "undefined") return;
      if (deepLinkTimersRef.current.scroll !== undefined) {
        window.clearTimeout(deepLinkTimersRef.current.scroll);
      }
      if (deepLinkTimersRef.current.highlight !== undefined) {
        window.clearTimeout(deepLinkTimersRef.current.highlight);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingDeepLink || suggestions.length === 0) return;
    const target = suggestions.find((item) => item.id === pendingDeepLink.threadId);
    if (!target) {
      if (!loading) setPendingDeepLink(null);
      return;
    }

    if (target.status === "archived") {
      setFilter("archived");
    } else if (filter !== "all" && filter !== target.status) {
      setFilter("all");
    }
    setTypeFilter("all");
    setSearchQuery("");
    setThreadOverrides((prev) => ({ ...prev, [target.id]: true }));
    setShowAllComments((prev) => ({ ...prev, [target.id]: true }));
    markThreadNotificationsRead(target.id);
    setHighlightedThreadId(target.id);
    setHighlightedCommentId(pendingDeepLink.commentId);

    const targetCommentId = pendingDeepLink.commentId;
    setPendingDeepLink(null);

    if (typeof window === "undefined") return;
    if (deepLinkTimersRef.current.scroll !== undefined) {
      window.clearTimeout(deepLinkTimersRef.current.scroll);
    }
    if (deepLinkTimersRef.current.highlight !== undefined) {
      window.clearTimeout(deepLinkTimersRef.current.highlight);
    }

    deepLinkTimersRef.current.scroll = window.setTimeout(() => {
      const commentEl = targetCommentId
        ? document.getElementById(`suggestion-comment-${targetCommentId}`)
        : null;
      const threadEl = document.getElementById(`suggestion-thread-${target.id}`);
      const el = commentEl ?? threadEl;
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);

    deepLinkTimersRef.current.highlight = window.setTimeout(() => {
      setHighlightedThreadId((prev) => (prev === target.id ? null : prev));
      setHighlightedCommentId((prev) => (prev === targetCommentId ? null : prev));
    }, 3_600);
  }, [pendingDeepLink, suggestions, loading, filter]);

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
      persistAuthorName(trimmedAuthor);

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
      watchSuggestionThread(created, { role: "author" });
      setCounts((prev) => ({
        ...prev,
        total: prev.total + 1,
        reviewing: prev.reviewing + 1,
      }));
      setContent("");
      setPendingImages([]);
      setFilter("all");
      setTypeFilter("all");
      setSearchQuery("");
      toast({
        title: entryType === "bug" ? "Bug report sent" : "Suggestion sent",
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

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSuggestions = useMemo(() => {
    return suggestions.filter((item) => {
      const statusMatch = filter === "all" ? item.status !== "archived" : item.status === filter;
      if (!statusMatch) return false;
      if (typeFilter !== "all") {
        const isBug = isBugReportContent(item.content) || isBugReportContent(item.adminNote ?? "");
        if (typeFilter === "bugs" ? !isBug : isBug) return false;
      }
      if (normalizedQuery) {
        const commentsText = (item.comments ?? [])
          .map((c) => `${c.authorName} ${c.content}`)
          .join(" ");
        const hay = `${item.authorName} ${item.content} ${item.adminNote ?? ""} ${commentsText}`.toLowerCase();
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [suggestions, filter, typeFilter, normalizedQuery]);

  const activeCount = counts.reviewing + counts.approved + counts.rejected;

  const filterButtons: Array<{ key: FilterValue; label: string; count: number }> = [
    { key: "all", label: "All", count: activeCount },
    { key: "reviewing", label: "Reviewing", count: counts.reviewing },
    { key: "approved", label: "Approved", count: counts.approved },
    { key: "rejected", label: "Rejected", count: counts.rejected },
    { key: "archived", label: "Archived", count: counts.archived },
  ];

  const remainingSlots = Math.max(0, MAX_REPORT_IMAGES - pendingImages.length);
  const displayAuthor = authorName.trim() || "Anonymous";

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 className="font-syne text-2xl font-extrabold tracking-tight text-foreground text-balance">
            Bug Report &amp; Suggestions
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Report issues with screenshots or upvote ideas for upcoming releases.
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
          title="Refresh"
          className="h-10 w-10 shrink-0 rounded-xl"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </header>

      {/* Streamlined Single-Surface Composer */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          if (remainingSlots > 0) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border bg-card/90 transition-colors ${
          dragActive
            ? "border-primary bg-primary/[0.04]"
            : entryType === "bug"
              ? "border-rose-500/35"
              : "border-border/80"
        }`}
      >
        <form onSubmit={handleSubmit}>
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

          {/* Top Bar: Mode Switcher + Compact Optional Name */}
          <div className="flex flex-col gap-3 border-b border-border/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div
              role="group"
              aria-label="Submission type"
              className="inline-grid grid-cols-2 rounded-xl bg-background/70 p-1 sm:w-auto"
            >
              <button
                type="button"
                data-testid="mode-suggestion-btn"
                onClick={() => setEntryType("suggestion")}
                aria-pressed={entryType === "suggestion"}
                className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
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
                className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg px-3.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                  entryType === "bug"
                    ? "bg-rose-500 text-white shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Bug className="h-3.5 w-3.5 shrink-0" />
                Bug Report
              </button>
            </div>

            <div className="sm:w-56">
              <label htmlFor="report-author" className="sr-only">
                Your name (optional)
              </label>
              <Input
                id="report-author"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                maxLength={40}
                placeholder="Name (optional)"
                className="h-9 rounded-lg border-border/60 bg-background/50 text-xs"
              />
            </div>
          </div>

          {/* Writing Area */}
          <div className="px-4 py-3 sm:px-5">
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
                  ? "Describe what went wrong and how to reproduce it… (paste or drop screenshots here)"
                  : "Share a feature idea or improvement for HutaoTik…"
              }
              className="min-h-[84px] resize-y border-0 bg-transparent px-0 py-1 text-sm leading-relaxed shadow-none focus-visible:ring-0"
              required
            />

            {/* Attached Screenshots Strip (only shown when files are attached) */}
            {pendingImages.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {pendingImages.map((img) => (
                  <div
                    key={img.id}
                    data-testid="pending-image-preview"
                    className="group relative overflow-hidden rounded-xl border border-border/70 bg-background/60"
                  >
                    <div className="aspect-[16/10] w-full overflow-hidden bg-muted/30">
                      <img
                        src={img.previewUrl}
                        alt={img.file.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11px]">
                      <span className="truncate text-foreground/90">{img.file.name}</span>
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

            {imageError && (
              <p role="alert" className="mt-2 text-xs font-medium text-rose-400">
                {imageError}
              </p>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/50 px-4 py-2.5 sm:px-5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={remainingSlots === 0 || submitting}
                onClick={() => void handleOpenScreenshotPicker()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:pointer-events-none disabled:opacity-45 whitespace-nowrap"
              >
                <ImagePlus className="h-4 w-4 shrink-0" />
                <span>{pendingImages.length > 0 ? "Add More" : "Attach Image"}</span>
                {pendingImages.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums opacity-75">
                    ({pendingImages.length}/{MAX_REPORT_IMAGES})
                  </span>
                )}
              </button>

              {content.trim().length > 0 ? (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {content.trim().length}/1000
                </span>
              ) : (
                <span className="hidden text-xs text-muted-foreground/80 sm:inline">
                  Auto-archives after {autoArchiveDays} days if unnoticed
                </span>
              )}
            </div>

            <Button
              type="submit"
              disabled={submitting || content.trim().length < 3}
              className="h-9 gap-1.5 rounded-xl px-4 text-xs font-semibold whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  {entryType === "bug" ? "Send Bug Report" : "Send Suggestion"}
                </>
              )}
            </Button>
          </div>
        </form>
      </section>

      {/* Clean Filter, Search & Sort Controls */}
      <div className="space-y-3">
        {/* Status Underline Tabs */}
        <div
          role="tablist"
          aria-label="Filter by status"
          className="-mx-1 flex items-center gap-1 overflow-x-auto border-b border-border/60 px-1"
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
                className={`relative inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{btn.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {btn.count}
                </span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Compact Search + Type + Sort Bar */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reports or ideas…"
              aria-label="Search bug reports and suggestions"
              className="h-9 rounded-xl border-border/70 bg-card/60 pl-8 pr-8 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <div
              role="group"
              aria-label="Filter by category"
              className="inline-flex items-center rounded-xl border border-border/70 bg-card/60 p-0.5"
            >
              {(
                [
                  { key: "all", label: "All" },
                  { key: "bugs", label: "Bugs" },
                  { key: "ideas", label: "Ideas" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setTypeFilter(tab.key)}
                  aria-pressed={typeFilter === tab.key}
                  className={`min-h-[30px] rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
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
              className="inline-flex items-center rounded-xl border border-border/70 bg-card/60 p-0.5"
            >
              <button
                type="button"
                onClick={() => setSort("top")}
                aria-pressed={sort === "top"}
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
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
                className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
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

      {/* Community Feed (Single-Elevation Unified List) */}
      {loading && suggestions.length === 0 ? (
        <div className="divide-y divide-border/50 rounded-2xl border border-border/80 bg-card/85">
          {[0, 1, 2].map((skeleton) => (
            <div key={skeleton} className="flex gap-4 p-5 animate-pulse">
              <div className="hidden h-14 w-12 shrink-0 rounded-xl bg-muted/50 sm:block" />
              <div className="flex-1 space-y-2.5">
                <div className="h-3.5 w-48 rounded bg-muted/50" />
                <div className="h-4 w-full max-w-lg rounded bg-muted/40" />
                <div className="h-4 w-2/3 max-w-md rounded bg-muted/30" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredSuggestions.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border/70 bg-card/50 px-6 py-14 text-center">
          <MessageSquareText className="h-7 w-7 text-muted-foreground/50" />
          <p className="text-sm font-semibold text-foreground">
            {filter === "all" && typeFilter === "all" && !normalizedQuery
              ? "No bug reports or suggestions yet"
              : "No matching posts"}
          </p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
            {normalizedQuery
              ? "Try a different keyword or clear the search filter."
              : filter === "all" && typeFilter === "all"
                ? "Be the first to report a bug or suggest a new feature above."
                : "Try switching the status or type filter above."}
          </p>
          {(filter !== "all" || typeFilter !== "all" || normalizedQuery) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setFilter("all");
                setTypeFilter("all");
                setSearchQuery("");
              }}
              className="mt-2 h-8 rounded-lg text-xs"
            >
              Reset filters
            </Button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-border/55 rounded-2xl border border-border/80 bg-card/85">
          {filteredSuggestions.map((item) => {
            const countdown =
              item.status === "reviewing" ? formatArchiveCountdown(item.autoArchiveAt) : null;
            const isVoting = Boolean(votingIds[item.id]);
            const isBug =
              isBugReportContent(item.content) || isBugReportContent(item.adminNote ?? "");
            const displayBody = isBug ? stripBugTagPrefix(item.content) : item.content;

            const comments: SuggestionComment[] = item.comments ?? [];
            const totalComments = Math.max(comments.length, item.commentCount ?? 0);
            const threadOpen = isThreadOpen(item);
            const activeReplyTo = replyTargets[item.id] ?? null;
            const isSubmittingComment = Boolean(submittingCommentIds[item.id]);
            const commentDraft = commentDrafts[item.id] ?? "";
            const showingAll = Boolean(showAllComments[item.id]);
            const visibleComments =
              showingAll || comments.length <= 3 ? comments : comments.slice(-3);
            const hiddenCount = comments.length - visibleComments.length;
            const watching = isWatchingThread(item.id, replyStore);
            const unreadForThread = getUnreadCountForThread(item.id, replyStore);
            const isHighlightedThread = highlightedThreadId === item.id;

            return (
              <article
                key={item.id}
                id={`suggestion-thread-${item.id}`}
                className={`p-4 transition-colors duration-500 sm:p-5 ${
                  isHighlightedThread ? "bg-primary/[0.06] ring-1 ring-inset ring-primary/40" : ""
                }`}
              >
                <div className="flex items-start gap-4">
                  {/* Left Upvote Rail (Desktop) */}
                  <button
                    type="button"
                    disabled={isVoting}
                    onClick={() => void handleUpvote(item)}
                    aria-pressed={item.hasUpvoted}
                    aria-label={`${item.hasUpvoted ? "Remove upvote from" : "Upvote"} report by ${item.authorName} (${item.upvotes} votes)`}
                    className={`hidden sm:flex min-h-[52px] w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border transition-colors ${
                      item.hasUpvoted
                        ? "border-primary/50 bg-primary/12 text-primary"
                        : "border-border/70 bg-background/40 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    <ThumbsUp className={`h-3.5 w-3.5 ${item.hasUpvoted ? "fill-current" : ""}`} />
                    <span className="font-mono text-xs font-bold tabular-nums">{item.upvotes}</span>
                  </button>

                  {/* Main Post Content */}
                  <div className="min-w-0 flex-1 space-y-2.5">
                    {/* Clean Unboxed Metadata Row */}
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="max-w-[180px] truncate font-semibold text-foreground">
                          {item.authorName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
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

                    {/* Body Copy */}
                    <p className="max-w-[68ch] whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground/95">
                      {displayBody}
                    </p>

                    {/* Attached Screenshots */}
                    {item.imageUrls && item.imageUrls.length > 0 && (
                      <div className="pt-0.5">
                        <ReportImageGallery imageUrls={item.imageUrls} />
                      </div>
                    )}

                    {/* Official Admin Reply (Single Flat Tinted Surface) */}
                    {item.adminNote && (
                      <div className="rounded-xl bg-primary/[0.07] px-4 py-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-primary">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            Admin reply
                          </span>
                          <button
                            type="button"
                            onClick={() => startReplyToAdmin(item.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
                          >
                            <CornerDownRight className="h-3 w-3 shrink-0" />
                            Reply to Admin
                          </button>
                        </div>
                        <p className="mt-1.5 max-w-[66ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                          {item.adminNote}
                        </p>
                      </div>
                    )}

                    {/* Quiet Action Row */}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {/* Mobile Upvote Button */}
                      <button
                        type="button"
                        disabled={isVoting}
                        onClick={() => void handleUpvote(item)}
                        aria-pressed={item.hasUpvoted}
                        className={`inline-flex sm:hidden min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                          item.hasUpvoted
                            ? "border-primary/50 bg-primary/12 text-primary"
                            : "border-border/70 bg-background/40 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <ThumbsUp className={`h-3.5 w-3.5 ${item.hasUpvoted ? "fill-current" : ""}`} />
                        <span className="font-mono tabular-nums">{item.upvotes}</span>
                      </button>

                      {/* Clean Thread Toggle */}
                      <button
                        type="button"
                        onClick={() => toggleThread(item)}
                        aria-expanded={threadOpen}
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                          unreadForThread > 0
                            ? "bg-primary/12 text-primary hover:bg-primary/18"
                            : threadOpen
                              ? "bg-muted/70 text-foreground"
                              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                        }`}
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {totalComments > 0
                            ? `${totalComments} ${totalComments === 1 ? "Comment" : "Comments"}`
                            : "Comment"}
                        </span>
                        {unreadForThread > 0 && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold tabular-nums">
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-primary"
                            />
                            {unreadForThread} new
                          </span>
                        )}
                        {totalComments > 0 &&
                          (threadOpen ? (
                            <ChevronUp className="h-3.5 w-3.5 opacity-65" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 opacity-65" />
                          ))}
                      </button>

                      {/* Quiet Thread Follow Toggle */}
                      <button
                        type="button"
                        onClick={() => toggleFollowThread(item)}
                        aria-pressed={watching}
                        title={
                          watching
                            ? "You will get reply alerts for this thread"
                            : "Get notified when someone replies to this thread"
                        }
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                          watching
                            ? "text-primary hover:bg-primary/10"
                            : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                        }`}
                      >
                        {watching ? (
                          <BellRing className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Bell className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{watching ? "Following" : "Follow"}</span>
                      </button>
                    </div>

                    {/* Flat, Calm Discussion Panel */}
                    {threadOpen && (
                      <div className="rounded-xl bg-background/45 px-3.5 py-3 sm:px-4">
                        {comments.length > 0 && (
                          <div className="divide-y divide-border/40">
                            {hiddenCount > 0 && (
                              <div className="pb-2.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowAllComments((prev) => ({ ...prev, [item.id]: true }))
                                  }
                                  className="text-xs font-medium text-primary hover:underline"
                                >
                                  Show {hiddenCount} earlier{" "}
                                  {hiddenCount === 1 ? "comment" : "comments"}
                                </button>
                              </div>
                            )}

                            {visibleComments.map((comment) => {
                              const isHighlightedComment = highlightedCommentId === comment.id;
                              return (
                              <div
                                key={comment.id}
                                id={`suggestion-comment-${comment.id}`}
                                className={`py-2.5 transition-colors duration-500 first:pt-0.5 last:pb-3 ${
                                  isHighlightedComment
                                    ? "-mx-2 rounded-lg bg-primary/10 px-2"
                                    : ""
                                }`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <div
                                    aria-hidden="true"
                                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                                      comment.isAdmin
                                        ? "bg-primary/15 text-primary"
                                        : "bg-muted text-muted-foreground"
                                    }`}
                                  >
                                    {comment.isAdmin ? (
                                      <ShieldCheck className="h-3.5 w-3.5" />
                                    ) : (
                                      getInitials(comment.authorName)
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                                      <span
                                        className={`font-semibold ${
                                          comment.isAdmin ? "text-primary" : "text-foreground"
                                        }`}
                                      >
                                        {comment.authorName}
                                      </span>
                                      {comment.isAdmin &&
                                        comment.authorName.trim().toLowerCase() !== "admin" && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="font-medium text-primary">Admin</span>
                                          </>
                                        )}
                                      {comment.replyTo === "admin" && !comment.isAdmin && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="inline-flex items-center gap-0.5 font-medium text-primary/90">
                                            <CornerDownRight className="h-3 w-3 shrink-0" />
                                            Replied to Admin
                                          </span>
                                        </>
                                      )}
                                      <span aria-hidden="true">·</span>
                                      <span>{formatRelativeTime(comment.createdAt)}</span>

                                      {comment.isAdmin && (
                                        <button
                                          type="button"
                                          onClick={() => startReplyToAdmin(item.id)}
                                          className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                                        >
                                          <CornerDownRight className="h-3 w-3" />
                                          Reply
                                        </button>
                                      )}
                                    </div>

                                    <p className="max-w-[64ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                                      {comment.content}
                                    </p>
                                  </div>
                                </div>
                              </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Streamlined Inline Comment Composer */}
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            void handleSubmitComment(item);
                          }}
                          className={comments.length > 0 ? "border-t border-border/45 pt-3" : ""}
                        >
                          {activeReplyTo === "admin" && (
                            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-primary">
                              <span className="inline-flex items-center gap-1.5 font-medium">
                                <CornerDownRight className="h-3.5 w-3.5 shrink-0" />
                                Replying to Admin
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setReplyTargets((prev) => ({ ...prev, [item.id]: null }))
                                }
                                className="text-muted-foreground transition-colors hover:text-foreground"
                              >
                                Cancel
                              </button>
                            </div>
                          )}

                          <div className="flex items-end gap-2">
                            <Textarea
                              ref={(el) => {
                                commentInputRefs.current[item.id] = el;
                              }}
                              value={commentDraft}
                              onChange={(e) =>
                                setCommentDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => handleCommentKeyDown(e, item)}
                              maxLength={600}
                              rows={
                                commentDraft.includes("\n") || commentDraft.length > 72 ? 2 : 1
                              }
                              placeholder={
                                activeReplyTo === "admin"
                                  ? "Write your reply to the admin…"
                                  : "Write a comment…"
                              }
                              aria-label={
                                activeReplyTo === "admin" ? "Reply to admin" : "Write a comment"
                              }
                              className="min-h-[38px] max-h-32 flex-1 resize-none rounded-xl border-border/70 bg-card/80 px-3 py-2 text-xs leading-relaxed sm:text-sm"
                              disabled={isSubmittingComment}
                            />

                            <Button
                              type="submit"
                              size="sm"
                              disabled={isSubmittingComment || commentDraft.trim().length < 2}
                              aria-label={activeReplyTo === "admin" ? "Send Reply" : "Post Comment"}
                              className="h-[38px] shrink-0 gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
                            >
                              {isSubmittingComment ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              <span>{activeReplyTo === "admin" ? "Reply" : "Send"}</span>
                            </Button>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            {editingCommentAuthorFor === item.id ? (
                              <div className="flex items-center gap-1.5">
                                <Input
                                  value={authorName}
                                  onChange={(e) => setAuthorName(e.target.value)}
                                  maxLength={40}
                                  placeholder="Your display name"
                                  aria-label="Commenter name"
                                  className="h-7 w-40 rounded-lg border-border/70 bg-card px-2 text-xs"
                                  disabled={isSubmittingComment}
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    persistAuthorName(authorName);
                                    setEditingCommentAuthorFor(null);
                                  }}
                                  className="font-medium text-primary hover:underline"
                                >
                                  Done
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <span>
                                  Posting as{" "}
                                  <span className="font-medium text-foreground/85">
                                    {displayAuthor}
                                  </span>
                                </span>
                                <span aria-hidden="true">·</span>
                                <button
                                  type="button"
                                  onClick={() => setEditingCommentAuthorFor(item.id)}
                                  className="font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                >
                                  Change name
                                </button>
                              </div>
                            )}

                            {commentDraft.trim().length > 0 && (
                              <span className="font-mono tabular-nums">
                                {commentDraft.trim().length}/600
                              </span>
                            )}
                          </div>
                        </form>
                      </div>
                    )}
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
