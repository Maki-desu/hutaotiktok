import { Router, type IRouter, type RequestHandler } from "express";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { and, desc, eq, lte, sql } from "drizzle-orm";
import { db, suggestionsTable, suggestionVotesTable, type Suggestion } from "@workspace/db";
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
      }
      suggestionsSchemaEnsured = true;
    } catch (err) {
      logger.warn({ err }, "Could not auto-ensure suggestions.image_urls column.");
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

function isRateLimited(ip: string, nowMs = Date.now()): boolean {
  const history = recentSubmissionsByIp.get(ip) ?? [];
  const fresh = history.filter((ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS);
  if (fresh.length >= RATE_LIMIT_MAX) {
    recentSubmissionsByIp.set(ip, fresh);
    return true;
  }
  fresh.push(nowMs);
  recentSubmissionsByIp.set(ip, fresh);
  if (recentSubmissionsByIp.size > 500) {
    for (const [key, timestamps] of recentSubmissionsByIp.entries()) {
      if (timestamps.every((ts) => nowMs - ts >= RATE_LIMIT_WINDOW_MS)) {
        recentSubmissionsByIp.delete(key);
      }
    }
  }
  return false;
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

function serializeSuggestion(row: Suggestion, votedIds?: Set<number>) {
  const status: SuggestionStatus = ALLOWED_STATUSES.has(row.status as SuggestionStatus)
    ? (row.status as SuggestionStatus)
    : "reviewing";
  const autoArchiveAt =
    status === "reviewing"
      ? new Date(row.createdAt.getTime() + SUGGESTION_AUTO_ARCHIVE_MS).toISOString()
      : null;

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

  res.json({
    suggestions: rows.map((row) => serializeSuggestion(row, votedIds)),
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

  res.json({
    suggestions: rows.map((row) => serializeSuggestion(row)),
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

  res.json({ suggestion: serializeSuggestion(updated) });
});

router.delete("/admin/suggestions/:id", requireAdmin, async (req, res): Promise<void> => {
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
