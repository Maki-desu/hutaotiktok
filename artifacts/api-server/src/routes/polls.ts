import { Router, type IRouter } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { requireAdmin } from "../middlewares/admin";
import { logger } from "../lib/logger";
import { notifyCloudBroadcastDevices, type PushResult } from "../lib/push-notifications";
import { emitFleetEvent } from "../lib/fleet-events";
import { sanitizeSafeWebUrl } from "./admin";

const router: IRouter = Router();

export interface PollOptionRecord {
  id: string;
  label: string;
  imageUrl: string | null;
  votes: number;
}

export interface PollRecord {
  id: string;
  title: string;
  description: string;
  options: PollOptionRecord[];
  isActive: boolean;
  /** Optional ISO timestamp when poll automatically becomes visible */
  startsAt: string | null;
  /** Optional ISO timestamp when poll automatically closes */
  endsAt: string | null;
  allowVoteChange: boolean;
  createdAt: string;
  updatedAt: string;
  /** Map of voterId -> optionId */
  votesByVoter: Record<string, string>;
}

export interface PublicPollOption {
  id: string;
  label: string;
  imageUrl: string | null;
  votes: number;
}

export interface PublicPollView {
  id: string;
  title: string;
  description: string;
  options: PublicPollOption[];
  totalVotes: number;
  isActive: boolean;
  isOpenNow: boolean;
  startsAt: string | null;
  endsAt: string | null;
  allowVoteChange: boolean;
  userVoteOptionId: string | null;
  createdAt: string;
  updatedAt: string;
}

const POLL_ID_REGEX = /^[A-Za-z0-9_-]{4,64}$/;
const VOTER_ID_REGEX = /^[A-Za-z0-9_-]{6,80}$/;

function getPollsMirrorPath(): string {
  return path.resolve(
    process.env.POLLS_MIRROR_FILE || path.join(process.cwd(), "uploads", "lobby-polls.json"),
  );
}

let pollTableReady = false;

async function ensurePollsTable(): Promise<boolean> {
  if (pollTableReady) return true;
  try {
    if (typeof db?.execute !== "function") return false;
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS lobby_polls (
        id text PRIMARY KEY,
        payload text NOT NULL,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    pollTableReady = true;
    return true;
  } catch (err) {
    logger.warn({ err }, "Could not ensure lobby_polls table; using resilient JSON mirror.");
    return false;
  }
}

function parseOptionalIsoDate(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return null;
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

const SAFE_RELATIVE_IMAGE_PATH = /^\/(?:uploads|api\/uploads|assets|images)\/[A-Za-z0-9._/%-]+$/;
const SAFE_RASTER_DATA_URI = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_POLL_DATA_URI_CHARS = 1_500_000;

function sanitizePollImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:")) {
    if (trimmed.length <= MAX_POLL_DATA_URI_CHARS && SAFE_RASTER_DATA_URI.test(trimmed)) {
      return trimmed;
    }
    return null;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("..")) {
    if (SAFE_RELATIVE_IMAGE_PATH.test(trimmed)) {
      return trimmed;
    }
    return null;
  }
  return sanitizeSafeWebUrl(trimmed, { allowRelativeUploads: true });
}

function sanitizePollOptions(rawOptions: unknown, existingOptions?: PollOptionRecord[]): PollOptionRecord[] {
  if (!Array.isArray(rawOptions)) return [];
  const existingMap = new Map((existingOptions ?? []).map((opt) => [opt.id, opt]));
  const result: PollOptionRecord[] = [];
  const seen = new Set<string>();

  for (const item of rawOptions.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const label =
      typeof rec.label === "string"
        ? rec.label.replace(/[\r\n\t]+/g, " ").trim().slice(0, 100)
        : "";
    if (!label) continue;

    const rawId =
      typeof rec.id === "string" ? rec.id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) : "";
    const id = rawId || `opt_${result.length + 1}_${crypto.randomBytes(2).toString("hex")}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const imageUrl = sanitizePollImageUrl(rec.imageUrl);
    const prev = existingMap.get(id);
    const votes =
      typeof rec.votes === "number" && Number.isFinite(rec.votes) && rec.votes >= 0
        ? Math.floor(rec.votes)
        : prev?.votes ?? 0;

    result.push({
      id,
      label,
      imageUrl: imageUrl ?? null,
      votes,
    });
  }
  return result;
}

function recomputeVoteCounts(poll: PollRecord): PollRecord {
  const counts = new Map<string, number>();
  const validOptionIds = new Set(poll.options.map((o) => o.id));
  const cleanVotesByVoter: Record<string, string> = {};

  for (const [voterId, optionId] of Object.entries(poll.votesByVoter || {})) {
    if (!VOTER_ID_REGEX.test(voterId) || !validOptionIds.has(optionId)) continue;
    cleanVotesByVoter[voterId] = optionId;
    counts.set(optionId, (counts.get(optionId) ?? 0) + 1);
  }

  return {
    ...poll,
    votesByVoter: cleanVotesByVoter,
    options: poll.options.map((opt) => ({
      ...opt,
      votes: counts.get(opt.id) ?? 0,
    })),
  };
}

export function isPollOpenNow(poll: PollRecord, nowMs = Date.now()): boolean {
  if (!poll.isActive) return false;
  if (poll.startsAt) {
    const startMs = Date.parse(poll.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (poll.endsAt) {
    const endMs = Date.parse(poll.endsAt);
    if (Number.isFinite(endMs) && nowMs >= endMs) return false;
  }
  return true;
}

function toPublicPollView(poll: PollRecord, voterId?: string | null): PublicPollView {
  const clean = recomputeVoteCounts(poll);
  const totalVotes = clean.options.reduce((sum, opt) => sum + opt.votes, 0);
  const userVoteOptionId =
    voterId && VOTER_ID_REGEX.test(voterId) ? (clean.votesByVoter[voterId] ?? null) : null;
  return {
    id: clean.id,
    title: clean.title,
    description: clean.description,
    options: clean.options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      imageUrl: opt.imageUrl,
      votes: opt.votes,
    })),
    totalVotes,
    isActive: clean.isActive,
    isOpenNow: isPollOpenNow(clean),
    startsAt: clean.startsAt,
    endsAt: clean.endsAt,
    allowVoteChange: clean.allowVoteChange,
    userVoteOptionId,
    createdAt: clean.createdAt,
    updatedAt: clean.updatedAt,
  };
}

function readPollsMirror(): PollRecord[] {
  const filePath = getPollsMirrorPath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown[] }).items)
        ? (parsed as { items: unknown[] }).items
        : [];
    return items
      .filter((item): item is PollRecord => Boolean(item && typeof item === "object" && typeof (item as PollRecord).id === "string"))
      .map(recomputeVoteCounts)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch (err) {
    logger.warn({ err }, "Could not read lobby polls mirror file.");
    return [];
  }
}

async function writePollsMirror(polls: PollRecord[]): Promise<void> {
  const filePath = getPollsMirrorPath();
  const dir = path.dirname(filePath);
  const sorted = polls
    .map(recomputeVoteCounts)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 50);

  await fs.promises.mkdir(dir, { recursive: true });
  const tempPath = `${filePath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.promises.writeFile(
    tempPath,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items: sorted }, null, 2),
    "utf8",
  );
  await fs.promises.rename(tempPath, filePath);
}

async function loadAllPolls(): Promise<PollRecord[]> {
  const mirror = readPollsMirror();
  const dbReady = await ensurePollsTable();
  if (!dbReady) return mirror;
  try {
    const res = await db.execute(sql`SELECT payload FROM lobby_polls ORDER BY updated_at DESC LIMIT 50`);
    const rows = Array.isArray(res)
      ? (res as Array<{ payload?: string }>)
      : ((res as unknown as { rows?: Array<{ payload?: string }> }).rows ?? []);
    const byId = new Map<string, PollRecord>();
    for (const item of mirror) byId.set(item.id, item);
    for (const row of rows) {
      if (!row || typeof row.payload !== "string") continue;
      try {
        const parsed = JSON.parse(row.payload) as PollRecord;
        if (parsed?.id) byId.set(parsed.id, recomputeVoteCounts(parsed));
      } catch {
        /* ignore malformed row */
      }
    }
    return Array.from(byId.values()).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch (err) {
    logger.warn({ err }, "Falling back to mirror while loading lobby polls.");
    return mirror;
  }
}

async function persistPoll(poll: PollRecord): Promise<void> {
  const clean = recomputeVoteCounts(poll);
  const dbReady = await ensurePollsTable();
  if (dbReady) {
    try {
      const payload = JSON.stringify(clean);
      await db.execute(sql`
        INSERT INTO lobby_polls (id, payload, updated_at)
        VALUES (${clean.id}, ${payload}, NOW())
        ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
      `);
    } catch (err) {
      logger.warn({ err, pollId: clean.id }, "Could not upsert poll in DB; saved to mirror.");
    }
  }
  const existing = readPollsMirror();
  await writePollsMirror([clean, ...existing.filter((p) => p.id !== clean.id)]);
}

async function deletePollRecord(id: string): Promise<boolean> {
  let removed = false;
  const dbReady = await ensurePollsTable();
  if (dbReady) {
    try {
      await db.execute(sql`DELETE FROM lobby_polls WHERE id = ${id}`);
      removed = true;
    } catch (err) {
      logger.warn({ err, id }, "Could not delete poll from DB.");
    }
  }
  const existing = readPollsMirror();
  const next = existing.filter((p) => p.id !== id);
  if (next.length !== existing.length) {
    removed = true;
    await writePollsMirror(next);
  }
  return removed;
}

/* ── Public Endpoints ─────────────────────────────────────── */

router.get("/polls/active", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const voterId = typeof req.query.voterId === "string" ? req.query.voterId.trim() : null;
  const polls = await loadAllPolls();
  const nowMs = Date.now();
  const activePolls = polls.filter((poll) => isPollOpenNow(poll, nowMs));
  const views = activePolls.map((poll) => toPublicPollView(poll, voterId));

  res.json({
    poll: views[0] ?? null,
    polls: views,
    serverTime: new Date(nowMs).toISOString(),
  });
});

router.post("/polls/:id/vote", async (req, res): Promise<void> => {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!POLL_ID_REGEX.test(id)) {
    res.status(400).json({ error: "Invalid poll ID." });
    return;
  }

  const voterId = typeof req.body?.voterId === "string" ? req.body.voterId.trim() : "";
  const optionId = typeof req.body?.optionId === "string" ? req.body.optionId.trim() : "";
  if (!VOTER_ID_REGEX.test(voterId)) {
    res.status(400).json({ error: "A valid voter ID is required." });
    return;
  }

  const polls = await loadAllPolls();
  const poll = polls.find((p) => p.id === id);
  if (!poll) {
    res.status(404).json({ error: "Poll not found." });
    return;
  }

  if (!isPollOpenNow(poll)) {
    res.status(403).json({ error: "This poll is currently closed." });
    return;
  }

  if (!poll.options.some((o) => o.id === optionId)) {
    res.status(400).json({ error: "Selected poll option does not exist." });
    return;
  }

  const previousVote = poll.votesByVoter[voterId];
  if (previousVote && !poll.allowVoteChange && previousVote !== optionId) {
    res.status(409).json({ error: "You have already voted in this poll." });
    return;
  }

  const updated: PollRecord = recomputeVoteCounts({
    ...poll,
    votesByVoter: {
      ...poll.votesByVoter,
      [voterId]: optionId,
    },
    updatedAt: new Date().toISOString(),
  });

  await persistPoll(updated);
  res.json({ poll: toPublicPollView(updated, voterId) });
});

/* ── Admin Endpoints ──────────────────────────────────────── */

router.get("/admin/polls", requireAdmin, async (_req, res): Promise<void> => {
  const polls = await loadAllPolls();
  res.json({
    polls: polls.map((p) => toPublicPollView(p, null)),
    serverTime: new Date().toISOString(),
  });
});

router.post("/admin/polls", requireAdmin, async (req, res): Promise<void> => {
  const title =
    typeof req.body?.title === "string"
      ? req.body.title.replace(/[\r\n\t]+/g, " ").trim().slice(0, 140)
      : "";
  const description =
    typeof req.body?.description === "string"
      ? req.body.description.trim().slice(0, 600)
      : "";

  if (!title) {
    res.status(400).json({ error: "Poll title is required." });
    return;
  }

  const options = sanitizePollOptions(req.body?.options);
  if (options.length < 2) {
    res.status(400).json({ error: "Add at least 2 poll options." });
    return;
  }

  const startsAt = parseOptionalIsoDate(req.body?.startsAt);
  const endsAt = parseOptionalIsoDate(req.body?.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    res.status(400).json({ error: "End time must be after start time." });
    return;
  }

  const isActive = req.body?.isActive !== false;
  const allowVoteChange = req.body?.allowVoteChange !== false;
  const notifyUsers = req.body?.notifyUsers === true;

  const nowIso = new Date().toISOString();
  const id = `poll_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  const poll: PollRecord = {
    id,
    title,
    description,
    options,
    isActive,
    startsAt,
    endsAt,
    allowVoteChange,
    createdAt: nowIso,
    updatedAt: nowIso,
    votesByVoter: {},
  };

  await persistPoll(poll);

  let push: PushResult = { status: "skipped", deviceCount: 0, deliveredCount: 0 };
  if (notifyUsers) {
    push = await notifyCloudBroadcastDevices({
      id: `poll_notif_${id}`,
      kind: "announcement",
      versionName: null,
      title: `New Lobby Poll: ${title}`,
      message: description || `Vote now in the HutaoTik Lobby! (${options.length} choices)`,
      accentType: "info",
      actionUrl: null,
    });
  }

  emitFleetEvent("cloud_broadcast", `Lobby Poll · ${title}`);
  res.status(201).json({
    poll: toPublicPollView(poll, null),
    push,
  });
});

router.patch("/admin/polls/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!POLL_ID_REGEX.test(id)) {
    res.status(400).json({ error: "Invalid poll ID." });
    return;
  }

  const polls = await loadAllPolls();
  const existing = polls.find((p) => p.id === id);
  if (!existing) {
    res.status(404).json({ error: "Poll not found." });
    return;
  }

  const title =
    typeof req.body?.title === "string"
      ? req.body.title.replace(/[\r\n\t]+/g, " ").trim().slice(0, 140) || existing.title
      : existing.title;
  const description =
    typeof req.body?.description === "string"
      ? req.body.description.trim().slice(0, 600)
      : existing.description;
  const options =
    Array.isArray(req.body?.options)
      ? sanitizePollOptions(req.body.options, existing.options)
      : existing.options;

  if (options.length < 2) {
    res.status(400).json({ error: "A poll must have at least 2 options." });
    return;
  }

  const startsAt =
    req.body?.startsAt !== undefined ? parseOptionalIsoDate(req.body.startsAt) : existing.startsAt;
  const endsAt =
    req.body?.endsAt !== undefined ? parseOptionalIsoDate(req.body.endsAt) : existing.endsAt;

  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    res.status(400).json({ error: "End time must be after start time." });
    return;
  }

  const updated: PollRecord = recomputeVoteCounts({
    ...existing,
    title,
    description,
    options,
    isActive: typeof req.body?.isActive === "boolean" ? req.body.isActive : existing.isActive,
    allowVoteChange:
      typeof req.body?.allowVoteChange === "boolean"
        ? req.body.allowVoteChange
        : existing.allowVoteChange,
    startsAt,
    endsAt,
    updatedAt: new Date().toISOString(),
  });

  await persistPoll(updated);
  res.json({ poll: toPublicPollView(updated, null) });
});

router.post("/admin/polls/:id/notify", requireAdmin, async (req, res): Promise<void> => {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!POLL_ID_REGEX.test(id)) {
    res.status(400).json({ error: "Invalid poll ID." });
    return;
  }

  const polls = await loadAllPolls();
  const poll = polls.find((p) => p.id === id);
  if (!poll) {
    res.status(404).json({ error: "Poll not found." });
    return;
  }

  const push = await notifyCloudBroadcastDevices({
    id: `poll_push_${id}_${Date.now().toString(36)}`,
    kind: "announcement",
    versionName: null,
    title: `Vote Now: ${poll.title}`,
    message: poll.description || `A live community poll is open in the HutaoTik Lobby!`,
    accentType: "info",
    actionUrl: null,
  });

  res.json({ success: true, push });
});

router.delete("/admin/polls/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = typeof req.params.id === "string" ? req.params.id.trim() : "";
  if (!POLL_ID_REGEX.test(id)) {
    res.status(400).json({ error: "Invalid poll ID." });
    return;
  }
  const removed = await deletePollRecord(id);
  if (!removed) {
    res.status(404).json({ error: "Poll not found." });
    return;
  }
  res.json({ success: true, id });
});

export default router;
