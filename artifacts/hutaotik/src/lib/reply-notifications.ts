import { fetchSuggestions, stripBugTagPrefix, type SuggestionItem } from "@/lib/suggestions";

const REPLY_NOTIFICATIONS_STORAGE_KEY = "hutaotik_reply_notifications_v1";
const REPLY_NOTIFICATIONS_EVENT = "hutaotik:reply-notifications-changed";
const MAX_STORED_NOTIFICATIONS = 40;
const MAX_WATCHED_THREADS = 80;

export type ReplyNotificationKind = "admin_note" | "admin_comment" | "user_comment";
export type WatchThreadRole = "author" | "participant" | "follower";

export interface WatchedThread {
  suggestionId: number;
  role: WatchThreadRole;
  snippet: string;
  /** Highest comment ID already present when the user started watching (prevents notifying old comments). */
  baselineMaxCommentId: number;
  /** Comment IDs authored by this device so the user never gets notified for their own comments. */
  ownCommentIds: number[];
  /** Last adminNote text already accounted for (initial or already notified). */
  knownAdminNote: string | null;
  /** Comment IDs already converted into notifications. */
  notifiedCommentIds: number[];
  watchedAt: string;
}

export interface ReplyNotification {
  id: string;
  kind: ReplyNotificationKind;
  suggestionId: number;
  commentId: number | null;
  authorName: string;
  title: string;
  preview: string;
  threadSnippet: string;
  createdAt: string;
  read: boolean;
}

export interface ReplyNotificationStore {
  watched: Record<string, WatchedThread>;
  notifications: ReplyNotification[];
}

const EMPTY_STORE: ReplyNotificationStore = {
  watched: {},
  notifications: [],
};

function makeSnippet(raw: string, maxLen = 72): string {
  const cleaned = stripBugTagPrefix(raw).replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function normalizeNote(note: string | null | undefined): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function getMaxCommentId(item: Pick<SuggestionItem, "comments">): number {
  let maxId = 0;
  for (const comment of item.comments ?? []) {
    if (typeof comment.id === "number" && comment.id > maxId) {
      maxId = comment.id;
    }
  }
  return maxId;
}

function emitChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(REPLY_NOTIFICATIONS_EVENT));
  } catch {
    /* ignore restricted event environments */
  }
}

export function onReplyNotificationsChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === REPLY_NOTIFICATIONS_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener(REPLY_NOTIFICATIONS_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(REPLY_NOTIFICATIONS_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function loadReplyNotificationStore(): ReplyNotificationStore {
  if (typeof localStorage === "undefined") {
    return { watched: {}, notifications: [] };
  }
  try {
    const raw = localStorage.getItem(REPLY_NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return { watched: {}, notifications: [] };
    const parsed = JSON.parse(raw) as Partial<ReplyNotificationStore>;
    const watched: Record<string, WatchedThread> = {};
    if (parsed.watched && typeof parsed.watched === "object") {
      for (const [key, entry] of Object.entries(parsed.watched)) {
        if (!entry || typeof entry !== "object" || typeof entry.suggestionId !== "number") continue;
        watched[key] = {
          suggestionId: entry.suggestionId,
          role:
            entry.role === "author" || entry.role === "participant" ? entry.role : "follower",
          snippet: typeof entry.snippet === "string" ? entry.snippet : "",
          baselineMaxCommentId:
            typeof entry.baselineMaxCommentId === "number" && Number.isFinite(entry.baselineMaxCommentId)
              ? entry.baselineMaxCommentId
              : 0,
          ownCommentIds: Array.isArray(entry.ownCommentIds)
            ? entry.ownCommentIds.filter((id): id is number => typeof id === "number")
            : [],
          knownAdminNote: normalizeNote(entry.knownAdminNote),
          notifiedCommentIds: Array.isArray(entry.notifiedCommentIds)
            ? entry.notifiedCommentIds.filter((id): id is number => typeof id === "number")
            : [],
          watchedAt:
            typeof entry.watchedAt === "string" ? entry.watchedAt : new Date().toISOString(),
        };
      }
    }

    const notifications: ReplyNotification[] = Array.isArray(parsed.notifications)
      ? parsed.notifications
          .filter(
            (n): n is ReplyNotification =>
              Boolean(n) &&
              typeof n === "object" &&
              typeof n.id === "string" &&
              typeof n.suggestionId === "number" &&
              typeof n.preview === "string",
          )
          .slice(0, MAX_STORED_NOTIFICATIONS)
      : [];

    return { watched, notifications };
  } catch {
    return { ...EMPTY_STORE, watched: {}, notifications: [] };
  }
}

function pruneWatchedThreads(
  watched: Record<string, WatchedThread>,
): Record<string, WatchedThread> {
  const entries = Object.entries(watched);
  if (entries.length <= MAX_WATCHED_THREADS) return watched;
  entries.sort((a, b) => Date.parse(b[1].watchedAt) - Date.parse(a[1].watchedAt));
  return Object.fromEntries(entries.slice(0, MAX_WATCHED_THREADS));
}

export function saveReplyNotificationStore(store: ReplyNotificationStore): void {
  if (typeof localStorage === "undefined") return;
  try {
    const trimmed: ReplyNotificationStore = {
      watched: pruneWatchedThreads(store.watched),
      notifications: store.notifications.slice(0, MAX_STORED_NOTIFICATIONS),
    };
    localStorage.setItem(REPLY_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    /* ignore storage quota or private mode errors */
  }
  emitChanged();
}

export function buildSuggestionDeepLink(suggestionId: number, commentId?: number | null): string {
  const params = new URLSearchParams();
  params.set("thread", String(suggestionId));
  if (typeof commentId === "number" && Number.isSafeInteger(commentId) && commentId > 0) {
    params.set("comment", String(commentId));
  }
  return `/suggestions?${params.toString()}`;
}

export function parseSuggestionDeepLink(rawHash: string): {
  threadId: number | null;
  commentId: number | null;
} {
  const cleaned = rawHash.replace(/^#/, "");
  const queryIndex = cleaned.indexOf("?");
  if (queryIndex === -1) return { threadId: null, commentId: null };
  const routePart = cleaned.slice(0, queryIndex) || "/";
  if (routePart !== "/suggestions") return { threadId: null, commentId: null };

  const params = new URLSearchParams(cleaned.slice(queryIndex + 1));
  const rawThread = Number(params.get("thread"));
  const rawComment = Number(params.get("comment"));
  const threadId = Number.isSafeInteger(rawThread) && rawThread > 0 ? rawThread : null;
  const commentId = Number.isSafeInteger(rawComment) && rawComment > 0 ? rawComment : null;
  return { threadId, commentId };
}

export function getUnreadReplyCount(store = loadReplyNotificationStore()): number {
  let count = 0;
  for (const item of store.notifications) {
    if (!item.read) count += 1;
  }
  return count;
}

export function getUnreadCountForThread(
  suggestionId: number,
  store = loadReplyNotificationStore(),
): number {
  let count = 0;
  for (const item of store.notifications) {
    if (!item.read && item.suggestionId === suggestionId) count += 1;
  }
  return count;
}

export function isWatchingThread(
  suggestionId: number,
  store = loadReplyNotificationStore(),
): boolean {
  return Boolean(store.watched[String(suggestionId)]);
}

export function watchSuggestionThread(
  suggestion: Pick<SuggestionItem, "id" | "content" | "adminNote" | "comments">,
  options: {
    role?: WatchThreadRole;
    ownCommentId?: number;
  } = {},
): ReplyNotificationStore {
  const store = loadReplyNotificationStore();
  const key = String(suggestion.id);
  const existing = store.watched[key];
  const currentMaxCommentId = getMaxCommentId(suggestion);
  const normalizedNote = normalizeNote(suggestion.adminNote);

  const ownCommentIds = new Set<number>(existing?.ownCommentIds ?? []);
  if (typeof options.ownCommentId === "number" && options.ownCommentId > 0) {
    ownCommentIds.add(options.ownCommentId);
  }

  // Priority order for role: author > participant > follower
  const roleRank: Record<WatchThreadRole, number> = {
    author: 3,
    participant: 2,
    follower: 1,
  };
  const requestedRole = options.role ?? "follower";
  const resolvedRole =
    existing && roleRank[existing.role] >= roleRank[requestedRole]
      ? existing.role
      : requestedRole;

  const nextWatched: WatchedThread = {
    suggestionId: suggestion.id,
    role: resolvedRole,
    snippet: makeSnippet(suggestion.content) || existing?.snippet || `Thread #${suggestion.id}`,
    baselineMaxCommentId: existing
      ? existing.baselineMaxCommentId
      : Math.max(currentMaxCommentId, options.ownCommentId ?? 0),
    ownCommentIds: Array.from(ownCommentIds),
    knownAdminNote: existing ? existing.knownAdminNote : normalizedNote,
    notifiedCommentIds: existing?.notifiedCommentIds ?? [],
    watchedAt: new Date().toISOString(),
  };

  const nextStore: ReplyNotificationStore = {
    watched: { ...store.watched, [key]: nextWatched },
    notifications: store.notifications,
  };
  saveReplyNotificationStore(nextStore);
  return nextStore;
}

export function unwatchSuggestionThread(suggestionId: number): ReplyNotificationStore {
  const store = loadReplyNotificationStore();
  const key = String(suggestionId);
  if (!store.watched[key]) return store;
  const nextWatched = { ...store.watched };
  delete nextWatched[key];
  const nextStore: ReplyNotificationStore = {
    watched: nextWatched,
    notifications: store.notifications,
  };
  saveReplyNotificationStore(nextStore);
  return nextStore;
}

function buildAdminNoteTitle(role: WatchThreadRole): string {
  if (role === "author") return "Admin replied to your report";
  if (role === "participant") return "Admin replied in a thread you commented on";
  return "Admin replied to a followed thread";
}

function buildCommentTitle(authorName: string, isAdmin: boolean, role: WatchThreadRole): string {
  if (isAdmin) {
    if (role === "author") return "Admin replied to your report";
    if (role === "participant") return "Admin replied in your discussion";
    return "Admin replied to a followed thread";
  }
  const safeAuthor = authorName.trim() || "Someone";
  if (role === "author") return `${safeAuthor} commented on your report`;
  if (role === "participant") return `${safeAuthor} replied in your discussion`;
  return `${safeAuthor} commented on a followed thread`;
}

/**
 * Compares the latest server suggestions snapshot against watched threads and records
 * any new admin replies or community comments as local unread notifications.
 */
export function syncReplyNotificationsFromSuggestions(
  suggestions: ReadonlyArray<SuggestionItem>,
): { store: ReplyNotificationStore; added: ReplyNotification[] } {
  const store = loadReplyNotificationStore();
  if (Object.keys(store.watched).length === 0) {
    return { store, added: [] };
  }

  const nextWatched: Record<string, WatchedThread> = { ...store.watched };
  const added: ReplyNotification[] = [];
  let changed = false;

  for (const item of suggestions) {
    const key = String(item.id);
    const tracked = nextWatched[key];
    if (!tracked) continue;

    const snippet = makeSnippet(item.content) || tracked.snippet;
    let updatedEntry = tracked;

    if (snippet !== tracked.snippet) {
      updatedEntry = { ...updatedEntry, snippet };
      changed = true;
    }

    // 1. Detect new or updated official admin reply (adminNote)
    const currentAdminNote = normalizeNote(item.adminNote);
    if (currentAdminNote && currentAdminNote !== updatedEntry.knownAdminNote) {
      const noteTime = item.reviewedAt || item.updatedAt || new Date().toISOString();
      const noteNotifId = `admin-note-${item.id}-${currentAdminNote.length}-${noteTime}`;
      const alreadyExists = store.notifications.some(
        (n) =>
          n.suggestionId === item.id &&
          n.kind === "admin_note" &&
          n.preview === currentAdminNote,
      );
      if (!alreadyExists) {
        added.push({
          id: noteNotifId,
          kind: "admin_note",
          suggestionId: item.id,
          commentId: null,
          authorName: "Admin",
          title: buildAdminNoteTitle(updatedEntry.role),
          preview: currentAdminNote,
          threadSnippet: snippet,
          createdAt: noteTime,
          read: false,
        });
      }
      updatedEntry = { ...updatedEntry, knownAdminNote: currentAdminNote };
      changed = true;
    } else if (!currentAdminNote && updatedEntry.knownAdminNote !== null) {
      updatedEntry = { ...updatedEntry, knownAdminNote: null };
      changed = true;
    }

    // 2. Detect new comments (admin follow-ups & community replies)
    const ownIds = new Set(updatedEntry.ownCommentIds);
    const notifiedIds = new Set(updatedEntry.notifiedCommentIds);
    const newlyNotifiedIds: number[] = [];

    for (const comment of item.comments ?? []) {
      if (typeof comment.id !== "number" || comment.id <= 0) continue;
      if (comment.id <= updatedEntry.baselineMaxCommentId) continue;
      if (ownIds.has(comment.id)) continue;
      if (notifiedIds.has(comment.id)) continue;

      const notifId = `comment-${item.id}-${comment.id}`;
      if (!store.notifications.some((n) => n.id === notifId)) {
        added.push({
          id: notifId,
          kind: comment.isAdmin ? "admin_comment" : "user_comment",
          suggestionId: item.id,
          commentId: comment.id,
          authorName: comment.authorName || (comment.isAdmin ? "Admin" : "Anonymous"),
          title: buildCommentTitle(comment.authorName, comment.isAdmin, updatedEntry.role),
          preview: comment.content,
          threadSnippet: snippet,
          createdAt: comment.createdAt || new Date().toISOString(),
          read: false,
        });
      }
      notifiedIds.add(comment.id);
      newlyNotifiedIds.push(comment.id);
    }

    if (newlyNotifiedIds.length > 0) {
      updatedEntry = {
        ...updatedEntry,
        notifiedCommentIds: Array.from(notifiedIds),
      };
      changed = true;
    }

    nextWatched[key] = updatedEntry;
  }

  if (!changed && added.length === 0) {
    return { store, added: [] };
  }

  // Newest notifications first
  const combined = [...added.reverse(), ...store.notifications].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );

  const nextStore: ReplyNotificationStore = {
    watched: nextWatched,
    notifications: combined.slice(0, MAX_STORED_NOTIFICATIONS),
  };
  saveReplyNotificationStore(nextStore);
  return { store: nextStore, added };
}

export function markReplyNotificationRead(notificationId: string): ReplyNotificationStore {
  const store = loadReplyNotificationStore();
  let changed = false;
  const notifications = store.notifications.map((n) => {
    if (n.id === notificationId && !n.read) {
      changed = true;
      return { ...n, read: true };
    }
    return n;
  });
  if (!changed) return store;
  const nextStore = { ...store, notifications };
  saveReplyNotificationStore(nextStore);
  return nextStore;
}

export function markThreadNotificationsRead(suggestionId: number): ReplyNotificationStore {
  const store = loadReplyNotificationStore();
  let changed = false;
  const notifications = store.notifications.map((n) => {
    if (n.suggestionId === suggestionId && !n.read) {
      changed = true;
      return { ...n, read: true };
    }
    return n;
  });
  if (!changed) return store;
  const nextStore = { ...store, notifications };
  saveReplyNotificationStore(nextStore);
  return nextStore;
}

export function markAllReplyNotificationsRead(): ReplyNotificationStore {
  const store = loadReplyNotificationStore();
  if (store.notifications.every((n) => n.read)) return store;
  const nextStore = {
    ...store,
    notifications: store.notifications.map((n) => (n.read ? n : { ...n, read: true })),
  };
  saveReplyNotificationStore(nextStore);
  return nextStore;
}

export function clearReplyNotifications(): ReplyNotificationStore {
  const store = loadReplyNotificationStore();
  if (store.notifications.length === 0) return store;
  const nextStore = { ...store, notifications: [] };
  saveReplyNotificationStore(nextStore);
  return nextStore;
}

let inFlightPoll: Promise<ReplyNotification[]> | null = null;

/**
 * Quietly polls /api/suggestions only when the user is watching at least one thread.
 * Zero unnecessary network calls for users who haven't submitted, commented, or followed anything.
 */
export async function pollReplyNotifications(): Promise<ReplyNotification[]> {
  const store = loadReplyNotificationStore();
  if (Object.keys(store.watched).length === 0) return [];
  if (inFlightPoll) return inFlightPoll;

  inFlightPoll = fetchSuggestions("newest")
    .then((data) => {
      const { added } = syncReplyNotificationsFromSuggestions(data.suggestions);
      return added;
    })
    .catch(() => [])
    .finally(() => {
      inFlightPoll = null;
    });

  return inFlightPoll;
}
