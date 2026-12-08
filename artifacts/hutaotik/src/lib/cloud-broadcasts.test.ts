import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLOUD_VAULT_STORAGE_KEY,
  deleteLocalCloudBroadcast,
  getUnseenCloudCount,
  loadCloudVault,
  markAllCloudBroadcastsSeen,
  mergeCloudBroadcastsIntoVault,
  saveCloudVault,
  type CloudVaultState,
} from "./cloud-broadcasts";

function stubBrowserStorage() {
  const store = new Map<string, string>();
  const storageMock = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  vi.stubGlobal("localStorage", storageMock);
  vi.stubGlobal("window", {
    dispatchEvent: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  return { store };
}

describe("cloud-broadcasts permanent local vault", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("permanently preserves saved cloud updates and announcements even when the remote feed becomes empty (DB gone)", () => {
    const empty: CloudVaultState = {
      version: 1,
      items: [],
      deletedIds: [],
      notifiedIds: [],
      lastSyncedAt: null,
      lastSyncStatus: "idle",
    };

    const incoming = [
      {
        id: "upd_1",
        kind: "update",
        versionName: "2.4.0",
        title: "HutaoTik v2.4.0 Available",
        message: "Faster downloads and smoother animations.",
        accentType: "update",
        actionUrl: "https://example.com/hutaotik-2.4.0.apk",
        sendPush: true,
        createdAt: "2026-01-10T10:00:00.000Z",
      },
      {
        id: "ann_1",
        kind: "announcement",
        versionName: null,
        title: "Server Maintenance Notice",
        message: "Cloud database is being upgraded tonight.",
        accentType: "info",
        actionUrl: "javascript:alert(1)",
        sendPush: true,
        createdAt: "2026-01-11T10:00:00.000Z",
      },
    ];

    const firstMerge = mergeCloudBroadcastsIntoVault(empty, incoming, "2026-01-11T11:00:00.000Z");
    expect(firstMerge.newlyAdded).toHaveLength(2);
    expect(firstMerge.next.items).toHaveLength(2);
    // Rejects non-https actionUrl
    const ann = firstMerge.next.items.find((i) => i.id === "ann_1");
    expect(ann?.actionUrl).toBeNull();
    const upd = firstMerge.next.items.find((i) => i.id === "upd_1");
    expect(upd?.actionUrl).toBe("https://example.com/hutaotik-2.4.0.apk");

    // Simulate remote database deleted / returning an empty feed
    const afterDbGone = mergeCloudBroadcastsIntoVault(
      firstMerge.next,
      [],
      "2026-01-12T12:00:00.000Z",
    );
    expect(afterDbGone.newlyAdded).toHaveLength(0);
    expect(afterDbGone.next.items).toHaveLength(2);
    expect(afterDbGone.next.items.map((i) => i.id).sort()).toEqual(["ann_1", "upd_1"]);
  });

  it("deletes an item locally and prevents future cloud syncs from re-adding it via tombstones", () => {
    const { store } = stubBrowserStorage();

    const base = mergeCloudBroadcastsIntoVault(
      loadCloudVault(),
      [
        {
          id: "upd_v3",
          kind: "update",
          versionName: "3.0.0",
          title: "Version 3.0",
          message: "Upgrade now.",
          accentType: "update",
          actionUrl: null,
          sendPush: true,
          createdAt: "2026-02-01T00:00:00.000Z",
        },
        {
          id: "ann_v3",
          kind: "announcement",
          versionName: null,
          title: "Welcome",
          message: "Saved locally.",
          accentType: "info",
          actionUrl: null,
          sendPush: false,
          createdAt: "2026-02-02T00:00:00.000Z",
        },
      ],
      "2026-02-02T01:00:00.000Z",
    ).next;
    saveCloudVault(base);
    expect(store.has(CLOUD_VAULT_STORAGE_KEY)).toBe(true);
    expect(getUnseenCloudCount(loadCloudVault())).toBe(2);

    // User clicks "Delete this if you've updated to the new version"
    const afterDelete = deleteLocalCloudBroadcast("upd_v3");
    expect(afterDelete.items.map((i) => i.id)).toEqual(["ann_v3"]);
    expect(afterDelete.deletedIds).toContain("upd_v3");

    // Re-syncing from server still containing upd_v3 must NOT restore it
    const resynced = mergeCloudBroadcastsIntoVault(
      afterDelete,
      [
        {
          id: "upd_v3",
          kind: "update",
          versionName: "3.0.0",
          title: "Version 3.0",
          message: "Upgrade now.",
          accentType: "update",
          actionUrl: null,
          sendPush: true,
          createdAt: "2026-02-01T00:00:00.000Z",
        },
      ],
      "2026-02-03T00:00:00.000Z",
    );
    expect(resynced.newlyAdded).toHaveLength(0);
    expect(resynced.next.items.map((i) => i.id)).toEqual(["ann_v3"]);

    // Marking announcements seen clears unseen count
    const seen = markAllCloudBroadcastsSeen("announcement");
    expect(getUnseenCloudCount(seen)).toBe(0);
  });
});
