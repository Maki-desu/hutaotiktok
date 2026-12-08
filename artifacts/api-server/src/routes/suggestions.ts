import { Router, type IRouter, type RequestHandler } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import {
  db,
  suggestionCommentsTable,
  suggestionsTable,
  suggestionVotesTable,
  type Suggestion,
  type SuggestionComment,
} from "@workspace/db";
import { requireAdmin } from "../middlewares/admin";
import { logger } from "../lib/logger";
import {
  inspectUploadedImageFormat,
  MAX_SUGGESTION_IMAGE_BYTES,
  MAX_SUGGESTION_IMAGES,
  parseStoredImageUrls,
  resolveConfinedSuggestionFile,
  serializeImageUrls,
  SUGGESTION_UPLOAD_URL_PREFIX,
} from "../lib/suggestion-images";

const router: IRouter = Router();

export const SUGGESTION_AUTO_ARCHIVE_DAYS = 3;
export const SUGGESTION_AUTO_ARCHIVE_MS = SUGGESTION_AUTO_ARCHIVE_DAYS * 24 * 60 * 60 * 1000;
const ALLOWED_STATUSES = new Set(["reviewing", "approved", "rejected", "archived"] as const);
type SuggestionStatus = "reviewing" | "approved" | "rejected" | "archived";

const SUGGESTION_UPLOAD_DIR = path.resolve(process.cwd(), "uploads", "suggestions");
if (!fs.existsSync(SUGGESTION_UPLOAD_DIR)) {
  fs.mkdirSync(SUGGESTION_UPLOAD_DIR, { recursive: true });
}

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);

let suggestionsSchemaEnsured = false;
let suggestionsSchemaPromise: Promise<void> | null = null;

export async function ensureSuggestionsSchema(): Promise<void> {
  if (suggestionsSchemaEnsured) return;
  if (suggestionsSchemaPromise) return suggestionsSchemaPromise;

  suggestionsSchemaPromise = (async () => {
    try {
      if (typeof db?.execute === "function") {
        await db.execute(sql`
          ALTER TABLE suggestions
            ADD COLUMN IF NOT EXISTS image_urls text
        `);
        await db.execute(sql`
          CREATE TABLE IF NOT EXISTS suggestion_comments (
            id serial PRIMARY KEY,
            suggestion_id integer NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE,
            author_name text NOT NULL DEFAULT 'Anonymous',
            content text NOT NULL,
            is_admin boolean NOT NULL DEFAULT false,
            reply_to text,
            created_at timestamp NOT NULL DEFAULT now()
          )
        `);
        await db.execute(sql`
          CREATE INDEX IF NOT EXISTS suggestion_comments_suggestion_created_idx
            ON suggestion_comments (suggestion_id, created_at)
        `);
      }
      suggestionsSchemaEnsured = true;
    } catch (err) {
      logger.warn({ err }, "Could not auto-ensure suggestions schema tables and columns.");
    } finally {
      suggestionsSchemaPromise = null;
    }
  })();

  return suggestionsSchemaPromise;
}

const suggestionImageStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      if (!fs.existsSync(SUGGESTION_UPLOAD_DIR)) {
        fs.mkdirSync(SUGGESTION_UPLOAD_DIR, { recursive: true });
      }
      cb(null, SUGGESTION_UPLOAD_DIR);
    } catch (err) {
      cb(err instanceof Error ? err : new Error("Could not prepare upload folder."), SUGGESTION_UPLOAD_DIR);
    }
  },
  filename(_req, _file, cb) {
    cb(null, `tmp-${crypto.randomBytes(16).toString("hex")}`);
  },
});

const suggestionImageUpload = multer({
  storage: suggestionImageStorage,
  limits: {
    fileSize: MAX_SUGGESTION_IMAGE_BYTES,
    files: MAX_SUGGESTION_IMAGES,
  },
  fileFilter(_req, file, cb) {
    const mime = (file.mimetype || "").toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      cb(new Error("Only PNG, JPEG, WebP, or GIF images are supported."));
      return;
    }
    cb(null, true);
  },
});

const handleOptionalSuggestionImages: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) {
    next();
    return;
  }
  suggestionImageUpload.array("images", MAX_SUGGESTION_IMAGES)(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({ error: "Each image must be 5 MB or smaller." });
        return;
      }
      if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
        res.status(400).json({ error: `You can attach up to ${MAX_SUGGESTION_IMAGES} images per report.` });
        return;
      }
      res.status(400).json({ error: `Image upload error: ${err.message}` });
      return;
    }
    res.status(400).json({
      error: err instanceof Error ? err.message : "Could not process uploaded images.",
    });
  });
};

async function cleanupFiles(paths: string[]): Promise<void> {
  await Promise.all(
    paths.map(async (filePath) => {
      try {
        await fs.promises.unlink(filePath);
      } catch {
        /* ignore missing file */
      }
    }),
  );
}

// Lightweight per-IP rate limiter to prevent spam (max 6 submissions per 5 minutes)
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX = 6;
const recentSubmissionsByIp = new Map<string, number[]>();

// Comment rate limiter (max 15 comments per 5 minutes per IP)
const COMMENT_RATE_LIMIT_MAX = 15;
const recentCommentsByIp = new Map<string, number[]>();

function checkIpRateLimit(
  bucket: Map<string, number[]>,
  ip: string,
  maxRequests: number,
  nowMs = Date.now(),
): boolean {
  const history = bucket.get(ip) ?? [];
  const fresh = history.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
  if (fresh.length >= maxRequests) {
    bucket.set(ip, fresh);
    return true;
  }
  fresh.push(nowMs);
  bucket.set(ip, fresh);
  if (bucket.size > 500) {
    for (const [key, timestamps] of bucket.entries()) {
      if (timestamps.every((ts) => nowMs - ts >= RATE_LIMIT_WINDOW_MS)) {
        bucket.delete(key);
      }
    }
  }
  return false;
}

function isRateLimited(ip: string, nowMs = Date.now()): boolean {
  return checkIpRateLimit(recentSubmissionsByIp, ip, RATE_LIMIT_MAX, nowMs);
}

function isCommentRateLimited(ip: string, nowMs = Date.now()): boolean {
  return checkIpRateLimit(recentCommentsByIp, ip, COMMENT_RATE_LIMIT_MAX, nowMs);
}

function extractClientIp(req: { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } }): string {
  return (
    (typeof req.headers["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
      : undefined) ||
    req.socket.remoteAddress ||
    "unknown"
  );
}

function isValidVoterId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(value);
}

export function getAutoArchiveCutoff(now = new Date()): Date {
  return new Date(now.getTime() - SUGGESTION_AUTO_ARCHIVE_MS);
}

export async function archiveStaleSuggestions(now = new Date()): Promise<number> {
  const cutoff = getAutoArchiveCutoff(now);
  try {
    const archived = await db
      .update(suggestionsTable)
      .set({
        status: "archived",
        archivedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(suggestionsTable.status, "reviewing"),
          lte(suggestionsTable.createdAt, cutoff),
        ),
      )
      .returning({ id: suggestionsTable.id });
    return archived.length;
  } catch (err) {
    logger.error({ err }, "Failed to auto-archive stale suggestions.");
    return 0;
  }
}

interface SerializedSuggestionComment {
  id: number;
  suggestionId: number;
  authorName: string;
  content: string;
  isAdmin: boolean;
  replyTo: "admin" | null;
  createdAt: string;
}

function serializeComment(row: SuggestionComment): SerializedSuggestionComment {
  return {
    id: row.id,
    suggestionId: row.suggestionId,
    authorName: row.authorName || (row.isAdmin ? "Admin" : "Anonymous"),
    content: row.content,
    isAdmin: Boolean(row.isAdmin),
    replyTo: row.replyTo === "admin" ? "admin" : null,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString(),
  };
}

async function loadCommentsBySuggestionId(
  suggestionIds: number[],
): Promise<Map<number, SerializedSuggestionComment[]>> {
  const map = new Map<number, SerializedSuggestionComment[]>();
  if (suggestionIds.length === 0) return map;

  try {
    const rows = await db
      .select()
      .from(suggestionCommentsTable)
      .where(inArray(suggestionCommentsTable.suggestionId, suggestionIds))
      .orderBy(asc(suggestionCommentsTable.createdAt), asc(suggestionCommentsTable.id));

    for (const row of rows) {
      const serialized = serializeComment(row);
      const list = map.get(row.suggestionId);
      if (list) {
        list.push(serialized);
      } else {
        map.set(row.suggestionId, [serialized]);
      }
    }
  } catch (err) {
    logger.warn({ err }, "Could not load suggestion comments.");
  }

  return map;
}

function serializeSuggestion(
  row: Suggestion,
  votedIds?: Set<number>,
  commentsBySuggestion?: Map<number, SerializedSuggestionComment[]>,
) {
  const status: SuggestionStatus = ALLOWED_STATUSES.has(row.status as SuggestionStatus)
    ? (row.status as SuggestionStatus)
    : "reviewing";
  const autoArchiveAt =
    status === "reviewing"
      ? new Date(row.createdAt.getTime() + SUGGESTION_AUTO_ARCHIVE_MS).toISOString()
      : null;
  const comments = commentsBySuggestion?.get(row.id) ?? [];

  return {
    id: row.id,
    authorName: row.authorName || "Anonymous",
    content: row.content,
    imageUrls: parseStoredImageUrls(row.imageUrls),
    status,
    upvotes: Math.max(0, row.upvotes ?? 0),
    hasUpvoted: votedIds ? votedIds.has(row.id) : false,
    adminNote: row.adminNote ?? null,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    autoArchiveAt,
    comments,
    commentCount: comments.length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildCounts(rows: Suggestion[]) {
  let reviewing = 0;
  let approved = 0;
  let rejected = 0;
  let archived = 0;

  for (const row of rows) {
    if (row.status === "approved") approved += 1;
    else if (row.status === "rejected") rejected += 1;
    else if (row.status === "archived") archived += 1;
    else reviewing += 1;
  }

  return {
    total: rows.length,
    reviewing,
    approved,
    rejected,
    archived,
  };
}

/* ── Public Suggestion Endpoints (hutaotik.apk) ────────────── */

router.get("/suggestions", async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();
  await archiveStaleSuggestions();

  const sortByTop = req.query.sort === "top";
  const voterId = isValidVoterId(req.query.voterId) ? req.query.voterId : null;

  const [rows, voterRows] = await Promise.all([
    db
      .select()
      .from(suggestionsTable)
      .orderBy(
        ...(sortByTop
          ? [desc(suggestionsTable.upvotes), desc(suggestionsTable.createdAt)]
          : [desc(suggestionsTable.createdAt)]),
      )
      .limit(120),
    voterId
      ? db
          .select({ suggestionId: suggestionVotesTable.suggestionId })
          .from(suggestionVotesTable)
          .where(eq(suggestionVotesTable.voterId, voterId))
      : Promise.resolve([]),
  ]);

  const votedIds = new Set(voterRows.map((v) => v.suggestionId));
  const commentsBySuggestion = await loadCommentsBySuggestionId(rows.map((row) => row.id));

  res.json({
    suggestions: rows.map((row) => serializeSuggestion(row, votedIds, commentsBySuggestion)),
    counts: buildCounts(rows),
    autoArchiveDays: SUGGESTION_AUTO_ARCHIVE_DAYS,
  });
});

router.post("/suggestions", handleOptionalSuggestionImages, async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();

  const uploadedFiles = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
  const tempPaths = uploadedFiles.map((f) => f.path);
  const finalizedPaths: string[] = [];

  const rollbackFiles = async () => {
    await cleanupFiles([...tempPaths, ...finalizedPaths]);
  };

  const clientIp =
    (typeof req.headers["x-forwarded-for"] === "string"
      ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
      : undefined) ||
    req.socket.remoteAddress ||
    "unknown";

  if (isRateLimited(clientIp)) {
    await rollbackFiles();
    res.status(429).json({
      error: "You have sent too many reports recently. Please wait a few minutes and try again.",
    });
    return;
  }

  const rawContent = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  const rawAuthor = typeof req.body?.authorName === "string" ? req.body.authorName.trim() : "";
  const voterId = isValidVoterId(req.body?.voterId) ? req.body.voterId : null;

  if (rawContent.length < 3 || rawContent.length > 1000) {
    await rollbackFiles();
    res.status(400).json({
      error: "Please write a report or suggestion between 3 and 1,000 characters.",
    });
    return;
  }

  if (rawAuthor.length > 40) {
    await rollbackFiles();
    res.status(400).json({
      error: "Name must be 40 characters or fewer.",
    });
    return;
  }

  const storedImageUrls: string[] = [];
  try {
    for (const file of uploadedFiles) {
      const verified = await inspectUploadedImageFormat(file.path);
      if (!verified) {
        await rollbackFiles();
        res.status(400).json({
          error: "One of the uploaded files is not a valid PNG, JPEG, WebP, or GIF image.",
        });
        return;
      }
      const finalName = `${crypto.randomBytes(16).toString("hex")}${verified.ext}`;
      const finalPath = path.resolve(SUGGESTION_UPLOAD_DIR, finalName);
      if (!finalPath.startsWith(SUGGESTION_UPLOAD_DIR + path.sep)) {
        await rollbackFiles();
        res.status(400).json({ error: "Invalid image filename." });
        return;
      }
      await fs.promises.rename(file.path, finalPath);
      finalizedPaths.push(finalPath);
      storedImageUrls.push(`${SUGGESTION_UPLOAD_URL_PREFIX}${finalName}`);
    }
  } catch (err) {
    await rollbackFiles();
    logger.error({ err }, "Failed to process uploaded suggestion images.");
    res.status(500).json({ error: "Could not save attached images. Please try again." });
    return;
  }

  const now = new Date();
  let created: Suggestion | undefined;
  try {
    const [row] = await db
      .insert(suggestionsTable)
      .values({
        authorName: rawAuthor || "Anonymous",
        content: rawContent,
        imageUrls: serializeImageUrls(storedImageUrls),
        status: "reviewing",
        upvotes: voterId ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    created = row;
  } catch (err) {
    await rollbackFiles();
    logger.error({ err }, "Failed to save suggestion.");
    res.status(500).json({ error: "Could not save submission. Please try again." });
    return;
  }

  const votedIds = new Set<number>();
  if (voterId && created) {
    try {
      await db
        .insert(suggestionVotesTable)
        .values({ suggestionId: created.id, voterId })
        .onConflictDoNothing();
      votedIds.add(created.id);
    } catch {
      /* non-fatal auto-upvote */
    }
  }

  res.status(201).json({
    suggestion: serializeSuggestion(created, votedIds),
  });
});

router.post("/suggestions/:id/upvote", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  const voterId = req.body?.voterId;
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Invalid suggestion ID." });
    return;
  }
  if (!isValidVoterId(voterId)) {
    res.status(400).json({ error: "Valid voter ID is required." });
    return;
  }

  const [existingSuggestion] = await db
    .select({ id: suggestionsTable.id })
    .from(suggestionsTable)
    .where(eq(suggestionsTable.id, id))
    .limit(1);

  if (!existingSuggestion) {
    res.status(404).json({ error: "Suggestion not found." });
    return;
  }

  const deletedVote = await db
    .delete(suggestionVotesTable)
    .where(
      and(
        eq(suggestionVotesTable.suggestionId, id),
        eq(suggestionVotesTable.voterId, voterId),
      ),
    )
    .returning({ id: suggestionVotesTable.id });

  let hasUpvoted: boolean;
  if (deletedVote.length > 0) {
    hasUpvoted = false;
  } else {
    await db
      .insert(suggestionVotesTable)
      .values({ suggestionId: id, voterId })
      .onConflictDoNothing();
    hasUpvoted = true;
  }

  const [voteCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(suggestionVotesTable)
    .where(eq(suggestionVotesTable.suggestionId, id));

  const nextUpvotes = Math.max(0, voteCountRow?.count ?? 0);
  await db
    .update(suggestionsTable)
    .set({ upvotes: nextUpvotes })
    .where(eq(suggestionsTable.id, id));

  res.json({
    id,
    upvotes: nextUpvotes,
    hasUpvoted,
  });
});

router.post("/suggestions/:id/comments", async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();

  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Invalid suggestion ID." });
    return;
  }

  const clientIp = extractClientIp(req);
  if (isCommentRateLimited(clientIp)) {
    res.status(429).json({
      error: "You are commenting too quickly. Please wait a few minutes and try again.",
    });
    return;
  }

  const rawContent = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  const rawAuthor = typeof req.body?.authorName === "string" ? req.body.authorName.trim() : "";
  const rawReplyTo = req.body?.replyTo;

  if (rawContent.length < 2 || rawContent.length > 600) {
    res.status(400).json({
      error: "Comment must be between 2 and 600 characters.",
    });
    return;
  }

  if (rawAuthor.length > 40) {
    res.status(400).json({
      error: "Name must be 40 characters or fewer.",
    });
    return;
  }

  if (rawReplyTo !== undefined && rawReplyTo !== null && rawReplyTo !== "admin") {
    res.status(400).json({ error: "Invalid reply target." });
    return;
  }

  const [existingSuggestion] = await db
    .select({ id: suggestionsTable.id, adminNote: suggestionsTable.adminNote })
    .from(suggestionsTable)
    .where(eq(suggestionsTable.id, id))
    .limit(1);

  if (!existingSuggestion) {
    res.status(404).json({ error: "Suggestion not found." });
    return;
  }

  const replyTo: "admin" | null = rawReplyTo === "admin" ? "admin" : null;
  if (replyTo === "admin" && !existingSuggestion.adminNote?.trim()) {
    const existingAdminComment = await db
      .select({ id: suggestionCommentsTable.id })
      .from(suggestionCommentsTable)
      .where(
        and(
          eq(suggestionCommentsTable.suggestionId, id),
          eq(suggestionCommentsTable.isAdmin, true),
        ),
      )
      .limit(1);
    if (existingAdminComment.length === 0) {
      res.status(400).json({ error: "There is no admin reply on this item to reply to yet." });
      return;
    }
  }

  const [created] = await db
    .insert(suggestionCommentsTable)
    .values({
      suggestionId: id,
      authorName: rawAuthor || "Anonymous",
      content: rawContent,
      isAdmin: false,
      replyTo,
      createdAt: new Date(),
    })
    .returning();

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(suggestionCommentsTable)
    .where(eq(suggestionCommentsTable.suggestionId, id));

  res.status(201).json({
    comment: serializeComment(created),
    commentCount: Math.max(1, countRow?.count ?? 1),
  });
});

/* ── Admin Suggestion Box Endpoints (Hutaotik-Admin.apk) ───── */

router.get("/admin/suggestions", requireAdmin, async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();
  await archiveStaleSuggestions();

  const sortByTop = req.query.sort === "top";
  const rows = await db
    .select()
    .from(suggestionsTable)
    .orderBy(
      ...(sortByTop
        ? [desc(suggestionsTable.upvotes), desc(suggestionsTable.createdAt)]
        : [desc(suggestionsTable.createdAt)]),
    )
    .limit(200);

  const commentsBySuggestion = await loadCommentsBySuggestionId(rows.map((row) => row.id));

  res.json({
    suggestions: rows.map((row) => serializeSuggestion(row, undefined, commentsBySuggestion)),
    counts: buildCounts(rows),
    autoArchiveDays: SUGGESTION_AUTO_ARCHIVE_DAYS,
  });
});

router.patch("/admin/suggestions/:id", requireAdmin, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Invalid suggestion ID." });
    return;
  }

  const now = new Date();
  const updates: Partial<typeof suggestionsTable.$inferInsert> = {
    updatedAt: now,
  };

  if (req.body?.status !== undefined) {
    if (
      typeof req.body.status !== "string" ||
      !ALLOWED_STATUSES.has(req.body.status as SuggestionStatus)
    ) {
      res.status(400).json({ error: "Status must be reviewing, approved, rejected, or archived." });
      return;
    }
    const nextStatus = req.body.status as SuggestionStatus;
    updates.status = nextStatus;

    if (nextStatus === "approved" || nextStatus === "rejected") {
      updates.reviewedAt = now;
      updates.archivedAt = null;
    } else if (nextStatus === "archived") {
      updates.archivedAt = now;
    } else {
      updates.reviewedAt = null;
      updates.archivedAt = null;
      updates.createdAt = now;
    }
  }

  if (req.body?.adminNote !== undefined) {
    if (req.body.adminNote === null || req.body.adminNote === "") {
      updates.adminNote = null;
    } else if (typeof req.body.adminNote === "string" && req.body.adminNote.trim().length <= 500) {
      updates.adminNote = req.body.adminNote.trim();
    } else {
      res.status(400).json({ error: "Admin note must be 500 characters or fewer." });
      return;
    }
  }

  const [updated] = await db
    .update(suggestionsTable)
    .set(updates)
    .where(eq(suggestionsTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Suggestion not found." });
    return;
  }

  const commentsBySuggestion = await loadCommentsBySuggestionId([updated.id]);
  res.json({ suggestion: serializeSuggestion(updated, undefined, commentsBySuggestion) });
});

router.post("/admin/suggestions/:id/comments", requireAdmin, async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();

  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Invalid suggestion ID." });
    return;
  }

  const rawContent = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  const rawAuthor = typeof req.body?.authorName === "string" ? req.body.authorName.trim() : "";

  if (rawContent.length < 2 || rawContent.length > 600) {
    res.status(400).json({ error: "Admin reply must be between 2 and 600 characters." });
    return;
  }

  if (rawAuthor.length > 40) {
    res.status(400).json({ error: "Author name must be 40 characters or fewer." });
    return;
  }

  const [existingSuggestion] = await db
    .select({ id: suggestionsTable.id })
    .from(suggestionsTable)
    .where(eq(suggestionsTable.id, id))
    .limit(1);

  if (!existingSuggestion) {
    res.status(404).json({ error: "Suggestion not found." });
    return;
  }

  const [created] = await db
    .insert(suggestionCommentsTable)
    .values({
      suggestionId: id,
      authorName: rawAuthor || "Admin",
      content: rawContent,
      isAdmin: true,
      replyTo: null,
      createdAt: new Date(),
    })
    .returning();

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(suggestionCommentsTable)
    .where(eq(suggestionCommentsTable.suggestionId, id));

  res.status(201).json({
    comment: serializeComment(created),
    commentCount: Math.max(1, countRow?.count ?? 1),
  });
});

router.delete("/admin/suggestions/:id/comments/:commentId", requireAdmin, async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();

  const id = Number(req.params.id);
  const commentId = Number(req.params.commentId);
  if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(commentId) || commentId < 1) {
    res.status(400).json({ error: "Invalid suggestion or comment ID." });
    return;
  }

  const [deleted] = await db
    .delete(suggestionCommentsTable)
    .where(
      and(
        eq(suggestionCommentsTable.id, commentId),
        eq(suggestionCommentsTable.suggestionId, id),
      ),
    )
    .returning({ id: suggestionCommentsTable.id });

  if (!deleted) {
    res.status(404).json({ error: "Comment not found." });
    return;
  }

  res.json({ success: true, id: deleted.id, suggestionId: id });
});

router.delete("/admin/suggestions/:id", requireAdmin, async (req, res): Promise<void> => {
  await ensureSuggestionsSchema();

  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    res.status(400).json({ error: "Invalid suggestion ID." });
    return;
  }

  const [deleted] = await db
    .delete(suggestionsTable)
    .where(eq(suggestionsTable.id, id))
    .returning({ id: suggestionsTable.id, imageUrls: suggestionsTable.imageUrls });

  if (!deleted) {
    res.status(404).json({ error: "Suggestion not found." });
    return;
  }

  // Also explicitly clean up child comments for in-memory mock DB consistency (Postgres cascades via FK).
  await db
    .delete(suggestionCommentsTable)
    .where(eq(suggestionCommentsTable.suggestionId, id));

  const storedUrls = parseStoredImageUrls(deleted.imageUrls);
  const pathsToRemove = storedUrls
    .map((url) => resolveConfinedSuggestionFile(SUGGESTION_UPLOAD_DIR, url))
    .filter((filePath): filePath is string => Boolean(filePath));
  if (pathsToRemove.length > 0) {
    await cleanupFiles(pathsToRemove);
  }

  res.json({ success: true, id: deleted.id });
});

export default router;
