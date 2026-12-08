import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SuggestionItem } from "./suggestions";
import {
  buildSuggestionDeepLink,
  clearReplyNotifications,
  getUnreadCountForThread,
  getUnreadReplyCount,
  isWatchingThread,
  loadReplyNotificationStore,
  markAllReplyNotificationsRead,
  markReplyNotificationRead,
  markThreadNotificationsRead,
  parseSuggestionDeepLink,
  syncReplyNotificationsFromSuggestions,
  unwatchSuggestionThread,
  watchSuggestionThread,
} from "./reply-notifications";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
  };
}

function makeSuggestion(overrides: Partial<SuggestionItem> = {}): SuggestionItem {
  return {
    id: 10,
    authorName: "Rover",
    content: "[Bug] Download button freezes on slow Wi-Fi",
    imageUrls: [],
    status: "reviewing",
    upvotes: 1,
    hasUpvoted: true,
    adminNote: null,
    reviewedAt: null,
    archivedAt: null,
    autoArchiveAt: null,
    comments: [],
    commentCount: 0,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

describe("reply-notifications", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds and parses suggestion deep links with optional comment IDs", () => {
    expect(buildSuggestionDeepLink(42)).toBe("/suggestions?thread=42");
    expect(buildSuggestionDeepLink(42, 99)).toBe("/suggestions?thread=42&comment=99");

    expect(parseSuggestionDeepLink("#/suggestions?thread=42&comment=99")).toEqual({
      threadId: 42,
      commentId: 99,
    });
    expect(parseSuggestionDeepLink("#/suggestions?thread=15")).toEqual({
      threadId: 15,
      commentId: null,
    });
    expect(parseSuggestionDeepLink("#/history?thread=15")).toEqual({
      threadId: null,
      commentId: null,
    });
  });

  it("notifies when admin replies via adminNote or posts a follow-up comment without duplicating", () => {
    const initial = makeSuggestion({ id: 10 });
    watchSuggestionThread(initial, { role: "author" });
    expect(isWatchingThread(10)).toBe(true);
    expect(getUnreadReplyCount()).toBe(0);

    const withAdminReply = makeSuggestion({
      id: 10,
      adminNote: "Fixed in v2.4!",
      reviewedAt: "2026-12-01T12:00:00.000Z",
      comments: [
        {
          id: 501,
          suggestionId: 10,
          authorName: "Admin",
          content: "Let us know if the patch works for you.",
          isAdmin: true,
          replyTo: null,
          createdAt: "2026-12-01T12:05:00.000Z",
        },
      ],
      commentCount: 1,
    });

    const firstSync = syncReplyNotificationsFromSuggestions([withAdminReply]);
    expect(firstSync.added).toHaveLength(2);
    expect(getUnreadReplyCount()).toBe(2);
    expect(getUnreadCountForThread(10)).toBe(2);

    // Syncing the same snapshot again must not duplicate alerts
    const secondSync = syncReplyNotificationsFromSuggestions([withAdminReply]);
    expect(secondSync.added).toHaveLength(0);
    expect(getUnreadReplyCount()).toBe(2);
  });

  it("never notifies for pre-existing comments or the user's own comments", () => {
    const existingThread = makeSuggestion({
      id: 22,
      content: "Add custom playback speed",
      comments: [
        {
          id: 100,
          suggestionId: 22,
          authorName: "EarlierUser",
          content: "Old comment before I joined",
          isAdmin: false,
          replyTo: null,
          createdAt: "2026-12-01T08:00:00.000Z",
        },
      ],
      commentCount: 1,
    });

    // User posts comment #101 on this thread
    watchSuggestionThread(existingThread, {
      role: "participant",
      ownCommentId: 101,
    });

    const updatedThread = makeSuggestion({
      ...existingThread,
      comments: [
        ...(existingThread.comments ?? []),
        {
          id: 101,
          suggestionId: 22,
          authorName: "Me",
          content: "Me too, 1.5x would be great!",
          isAdmin: false,
          replyTo: null,
          createdAt: "2026-12-01T09:00:00.000Z",
        },
        {
          id: 102,
          suggestionId: 22,
          authorName: "SigrikaFan",
          content: "Seconding this!",
          isAdmin: false,
          replyTo: null,
          createdAt: "2026-12-01T09:30:00.000Z",
        },
      ],
      commentCount: 3,
    });

    const { added } = syncReplyNotificationsFromSuggestions([updatedThread]);
    expect(added).toHaveLength(1);
    expect(added[0]?.commentId).toBe(102);
    expect(added[0]?.authorName).toBe("SigrikaFan");
    expect(added[0]?.kind).toBe("user_comment");
  });

  it("marks individual, thread, and all notifications as read, clears, and unwatches cleanly", () => {
    watchSuggestionThread(makeSuggestion({ id: 30 }), { role: "author" });
    watchSuggestionThread(makeSuggestion({ id: 31 }), { role: "follower" });

    syncReplyNotificationsFromSuggestions([
      makeSuggestion({
        id: 30,
        adminNote: "Approved!",
        reviewedAt: "2026-12-01T11:00:00.000Z",
      }),
      makeSuggestion({
        id: 31,
        comments: [
          {
            id: 701,
            suggestionId: 31,
            authorName: "Alex",
            content: "Any update?",
            isAdmin: false,
            replyTo: null,
            createdAt: "2026-12-01T11:10:00.000Z",
          },
        ],
      }),
    ]);

    expect(getUnreadReplyCount()).toBe(2);
    const firstId = loadReplyNotificationStore().notifications[0]!.id;
    markReplyNotificationRead(firstId);
    expect(getUnreadReplyCount()).toBe(1);

    markThreadNotificationsRead(30);
    markAllReplyNotificationsRead();
    expect(getUnreadReplyCount()).toBe(0);

    clearReplyNotifications();
    expect(loadReplyNotificationStore().notifications).toHaveLength(0);

    unwatchSuggestionThread(31);
    expect(isWatchingThread(31)).toBe(false);
    expect(isWatchingThread(30)).toBe(true);
  });
});
