import { apiUrl } from "./api-url";

export const POLL_VOTER_ID_STORAGE_KEY = "hutaotik-poll-voter-id-v1";

export interface PollOptionView {
  id: string;
  label: string;
  imageUrl: string | null;
  votes: number;
}

export interface LobbyPoll {
  id: string;
  title: string;
  description: string | null;
  options: PollOptionView[];
  totalVotes: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  allowVoteChange: boolean;
  createdAt: string;
  userVoteOptionId?: string | null;
}

export function getOrCreatePollVoterId(): string {
  if (typeof window === "undefined") return "server-voter";
  try {
    const existing = window.localStorage.getItem(POLL_VOTER_ID_STORAGE_KEY)?.trim();
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `voter_${crypto.randomUUID()}`
        : `voter_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(POLL_VOTER_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `voter_${Date.now().toString(36)}`;
  }
}

export function calculateOptionPercent(votes: number, totalVotes: number): number {
  if (!Number.isFinite(votes) || !Number.isFinite(totalVotes) || totalVotes <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((votes / totalVotes) * 100)));
}

export function getPollStatusBadge(
  poll: Pick<LobbyPoll, "isActive" | "startsAt" | "endsAt">,
  nowMs = Date.now(),
): { state: "live" | "scheduled" | "ended" | "off"; label: string } {
  if (!poll.isActive) return { state: "off", label: "Paused" };
  if (poll.startsAt) {
    const startMs = Date.parse(poll.startsAt);
    if (Number.isFinite(startMs) && startMs > nowMs) {
      return { state: "scheduled", label: "Scheduled" };
    }
  }
  if (poll.endsAt) {
    const endMs = Date.parse(poll.endsAt);
    if (Number.isFinite(endMs) && endMs <= nowMs) {
      return { state: "ended", label: "Ended" };
    }
  }
  return { state: "live", label: "Live in Lobby" };
}

export async function fetchActiveLobbyPolls(voterId?: string): Promise<LobbyPoll[]> {
  const vid = voterId || getOrCreatePollVoterId();
  const res = await fetch(apiUrl(`/api/polls/active?voterId=${encodeURIComponent(vid)}`));
  if (!res.ok) return [];
  const data = (await res.json()) as { polls?: LobbyPoll[] };
  return Array.isArray(data.polls) ? data.polls : [];
}

export async function castLobbyPollVote(
  pollId: string,
  optionId: string,
  voterId?: string,
): Promise<LobbyPoll> {
  const vid = voterId || getOrCreatePollVoterId();
  const res = await fetch(apiUrl(`/api/polls/${encodeURIComponent(pollId)}/vote`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ optionId, voterId: vid }),
  });
  const data = (await res.json()) as { poll?: LobbyPoll; error?: string };
  if (!res.ok || !data.poll) {
    throw new Error(data.error || "Could not submit your vote.");
  }
  return data.poll;
}

export type AdminAuthInput = string | Record<string, string>;

export function buildAdminAuthHeaders(
  auth: AdminAuthInput,
  includeJson = false,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) headers["Content-Type"] = "application/json";
  if (typeof auth === "string") {
    const trimmed = auth.trim();
    if (trimmed) headers["x-admin-token"] = trimmed;
  } else if (auth && typeof auth === "object") {
    for (const [key, value] of Object.entries(auth)) {
      if (typeof value === "string" && value.trim()) {
        headers[key] = value.trim();
      }
    }
  }
  return headers;
}

export async function fetchAdminPolls(adminAuth: AdminAuthInput): Promise<LobbyPoll[]> {
  const res = await fetch(apiUrl("/api/admin/polls"), {
    headers: buildAdminAuthHeaders(adminAuth, false),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { polls?: LobbyPoll[]; error?: string };
  if (!res.ok) throw new Error(data.error || "Could not load polls.");
  return Array.isArray(data.polls) ? data.polls : [];
}

export interface CreateAdminPollInput {
  title: string;
  description?: string | null;
  options: Array<{ id?: string; label: string; imageUrl?: string | null }>;
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  allowVoteChange?: boolean;
  notifyUsers?: boolean;
}

export async function createAdminPoll(
  adminAuth: AdminAuthInput,
  input: CreateAdminPollInput,
): Promise<{ poll: LobbyPoll; notifiedDevices: number }> {
  const res = await fetch(apiUrl("/api/admin/polls"), {
    method: "POST",
    headers: buildAdminAuthHeaders(adminAuth, true),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    poll?: LobbyPoll;
    push?: { deliveredCount?: number; deviceCount?: number };
    error?: string;
  };
  if (!res.ok || !data.poll) throw new Error(data.error || "Could not create poll.");
  return { poll: data.poll, notifiedDevices: data.push?.deliveredCount ?? 0 };
}

export async function updateAdminPoll(
  adminAuth: AdminAuthInput,
  pollId: string,
  patch: Partial<CreateAdminPollInput>,
): Promise<LobbyPoll> {
  const res = await fetch(apiUrl(`/api/admin/polls/${encodeURIComponent(pollId)}`), {
    method: "PATCH",
    headers: buildAdminAuthHeaders(adminAuth, true),
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { poll?: LobbyPoll; error?: string };
  if (!res.ok || !data.poll) throw new Error(data.error || "Could not update poll.");
  return data.poll;
}

export async function deleteAdminPoll(adminAuth: AdminAuthInput, pollId: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/admin/polls/${encodeURIComponent(pollId)}`), {
    method: "DELETE",
    headers: buildAdminAuthHeaders(adminAuth, false),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Could not delete poll.");
  }
}

export async function notifyAdminPoll(
  adminAuth: AdminAuthInput,
  pollId: string,
): Promise<{ notifiedDevices: number; failedDevices: number }> {
  const res = await fetch(apiUrl(`/api/admin/polls/${encodeURIComponent(pollId)}/notify`), {
    method: "POST",
    headers: buildAdminAuthHeaders(adminAuth, false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    push?: { deliveredCount?: number; deviceCount?: number };
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || "Could not notify users.");
  const delivered = data.push?.deliveredCount ?? 0;
  const total = data.push?.deviceCount ?? delivered;
  return {
    notifiedDevices: delivered,
    failedDevices: Math.max(0, total - delivered),
  };
}
