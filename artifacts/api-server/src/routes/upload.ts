import { Router, type IRouter } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { requireAdmin } from "../middlewares/admin";

const router: IRouter = Router();

const UPLOAD_DIR = path.join(process.cwd(), "uploads");
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".jpg";
    const name = crypto.randomBytes(12).toString("hex") + ext;
    cb(null, name);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

const ALLOWED_AD_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".mp4",
  ".webm",
  ".mov",
]);

const adMediaStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase();
    const fallbackExt = file.mimetype.startsWith("video/") ? ".mp4" : ".jpg";
    const ext = ALLOWED_AD_EXTENSIONS.has(rawExt) ? rawExt : fallbackExt;
    const name = "ad_" + crypto.randomBytes(12).toString("hex") + ext;
    cb(null, name);
  },
});

const uploadAdMedia = multer({
  storage: adMediaStorage,
  limits: { fileSize: 35 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = file.mimetype.toLowerCase();
    if (
      mime.startsWith("image/") ||
      mime === "video/mp4" ||
      mime === "video/webm" ||
      mime === "video/quicktime"
    ) {
      cb(null, true);
    } else {
      cb(new Error("Only image (JPG/PNG/WebP/GIF) or video (MP4/WebM/MOV) files are allowed."));
    }
  },
});

router.post(
  "/admin/upload-image",
  requireAdmin,
  upload.single("image"),
  (req, res): void => {
    if (!req.file) {
      res.status(400).json({ error: "No image file provided" });
      return;
    }
    const url = `/api/uploads/${req.file.filename}`;
    res.json({ url });
  },
);

router.post(
  "/admin/upload-ad-media",
  requireAdmin,
  uploadAdMedia.single("media"),
  (req, res): void => {
    if (!req.file) {
      res.status(400).json({ error: "No ad media file provided" });
      return;
    }
    const mediaType = req.file.mimetype.toLowerCase().startsWith("video/") ? "video" : "image";
    const url = `/api/uploads/${req.file.filename}`;
    res.json({ url, mediaType });
  },
);

export default router;
