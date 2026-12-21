import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpCircle,
  Bell,
  BellRing,
  Bug,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  CornerDownRight,
  Database,
  Download,
  ExternalLink,
  FileArchive,
  Flame,
  Globe,
  Lightbulb,
  Loader2,
  LogOut,
  Megaphone,
  MessageCircle,
  PauseCircle,
  Pencil,
  PlayCircle,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  ThumbsUp,
  Trash2,
  Upload,
  Users,
  Vote,
  X,
  XCircle,
} from "lucide-react";
import { apiUrl, saveAdminApiUrl } from "@/lib/api-url";
import {
  isDirectApkInstallUrl,
  resolveReleaseDownloadUrl,
  type AdminUpdateDevice,
  type AdminUpdateRequest,
} from "@/lib/app-updates";
import { ReportImageGallery } from "@/components/report-image-gallery";
import { isBugReportContent } from "@/pages/suggestions";
import {
  AdminCloudBroadcastPanel,
  type AdminCloudBroadcastItem,
} from "@/components/admin-cloud-broadcast-panel";
import {
  AdminMonitoringPanel,
  type AdminSystemHealth,
  type FleetActivityItem,
} from "@/components/admin-monitoring-panel";
import { DatabaseSettingsPanel } from "@/components/database-settings-panel";
import { AdminDownloaderStatusPanel } from "@/components/admin-downloader-status-panel";
import { AdminDownloaderNotesPanel } from "@/components/admin-downloader-notes-panel";
import { AdminPollsPanel } from "@/components/admin-polls-panel";
import { AdminEventBannerPanel } from "@/components/admin-event-banner-panel";
import { AdminSeasonalThemePanel } from "@/components/admin-seasonal-theme-panel";
import {
  AdminWebEditionPanel,
  type WebEditionSettingsPayload,
} from "@/components/admin-web-edition-panel";
import type { WebAdMode, WebSponsorAd } from "@workspace/api-client-react";
import {
  countActiveDownloaderNotes,
  countUnavailableDownloaders,
  normalizeDownloaderNotes,
  normalizeUnavailableDownloaders,
  type DownloadPlatformId,
  type DownloaderNotesMap,
  type UnavailableDownloadersMap,
} from "@/lib/downloader-status";
import type { CloudBroadcastAccent, CloudBroadcastKind } from "@/lib/cloud-broadcasts";
import {
  cancelNativeApkUpload,
  consumePendingAdminUploadResult,
  discardNativePickedApk,
  hasAdminNotificationPermission,
  isNativeAdminUploadAvailable,
  openAdminExternalUrl,
  openAdminNotificationSettings,
  pickApkFileNative,
  promptAdminNotificationsOnce,
  requestAdminNotificationPermission,
  uploadApkReleaseNative,
  type PickedNativeApk,
} from "@/lib/admin-upload";
import { formatStorageBytes } from "@/lib/cache-storage";
import { clearDatabaseAuthToken, setDatabaseAuthToken } from "@/lib/database-connection";
import {
  formatArchiveCountdown,
  formatRelativeTime,
  getSuggestionStatusLabel,
  type SuggestionCounts,
  type SuggestionItem,
  type SuggestionSort,
  type SuggestionStatus,
} from "@/lib/suggestions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const DEFAULT_API_SERVER_URL = "https://hutaotiktok-api-2abr.onrender.com";
const EMBEDDED_ADMIN_KEY = (import.meta.env.VITE_ADMIN_APP_KEY ?? "").trim();

type PushStatus = {
  status: "sent" | "partial" | "not_configured" | "failed" | "skipped";
  deviceCount: number;
  deliveredCount: number;
};

type AdminRelease = {
  id: number;
  versionCode: number;
  versionName: string;
  title: string;
  changelog: string;
  downloadUrl: string;
  hasUploadedApk?: boolean;
  downloadAvailable?: boolean;
  fileSize: number | null;
  sha256: string | null;
  isMandatory: boolean;
  showOneDayNotice?: boolean;
  minSupportedVersionCode: number | null;
  isActive: boolean;
  downloadCount: number;
  createdAt: string;
  updatedAt: string;
};

type FleetStats = {
  totalDevices: number;
  onlineNowCount?: number;
  activeLast24Hours?: number;
  activeLast7Days: number;
  activeLast30Days: number;
  adoptionRatePercent?: number;
  pushTokenCount: number;
  firebaseConfigured: boolean;
  githubUploadConfigured?: boolean;
  latestActiveVersionCode: number | null;
  latestActiveVersionName: string | null;
  upToDateCount: number;
  outdatedCount: number;
  totalDownloads: number;
  updateRequestsPending?: number;
  versionBreakdown: Array<{ versionCode: number; versionName: string; count: number }>;
};

type UpdateRequestFilter = "pending" | "resolved" | "dismissed" | "all";

function formatUpdateRequestReason(reason: string): string {
  switch (reason) {
    case "download_failed":
      return "Download Failed";
    case "download_unavailable":
      return "APK Unavailable";
    case "expired":
      return "Expired (1-Day)";
    case "manual":
      return "Manual Request";
    default:
      return reason.replaceAll("_", " ");
  }
}

type AdminAnnouncement = {
  id: number;
  content: string;
  colorType: "info" | "warning" | "update";
  isPermanent: boolean;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
};

type CustomPushAccent = "info" | "update" | "warning" | "promo";
type CustomPushRoute = "/" | "/updates" | "/suggestions" | "/history" | "/taotools" | "/settings";

type AdminCustomPush = {
  id: number;
  title: string;
  body: string;
  accentType: CustomPushAccent;
  targetRoute: CustomPushRoute;
  fcmDeliveredCount: number;
  fcmDeviceCount: number;
  createdAt: string;
};

const CUSTOM_PUSH_ROUTE_LABELS: Record<CustomPushRoute, string> = {
  "/": "Lobby (Home)",
  "/updates": "App Updates",
  "/suggestions": "Bug Report & Suggestions",
  "/history": "Download History",
  "/taotools": "TaoTools Suite",
  "/settings": "Settings",
};

type PublishMode = "update" | "announcement" | "push";
type PublishFeedback = {
  message: string;
  push?: PushStatus;
  warning?: string;
  downloadUrl?: string;
  versionName?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bumpPatch(versionName: string): string {
  if (!/^[0-9]+(?:\.[0-9]+)*$/.test(versionName)) return "1.2.16";
  const parts = versionName.split(".");
  const last = Number(parts[parts.length - 1]);
  if (!Number.isSafeInteger(last)) return versionName;
  parts[parts.length - 1] = String(last + 1);
  return parts.join(".");
}

function formatDate(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

async function readApiResponse(response: Response): Promise<Record<string, unknown>> {
  const body = await response.text();
  let data: unknown;

  try {
    data = JSON.parse(body);
  } catch (cause) {
    if (body.trimStart().startsWith("<")) {
      const failedPath = (() => {
        try {
          return new URL(response.url).pathname;
        } catch {
          return "";
        }
      })();
      if (response.status === 404 && failedPath.endsWith("/api/admin/app-updates")) {
        throw new Error(
          "This Render API does not have the updated app-release database endpoints yet. Push the latest code so Render deploys, then try again.",
        );
      }
      if (response.status === 404 && failedPath.includes("/api/")) {
        throw new Error(
          `The Render API is online but does not have ${failedPath} yet (HTTP 404). Push the latest code to GitHub so Render redeploys, then try again.`,
        );
      }
      if (response.status === 503) {
        throw new Error(
          "The Hutaotik API is waking up or unavailable (HTTP 503). Wait a few seconds and try again.",
        );
      }
      throw new Error(
        `The API check received a web page (HTTP ${response.status}) from ${response.url}. Enter only the Render base URL: ${DEFAULT_API_SERVER_URL}.`,
      );
    }
    if (response.status === 503) {
      throw new Error("The Hutaotik API is unavailable (HTTP 503). Try again when Render is live.");
    }
    if (cause instanceof SyntaxError) {
      throw new Error("The API server returned an invalid JSON response.");
    }
    throw cause;
  }

  if (Array.isArray(data)) {
    return { items: data };
  }
  if (!isRecord(data)) {
    throw new Error("The API server returned an unexpected response.");
  }
  return data;
}

function uploadMultipartWithProgress(
  url: string,
  formData: FormData,
  headers: Record<string, string>,
  onProgress: (percent: number) => void,
): Promise<{ status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.timeout = 10 * 60 * 1000; // 10 minutes for large APK uploads over mobile connections

    Object.entries(headers).forEach(([key, value]) => {
      xhr.setRequestHeader(key, value);
    });

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100)));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      const text = xhr.responseText ?? "";
      let parsed: unknown = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        if (xhr.status === 413) {
          reject(new Error("APK file is too large for the server limit (max 250 MB)."));
          return;
        }
        if (xhr.status === 503 || xhr.status === 502) {
          reject(new Error(`The Hutaotik API is waking up or unavailable (HTTP ${xhr.status}). Try again in a moment.`));
          return;
        }
        reject(new Error(`Server returned an unexpected response (HTTP ${xhr.status}).`));
        return;
      }
      resolve({
        status: xhr.status,
        data: isRecord(parsed) ? parsed : {},
      });
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading the APK. Check your connection and try again."));
    };
    xhr.ontimeout = () => {
      reject(new Error("APK upload timed out. Try again on a faster connection."));
    };

    xhr.send(formData);
  });
}

export default function AdminPublisher() {
  const defaultNameFromBuild = import.meta.env.VITE_DEFAULT_RELEASE_VERSION_NAME ?? "1.3.5";
  const hasEmbeddedKey = EMBEDDED_ADMIN_KEY.length > 0;
  const nativeUploadAvailable = isNativeAdminUploadAvailable();

  const [token, setToken] = useState(() => localStorage.getItem("hutaotik_release_admin_token") ?? "");
  const [embeddedKeyRejected, setEmbeddedKeyRejected] = useState(false);
  const [serverUrl, setServerUrl] = useState(() => {
    const stored = localStorage.getItem("hutaotik_admin_api_url")?.trim();
    if (stored && stored.replace(/\/+$/, "").toLowerCase() === "https://hutaotiktok-mja6.onrender.com") {
      localStorage.removeItem("hutaotik_admin_api_url");
      return import.meta.env.VITE_API_URL?.trim() || DEFAULT_API_SERVER_URL;
    }
    return stored || import.meta.env.VITE_API_URL?.trim() || DEFAULT_API_SERVER_URL;
  });
  const [serverDialogOpen, setServerDialogOpen] = useState(false);
  const [serverUrlDraft, setServerUrlDraft] = useState(serverUrl);
  const [savingServerUrl, setSavingServerUrl] = useState(false);
  const [serverDialogError, setServerDialogError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [activeTab, setActiveTab] = useState("publish");
  const canUseEmbeddedKey = hasEmbeddedKey && !embeddedKeyRejected;
  const isUnlocked = canUseEmbeddedKey || token.length > 0;

  useEffect(() => {
    setDatabaseAuthToken(token || null);
  }, [token]);

  // Publish form state
  const [mode, setMode] = useState<PublishMode>("update");
  const [versionName, setVersionName] = useState(() => bumpPatch(defaultNameFromBuild));
  const [releaseTitle, setReleaseTitle] = useState("");
  const [changelog, setChangelog] = useState("");
  const [apkDeliveryMode, setApkDeliveryMode] = useState<"upload" | "link">("upload");
  const [apkFile, setApkFile] = useState<File | null>(null);
  const [nativePickedApk, setNativePickedApk] = useState<PickedNativeApk | null>(null);
  const [activeUploadRequestId, setActiveUploadRequestId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStage, setUploadStage] = useState("");
  const [uploadByteDetail, setUploadByteDetail] = useState("");
  const [adminNotifGranted, setAdminNotifGranted] = useState<boolean>(() =>
    hasAdminNotificationPermission(),
  );
  const [downloadUrl, setDownloadUrl] = useState("");
  const [sha256, setSha256] = useState("");
  const [isMandatory, setIsMandatory] = useState(false);
  const [showOneDayNotice, setShowOneDayNotice] = useState(false);
  const [announcementColor, setAnnouncementColor] = useState<"info" | "warning" | "update">("info");
  const [announcementPermanent, setAnnouncementPermanent] = useState(false);
  const [announcementDays, setAnnouncementDays] = useState("7");
  const [customPushTitle, setCustomPushTitle] = useState("");
  const [customPushBody, setCustomPushBody] = useState("");
  const [customPushAccent, setCustomPushAccent] = useState<CustomPushAccent>("info");
  const [customPushRoute, setCustomPushRoute] = useState<CustomPushRoute>("/");

  // Database & live monitoring state
  const [releases, setReleases] = useState<AdminRelease[]>([]);
  const [devices, setDevices] = useState<AdminUpdateDevice[]>([]);
  const [stats, setStats] = useState<FleetStats | null>(null);
  const [systemHealth, setSystemHealth] = useState<AdminSystemHealth | null>(null);
  const [recentActivity, setRecentActivity] = useState<FleetActivityItem[]>([]);
  const [updateRequests, setUpdateRequests] = useState<AdminUpdateRequest[]>([]);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [requestFilter, setRequestFilter] = useState<UpdateRequestFilter>("pending");
  const [busyRequestId, setBusyRequestId] = useState<number | null>(null);
  const [liveConnected, setLiveConnected] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const sseRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [customPushes, setCustomPushes] = useState<AdminCustomPush[]>([]);
  const [busyCustomPushId, setBusyCustomPushId] = useState<number | null>(null);
  const [cloudBroadcasts, setCloudBroadcasts] = useState<AdminCloudBroadcastItem[]>([]);
  const [cloudStorageSource, setCloudStorageSource] = useState<
    "database+mirror" | "mirror_fallback" | null
  >(null);
  const [cloudConnectedStreams, setCloudConnectedStreams] = useState(0);
  const [cloudKind, setCloudKind] = useState<CloudBroadcastKind>("update");
  const [sendingCloudBroadcast, setSendingCloudBroadcast] = useState(false);
  const [deletingCloudId, setDeletingCloudId] = useState<string | null>(null);
  const [unavailableDownloaders, setUnavailableDownloaders] = useState<UnavailableDownloadersMap>({});
  const [savingDownloaderStatus, setSavingDownloaderStatus] = useState<DownloadPlatformId | null>(null);
  const [downloaderStatusError, setDownloaderStatusError] = useState<string | null>(null);
  const [downloaderNotes, setDownloaderNotes] = useState<DownloaderNotesMap>({});
  const [savingDownloaderNote, setSavingDownloaderNote] = useState<DownloadPlatformId | null>(null);
  const [downloaderNotesError, setDownloaderNotesError] = useState<string | null>(null);
  const [webEditionSettings, setWebEditionSettings] = useState<WebEditionSettingsPayload>({
    webAppDownloadUrl: null,
    webAdsEnabled: true,
    webAdMinSeconds: 10,
    webAdMaxSeconds: 30,
    webAdNetworkUrl: null,
    webAdMode: "both",
    webSponsorAds: [],
  });
  const [savingWebEdition, setSavingWebEdition] = useState(false);
  const [webEditionFeedback, setWebEditionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [dbDialogOpen, setDbDialogOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [suggestionCounts, setSuggestionCounts] = useState<SuggestionCounts>({
    total: 0,
    reviewing: 0,
    approved: 0,
    rejected: 0,
    archived: 0,
  });
  const [suggestionFilter, setSuggestionFilter] = useState<SuggestionStatus>("reviewing");
  const [suggestionSort, setSuggestionSort] = useState<SuggestionSort>("top");
  const [busySuggestionId, setBusySuggestionId] = useState<number | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [adminCommentDrafts, setAdminCommentDrafts] = useState<Record<number, string>>({});
  const [busyCommentId, setBusyCommentId] = useState<number | null>(null);
  const [loadingDb, setLoadingDb] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  // Action feedback
  const [busy, setBusy] = useState(false);
  const [busyReleaseId, setBusyReleaseId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublishFeedback | null>(null);

  // Edit & Delete dialogs
  const [editingRelease, setEditingRelease] = useState<AdminRelease | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editVersionName, setEditVersionName] = useState("");
  const [editChangelog, setEditChangelog] = useState("");
  const [editDownloadUrl, setEditDownloadUrl] = useState("");
  const [editSha256, setEditSha256] = useState("");
  const [editMandatory, setEditMandatory] = useState(false);
  const [editShowOneDayNotice, setEditShowOneDayNotice] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminRelease | null>(null);

  const getAdminHeaders = useCallback(
    (includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJson) headers["Content-Type"] = "application/json";
      if (token) {
        headers["x-admin-token"] = token;
      } else if (canUseEmbeddedKey) {
        headers["x-admin-key"] = EMBEDDED_ADMIN_KEY;
      }
      return headers;
    },
    [canUseEmbeddedKey, token],
  );

  const handleUnauthorized = useCallback(() => {
    if (token) {
      localStorage.removeItem("hutaotik_release_admin_token");
      clearDatabaseAuthToken();
      setToken("");
      setError("Your admin session expired. Sign in again.");
      return;
    }
    if (canUseEmbeddedKey) {
      setEmbeddedKeyRejected(true);
      setDbError(null);
      setError(
        "The Render API rejected this build's embedded key (HTTP 401). Sign in below with your Render ADMIN_PASSWORD or ADMIN_APP_KEY, or verify the Render API URL.",
      );
      return;
    }
    setError("Admin sign-in is required.");
  }, [canUseEmbeddedKey, token]);

  const loadDatabase = useCallback(async (options?: { silent?: boolean }) => {
    if (!isUnlocked) return;
    if (!options?.silent) {
      setLoadingDb(true);
      setDbError(null);
    }
    try {
      const headers = getAdminHeaders(false);
      const [releasesRes, annRes, sugRes, pushRes, reqRes, cloudRes, settingsRes] = await Promise.all([
        fetch(apiUrl("/api/admin/app-updates"), { headers, cache: "no-store" }),
        fetch(apiUrl("/api/admin/announcements"), { headers, cache: "no-store" }).catch(() => null),
        fetch(apiUrl(`/api/admin/suggestions?sort=${suggestionSort}`), { headers, cache: "no-store" }).catch(() => null),
        fetch(apiUrl("/api/admin/push-notifications"), { headers, cache: "no-store" }).catch(() => null),
        fetch(apiUrl("/api/admin/app-update-requests"), { headers, cache: "no-store" }).catch(() => null),
        fetch(apiUrl("/api/admin/cloud-broadcasts"), { headers, cache: "no-store" }).catch(() => null),
        fetch(apiUrl("/api/admin/settings"), { headers, cache: "no-store" }).catch(() => null),
      ]);

      if (releasesRes.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = await readApiResponse(releasesRes);
      if (!releasesRes.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : `Could not load release database (HTTP ${releasesRes.status}).`,
        );
      }

      const loadedReleases = Array.isArray(data.releases) ? (data.releases as AdminRelease[]) : [];
      const loadedDevices = Array.isArray(data.devices) ? (data.devices as AdminUpdateDevice[]) : [];
      const loadedStats = isRecord(data.stats) ? (data.stats as unknown as FleetStats) : null;
      setReleases(loadedReleases);
      setDevices(loadedDevices);
      setStats(loadedStats);
      setSystemHealth(
        isRecord(data.systemHealth) ? (data.systemHealth as unknown as AdminSystemHealth) : null,
      );
      setRecentActivity(
        Array.isArray(data.recentActivity) ? (data.recentActivity as FleetActivityItem[]) : [],
      );
      setLastSyncedAt(new Date().toISOString());

      if (loadedReleases.length > 0) {
        setVersionName((current) => current || bumpPatch(loadedReleases[0].versionName));
      }

      if (annRes && annRes.ok) {
        const annData = await readApiResponse(annRes);
        if (Array.isArray(annData.items)) {
          setAnnouncements(annData.items as AdminAnnouncement[]);
        }
      }

      if (sugRes && sugRes.ok) {
        const sugData = await readApiResponse(sugRes);
        const loadedSuggestions = Array.isArray(sugData.suggestions)
          ? (sugData.suggestions as SuggestionItem[])
          : [];
        setSuggestions(loadedSuggestions);
        if (isRecord(sugData.counts)) {
          setSuggestionCounts(sugData.counts as unknown as SuggestionCounts);
        } else {
          setSuggestionCounts({
            total: loadedSuggestions.length,
            reviewing: loadedSuggestions.filter((s) => s.status === "reviewing").length,
            approved: loadedSuggestions.filter((s) => s.status === "approved").length,
            rejected: loadedSuggestions.filter((s) => s.status === "rejected").length,
            archived: loadedSuggestions.filter((s) => s.status === "archived").length,
          });
        }
      }

      if (pushRes && pushRes.ok) {
        const pushData = await readApiResponse(pushRes);
        if (Array.isArray(pushData.notifications)) {
          setCustomPushes(pushData.notifications as AdminCustomPush[]);
        }
      }

      if (reqRes && reqRes.ok) {
        const reqData = await readApiResponse(reqRes);
        const loadedReqs = Array.isArray(reqData.requests)
          ? (reqData.requests as AdminUpdateRequest[])
          : [];
        setUpdateRequests(loadedReqs);
        const pendingFromPayload =
          typeof reqData.pendingCount === "number"
            ? reqData.pendingCount
            : loadedReqs.filter((item) => item.status === "pending").length;
        setPendingRequestsCount(pendingFromPayload);
      } else if (typeof loadedStats?.updateRequestsPending === "number") {
        setPendingRequestsCount(loadedStats.updateRequestsPending);
      }

      if (cloudRes && cloudRes.ok) {
        const cloudData = await readApiResponse(cloudRes);
        if (Array.isArray(cloudData.items)) {
          setCloudBroadcasts(cloudData.items as AdminCloudBroadcastItem[]);
        }
        if (
          cloudData.storageSource === "database+mirror" ||
          cloudData.storageSource === "mirror_fallback"
        ) {
          setCloudStorageSource(cloudData.storageSource);
        }
        if (typeof cloudData.connectedUserStreams === "number") {
          setCloudConnectedStreams(cloudData.connectedUserStreams);
        }
      }
      if (settingsRes && settingsRes.ok) {
        const settingsData = await readApiResponse(settingsRes);
        if (isRecord(settingsData.unavailableDownloaders)) {
          setUnavailableDownloaders(
            normalizeUnavailableDownloaders(settingsData.unavailableDownloaders as Record<string, string>),
          );
        } else {
          setUnavailableDownloaders({});
        }
        if (isRecord(settingsData.downloaderNotes)) {
          setDownloaderNotes(
            normalizeDownloaderNotes(
              settingsData.downloaderNotes as Record<string, { enabled?: boolean; text?: string }>,
            ),
          );
        } else {
          setDownloaderNotes({});
        }
        setWebEditionSettings({
          webAppDownloadUrl:
            typeof settingsData.webAppDownloadUrl === "string"
              ? settingsData.webAppDownloadUrl
              : null,
          webAdsEnabled: settingsData.webAdsEnabled !== false,
          webAdMinSeconds:
            typeof settingsData.webAdMinSeconds === "number"
              ? settingsData.webAdMinSeconds
              : 10,
          webAdMaxSeconds:
            typeof settingsData.webAdMaxSeconds === "number"
              ? settingsData.webAdMaxSeconds
              : 30,
          webAdNetworkUrl:
            typeof settingsData.webAdNetworkUrl === "string"
              ? settingsData.webAdNetworkUrl
              : null,
          webAdMode:
            settingsData.webAdMode === "sponsors" || settingsData.webAdMode === "network"
              ? (settingsData.webAdMode as WebAdMode)
              : "both",
          webSponsorAds: Array.isArray(settingsData.webSponsorAds)
            ? (settingsData.webSponsorAds as WebSponsorAd[])
            : [],
        });
      }
    } catch (cause) {
      if (!options?.silent) {
        setDbError(cause instanceof Error ? cause.message : "Could not load the app database.");
      }
    } finally {
      if (!options?.silent) {
        setLoadingDb(false);
      }
    }
  }, [isUnlocked, getAdminHeaders, handleUnauthorized, suggestionSort]);

  const updateUnavailableDownloaders = useCallback(
    async (nextMap: UnavailableDownloadersMap, changedPlatform: DownloadPlatformId) => {
      const previous = unavailableDownloaders;
      setUnavailableDownloaders(nextMap);
      setSavingDownloaderStatus(changedPlatform);
      setDownloaderStatusError(null);
      try {
        const res = await fetch(apiUrl("/api/admin/settings"), {
          method: "PUT",
          headers: getAdminHeaders(true),
          body: JSON.stringify({ unavailableDownloaders: nextMap }),
        });
        if (res.status === 401) {
          setUnavailableDownloaders(previous);
          handleUnauthorized();
          return;
        }
        const data = await readApiResponse(res);
        if (!res.ok) {
          throw new Error(
            typeof data.error === "string"
              ? data.error
              : `Could not update downloader status (HTTP ${res.status}).`,
          );
        }
        if (isRecord(data.unavailableDownloaders)) {
          setUnavailableDownloaders(
            normalizeUnavailableDownloaders(data.unavailableDownloaders as Record<string, string>),
          );
        }
      } catch (cause) {
        setUnavailableDownloaders(previous);
        setDownloaderStatusError(
          cause instanceof Error ? cause.message : "Could not save downloader status.",
        );
      } finally {
        setSavingDownloaderStatus(null);
      }
    },
    [unavailableDownloaders, getAdminHeaders, handleUnauthorized],
  );

  const updateDownloaderNotes = useCallback(
    async (nextMap: DownloaderNotesMap, changedPlatform: DownloadPlatformId) => {
      const previous = downloaderNotes;
      setDownloaderNotes(nextMap);
      setSavingDownloaderNote(changedPlatform);
      setDownloaderNotesError(null);
      try {
        const res = await fetch(apiUrl("/api/admin/settings"), {
          method: "PUT",
          headers: getAdminHeaders(true),
          body: JSON.stringify({ downloaderNotes: nextMap }),
        });
        if (res.status === 401) {
          setDownloaderNotes(previous);
          handleUnauthorized();
          return;
        }
        const data = await readApiResponse(res);
        if (!res.ok) {
          throw new Error(
            typeof data.error === "string"
              ? data.error
              : `Could not update downloader note (HTTP ${res.status}).`,
          );
        }
        if (isRecord(data.downloaderNotes)) {
          setDownloaderNotes(
            normalizeDownloaderNotes(
              data.downloaderNotes as Record<string, { enabled?: boolean; text?: string }>,
            ),
          );
        }
      } catch (cause) {
        setDownloaderNotes(previous);
        setDownloaderNotesError(
          cause instanceof Error ? cause.message : "Could not save downloader note.",
        );
      } finally {
        setSavingDownloaderNote(null);
      }
    },
    [downloaderNotes, getAdminHeaders, handleUnauthorized],
  );

  const updateWebEditionSettings = useCallback(
    async (nextSettings: WebEditionSettingsPayload) => {
      setSavingWebEdition(true);
      setWebEditionFeedback(null);
      try {
        const res = await fetch(apiUrl("/api/admin/settings"), {
          method: "PUT",
          headers: getAdminHeaders(true),
          body: JSON.stringify(nextSettings),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await readApiResponse(res);
        if (!res.ok) {
          throw new Error(
            typeof data.error === "string"
              ? data.error
              : `Could not update Web Edition settings (HTTP ${res.status}).`,
          );
        }
        setWebEditionSettings({
          webAppDownloadUrl:
            typeof data.webAppDownloadUrl === "string" ? data.webAppDownloadUrl : null,
          webAdsEnabled: data.webAdsEnabled !== false,
          webAdMinSeconds:
            typeof data.webAdMinSeconds === "number" ? data.webAdMinSeconds : 10,
          webAdMaxSeconds:
            typeof data.webAdMaxSeconds === "number" ? data.webAdMaxSeconds : 30,
          webAdNetworkUrl:
            typeof data.webAdNetworkUrl === "string" ? data.webAdNetworkUrl : null,
          webAdMode:
            data.webAdMode === "sponsors" || data.webAdMode === "network"
              ? (data.webAdMode as WebAdMode)
              : "both",
          webSponsorAds: Array.isArray(data.webSponsorAds)
            ? (data.webSponsorAds as WebSponsorAd[])
            : [],
        });
        setWebEditionFeedback({
          type: "success",
          text:
            data.webAdsEnabled === false
              ? "Web Edition settings saved — pre-download ads are now OFF."
              : "Web Edition & Ads settings saved and synced live.",
        });
      } catch (cause) {
        setWebEditionFeedback({
          type: "error",
          text:
            cause instanceof Error ? cause.message : "Could not save Web Edition settings.",
        });
      } finally {
        setSavingWebEdition(false);
      }
    },
    [getAdminHeaders, handleUnauthorized],
  );

  useEffect(() => {
    if (isUnlocked) {
      void loadDatabase();
    }
  }, [isUnlocked, loadDatabase]);

  // Real-time SSE subscription + visibility/interval safety sync for Users & Update Requests
  useEffect(() => {
    if (!isUnlocked) {
      setLiveConnected(false);
      return;
    }

    const scheduleSilentRefresh = () => {
      if (sseRefreshTimerRef.current) {
        clearTimeout(sseRefreshTimerRef.current);
      }
      sseRefreshTimerRef.current = setTimeout(() => {
        sseRefreshTimerRef.current = null;
        void loadDatabase({ silent: true });
      }, 220);
    };

    let eventSource: EventSource | null = null;
    const authParam = token
      ? `token=${encodeURIComponent(token)}`
      : canUseEmbeddedKey
        ? `adminKey=${encodeURIComponent(EMBEDDED_ADMIN_KEY)}`
        : "";
    if (typeof EventSource !== "undefined" && authParam) {
      try {
        const streamUrl = `${apiUrl("/api/admin/app-updates/stream")}?${authParam}`;
        eventSource = new EventSource(streamUrl);
        eventSource.onopen = () => {
          setLiveConnected(true);
        };
        eventSource.addEventListener("fleet_update", (event) => {
          setLiveConnected(true);
          try {
            const parsed = JSON.parse((event as MessageEvent).data) as { type?: string };
            if (parsed?.type === "connected") return;
          } catch {
            /* trigger refresh below */
          }
          scheduleSilentRefresh();
        });
        eventSource.onerror = () => {
          setLiveConnected(false);
        };
      } catch {
        setLiveConnected(false);
      }
    }

    const onVisibilityOrFocus = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void loadDatabase({ silent: true });
      }
    };

    const pollInterval = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void loadDatabase({ silent: true });
      }
    }, 15_000);

    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      if (sseRefreshTimerRef.current) {
        clearTimeout(sseRefreshTimerRef.current);
        sseRefreshTimerRef.current = null;
      }
      if (eventSource) {
        eventSource.close();
      }
      window.clearInterval(pollInterval);
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      setLiveConnected(false);
    };
  }, [isUnlocked, canUseEmbeddedKey, token, serverUrl, loadDatabase]);

  useEffect(() => {
    if (!nativeUploadAvailable) return;
    promptAdminNotificationsOnce();

    const syncAdminNativeState = () => {
      setAdminNotifGranted(hasAdminNotificationPermission());
      const pending = consumePendingAdminUploadResult();
      if (!pending) return;
      if (pending.status >= 200 && pending.status < 300 && isRecord(pending.data.release)) {
        const publishedRelease = pending.data.release as unknown as AdminRelease;
        const storageMode =
          typeof pending.data.storageMode === "string" ? pending.data.storageMode : "server";
        const hostNote =
          storageMode === "github"
            ? " (APK hosted permanently on GitHub Releases)"
            : storageMode === "server"
              ? " (APK uploaded & hosted directly on your API server)"
              : "";
        setResult({
          message: `Background upload finished! Published v${publishedRelease.versionName}${hostNote}.`,
          push: isRecord(pending.data.push)
            ? (pending.data.push as unknown as PushStatus)
            : undefined,
          warning: typeof pending.data.warning === "string" ? pending.data.warning : undefined,
          downloadUrl: publishedRelease.downloadUrl,
          versionName: publishedRelease.versionName,
        });
        void loadDatabase();
      } else if (pending.error) {
        setError(pending.error);
      }
    };

    syncAdminNativeState();
    window.addEventListener("focus", syncAdminNativeState);
    return () => window.removeEventListener("focus", syncAdminNativeState);
  }, [nativeUploadAvailable, loadDatabase]);

  const handlePickNativeApk = async () => {
    setError(null);
    try {
      const picked = await pickApkFileNative();
      if (picked) {
        if (nativePickedApk?.pickId && nativePickedApk.pickId !== picked.pickId) {
          discardNativePickedApk(nativePickedApk.pickId);
        }
        setNativePickedApk(picked);
        setApkFile(null);
        if (picked.versionName) {
          setVersionName(picked.versionName);
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select APK file.");
    }
  };

  const clearSelectedApk = () => {
    if (nativePickedApk?.pickId) {
      discardNativePickedApk(nativePickedApk.pickId);
    }
    setNativePickedApk(null);
    setApkFile(null);
  };

  const selectedApkSummary = nativePickedApk
    ? { name: nativePickedApk.name, size: nativePickedApk.size }
    : apkFile
      ? { name: apkFile.name, size: apkFile.size }
      : null;

  const saveServerSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingServerUrl(true);
    setServerDialogError(null);
    try {
      const savedApiUrl = saveAdminApiUrl(serverUrlDraft.trim());
      const healthResponse = await fetch(apiUrl("/api/healthz"), { cache: "no-store" });
      const health = await readApiResponse(healthResponse);
      if (!healthResponse.ok || health.status !== "ok") {
        throw new Error("This URL is not the Hutaotik API service. Check the Render URL and try again.");
      }
      setServerUrl(savedApiUrl);
      setEmbeddedKeyRejected(false);
      setServerDialogOpen(false);
      await loadDatabase();
    } catch (cause) {
      setServerDialogError(
        cause instanceof Error ? cause.message : "Could not connect to that server URL.",
      );
    } finally {
      setSavingServerUrl(false);
    }
  };

  const login = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setDbError(null);
    try {
      const savedApiUrl = saveAdminApiUrl(serverUrl.trim());
      setServerUrl(savedApiUrl);
      const healthResponse = await fetch(apiUrl("/api/healthz"), { cache: "no-store" });
      const health = await readApiResponse(healthResponse);
      if (!healthResponse.ok || health.status !== "ok") {
        throw new Error("This URL is not the Hutaotik API service. Check the Render URL and try again.");
      }

      const response = await fetch(apiUrl("/api/admin/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await readApiResponse(response);
      if (!response.ok || typeof data.token !== "string") {
        throw new Error(
          typeof data.error === "string" ? data.error : "Admin sign-in failed.",
        );
      }
      localStorage.setItem("hutaotik_release_admin_token", data.token);
      setDatabaseAuthToken(data.token);
      setToken(data.token);
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Admin sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (mode === "push") {
        const title = customPushTitle.trim();
        const body = customPushBody.trim();
        if (!title) {
          throw new Error("Enter a title for your custom push notification.");
        }
        if (!body) {
          throw new Error("Enter a message body for your custom push notification.");
        }
        const response = await fetch(apiUrl("/api/admin/push-notifications"), {
          method: "POST",
          headers: getAdminHeaders(true),
          body: JSON.stringify({
            title,
            body,
            accentType: customPushAccent,
            targetRoute: customPushRoute,
          }),
        });
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = await readApiResponse(response);
        if (!response.ok) {
          throw new Error(
            typeof data.error === "string"
              ? data.error
              : "Could not send custom push notification.",
          );
        }
        const pushStatus = isRecord(data.push) ? (data.push as unknown as PushStatus) : undefined;
        setResult({
          message: `Custom push "${title}" sent! HutaoTik devices will show this notification automatically.`,
          push: pushStatus && pushStatus.status !== "not_configured" ? pushStatus : undefined,
        });
        setCustomPushTitle("");
        setCustomPushBody("");
        await loadDatabase();
        return;
      }

      const isUpdate = mode === "update";
      const content = changelog.trim();
      const link = downloadUrl.trim();

      const hasSelectedApk = Boolean(nativePickedApk || apkFile);
      if (isUpdate && !hasSelectedApk && link.length === 0) {
        throw new Error("Upload a new .apk file, or switch to Download Link to paste a URL.");
      }

      let statusCode = 200;
      let data: Record<string, unknown>;

      if (isUpdate && nativePickedApk && nativeUploadAvailable) {
        const fields: Record<string, string> = {
          versionName: versionName.trim(),
          title: releaseTitle.trim(),
          changelog: content,
          isMandatory: String(isMandatory),
          showOneDayNotice: String(showOneDayNotice),
        };
        if (sha256.trim()) {
          fields.sha256 = sha256.trim();
        }

        setUploadProgress(1);
        setUploadStage(`Uploading ${nativePickedApk.name} in background…`);
        setUploadByteDetail(
          nativePickedApk.size > 0 ? `0 B / ${formatStorageBytes(nativePickedApk.size)}` : "",
        );

        const { requestId, promise } = uploadApkReleaseNative({
          endpointUrl: apiUrl("/api/admin/app-updates"),
          headers: getAdminHeaders(false),
          fields,
          pickId: nativePickedApk.pickId,
          onProgress: (info) => {
            setUploadProgress(info.percent);
            if (info.stage) setUploadStage(info.stage);
            const parts: string[] = [];
            if (info.loadedBytes && info.totalBytes) {
              parts.push(`${formatStorageBytes(info.loadedBytes)} / ${formatStorageBytes(info.totalBytes)}`);
            }
            if (info.etaSeconds && info.etaSeconds > 0) {
              const mins = Math.floor(info.etaSeconds / 60);
              const secs = info.etaSeconds % 60;
              parts.push(mins > 0 ? `${mins}m ${secs}s left` : `${secs}s left`);
            }
            setUploadByteDetail(parts.join(" · "));
          },
        });
        setActiveUploadRequestId(requestId);
        const nativeResult = await promise;
        statusCode = nativeResult.status;
        data = nativeResult.data;
        if (statusCode === 0 && nativeResult.error) {
          throw new Error(nativeResult.error);
        }
        setUploadProgress(100);
      } else if (isUpdate && apkFile) {
        const formData = new FormData();
        formData.append("apk", apkFile, apkFile.name || `hutaotik-${versionName.trim() || "update"}.apk`);
        formData.append("versionName", versionName.trim());
        formData.append("title", releaseTitle.trim());
        formData.append("changelog", content);
        formData.append("isMandatory", String(isMandatory));
        formData.append("showOneDayNotice", String(showOneDayNotice));
        if (sha256.trim()) {
          formData.append("sha256", sha256.trim());
        }

        setUploadProgress(1);
        setUploadStage(`Uploading ${apkFile.name} (${formatStorageBytes(apkFile.size)})…`);

        const uploadResult = await uploadMultipartWithProgress(
          apiUrl("/api/admin/app-updates"),
          formData,
          getAdminHeaders(false),
          (pct) => {
            setUploadProgress(pct);
            if (pct >= 99) {
              setUploadStage("Processing APK & computing SHA-256 checksum…");
            } else {
              setUploadStage(`Uploading APK… ${pct}%`);
            }
          },
        );
        statusCode = uploadResult.status;
        data = uploadResult.data;
        setUploadProgress(100);
      } else {
        const response = await fetch(
          apiUrl(isUpdate ? "/api/admin/app-updates" : "/api/admin/announcements"),
          {
            method: "POST",
            headers: getAdminHeaders(true),
            body: JSON.stringify(
              isUpdate
                ? {
                    versionName: versionName.trim(),
                    title: releaseTitle.trim(),
                    changelog: content,
                    downloadUrl: link,
                    isMandatory,
                    showOneDayNotice,
                    sha256: sha256.trim() || null,
                  }
                : {
                    content: link ? `${content}\n\n${link}` : content,
                    colorType: announcementColor,
                    durationDays: announcementPermanent ? undefined : Number.parseInt(announcementDays, 10) || 7,
                    isPermanent: announcementPermanent,
                  },
            ),
          },
        );
        statusCode = response.status;
        data = await readApiResponse(response);
      }

      if (statusCode === 401) {
        handleUnauthorized();
        return;
      }
      if (statusCode < 200 || statusCode >= 300) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "The post could not be published.",
        );
      }

      if (isUpdate) {
        const publishedRelease = data.release as AdminRelease;
        const push = data.push as PushStatus | undefined;
        const storageMode = typeof data.storageMode === "string" ? data.storageMode : "external";
        const hostNote =
          storageMode === "github"
            ? " (APK hosted permanently on GitHub Releases)"
            : storageMode === "server"
              ? " (APK uploaded & hosted directly on your API server)"
              : "";
        setResult({
          message: `Published v${publishedRelease.versionName}${hostNote}!`,
          push,
          warning: typeof data.warning === "string" ? data.warning : undefined,
          downloadUrl: publishedRelease.downloadUrl,
          versionName: publishedRelease.versionName,
        });
        setVersionName(bumpPatch(publishedRelease.versionName));
        setReleaseTitle("");
        setChangelog("");
        clearSelectedApk();
        setDownloadUrl("");
        setSha256("");
        setIsMandatory(false);
        setShowOneDayNotice(false);
      } else {
        const annPush = isRecord(data.push) ? (data.push as unknown as PushStatus) : undefined;
        setResult({
          message: "Lobby announcement published! HutaoTik devices will notify users automatically.",
          push: annPush && annPush.status !== "not_configured" ? annPush : undefined,
        });
        setChangelog("");
        setDownloadUrl("");
      }
      await loadDatabase();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not publish.");
    } finally {
      setBusy(false);
      setActiveUploadRequestId(null);
      setUploadProgress(null);
      setUploadStage("");
      setUploadByteDetail("");
    }
  };

  const toggleReleaseActive = async (release: AdminRelease) => {
    setBusyReleaseId(release.id);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/app-updates/${release.id}`), {
        method: "PATCH",
        headers: getAdminHeaders(true),
        body: JSON.stringify({ isActive: !release.isActive }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Could not update release status.");
      }
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not toggle release.");
    } finally {
      setBusyReleaseId(null);
    }
  };

  const openEditDialog = (release: AdminRelease) => {
    setEditingRelease(release);
    setEditTitle(release.title || "");
    setEditVersionName(release.versionName);
    setEditChangelog(release.changelog);
    setEditDownloadUrl(release.hasUploadedApk ? "" : release.downloadUrl);
    setEditSha256(release.sha256 || "");
    setEditMandatory(release.isMandatory);
    setEditShowOneDayNotice(release.showOneDayNotice === true);
  };

  const saveEditRelease = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingRelease) return;
    setSavingEdit(true);
    setDbError(null);
    try {
      const payload: Record<string, unknown> = {
        title: editTitle.trim(),
        versionName: editVersionName.trim(),
        changelog: editChangelog.trim(),
        sha256: editSha256.trim() || null,
        isMandatory: editMandatory,
        showOneDayNotice: editShowOneDayNotice,
      };
      if (editDownloadUrl.trim().length > 0 || !editingRelease.hasUploadedApk) {
        payload.downloadUrl = editDownloadUrl.trim();
      }
      const response = await fetch(apiUrl(`/api/admin/app-updates/${editingRelease.id}`), {
        method: "PATCH",
        headers: getAdminHeaders(true),
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Could not save release changes.");
      }
      setEditingRelease(null);
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not save changes.");
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDeleteRelease = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setBusyReleaseId(id);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/app-updates/${id}`), {
        method: "DELETE",
        headers: getAdminHeaders(false),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Could not delete release.");
      }
      setDeleteTarget(null);
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not delete release.");
    } finally {
      setBusyReleaseId(null);
    }
  };

  const resendPushForRelease = async (release: AdminRelease) => {
    setBusyReleaseId(release.id);
    setDbError(null);
    setResult(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/app-updates/${release.id}/notify`), {
        method: "POST",
        headers: getAdminHeaders(false),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "Could not send notification.");
      }
      setResult({
        message: `Notification triggered for v${release.versionName}.`,
        push: data.push as PushStatus | undefined,
        warning: typeof data.warning === "string" ? data.warning : undefined,
      });
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not notify devices.");
    } finally {
      setBusyReleaseId(null);
    }
  };

  const toggleAnnouncement = async (ann: AdminAnnouncement) => {
    try {
      const response = await fetch(apiUrl(`/api/admin/announcements/${ann.id}`), {
        method: "PUT",
        headers: getAdminHeaders(true),
        body: JSON.stringify({ isActive: !ann.isActive }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.ok) await loadDatabase();
    } catch {
      /* ignore */
    }
  };

  const deleteAnnouncement = async (id: number) => {
    try {
      const response = await fetch(apiUrl(`/api/admin/announcements/${id}`), {
        method: "DELETE",
        headers: getAdminHeaders(false),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.ok) await loadDatabase();
    } catch {
      /* ignore */
    }
  };

  const updateSuggestionStatus = async (suggestion: SuggestionItem, status: SuggestionStatus) => {
    setBusySuggestionId(suggestion.id);
    setDbError(null);
    try {
      const noteValue =
        noteDrafts[suggestion.id] !== undefined
          ? noteDrafts[suggestion.id]
          : suggestion.adminNote ?? "";

      const response = await fetch(apiUrl(`/api/admin/suggestions/${suggestion.id}`), {
        method: "PATCH",
        headers: getAdminHeaders(true),
        body: JSON.stringify({
          status,
          adminNote: noteValue.trim() || null,
        }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Could not update suggestion status.",
        );
      }
      setNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[suggestion.id];
        return next;
      });
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not update suggestion.");
    } finally {
      setBusySuggestionId(null);
    }
  };

  const deleteSuggestion = async (id: number) => {
    setBusySuggestionId(id);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/suggestions/${id}`), {
        method: "DELETE",
        headers: getAdminHeaders(false),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Could not delete suggestion.",
        );
      }
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not delete suggestion.");
    } finally {
      setBusySuggestionId(null);
    }
  };

  const postAdminSuggestionComment = async (suggestionId: number) => {
    const content = (adminCommentDrafts[suggestionId] ?? "").trim();
    if (content.length < 2) return;
    setBusySuggestionId(suggestionId);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/suggestions/${suggestionId}/comments`), {
        method: "POST",
        headers: getAdminHeaders(true),
        body: JSON.stringify({ content, authorName: "Admin" }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Could not post admin follow-up reply.",
        );
      }
      setAdminCommentDrafts((prev) => ({ ...prev, [suggestionId]: "" }));
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not post admin reply.");
    } finally {
      setBusySuggestionId(null);
    }
  };

  const deleteSuggestionComment = async (suggestionId: number, commentId: number) => {
    setBusyCommentId(commentId);
    setDbError(null);
    try {
      const response = await fetch(
        apiUrl(`/api/admin/suggestions/${suggestionId}/comments/${commentId}`),
        {
          method: "DELETE",
          headers: getAdminHeaders(false),
        },
      );
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Could not delete comment.",
        );
      }
      await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not delete comment.");
    } finally {
      setBusyCommentId(null);
    }
  };

  const deleteCustomPush = async (id: number) => {
    setBusyCustomPushId(id);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/push-notifications/${id}`), {
        method: "DELETE",
        headers: getAdminHeaders(false),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.ok) await loadDatabase();
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not delete push notification.");
    } finally {
      setBusyCustomPushId(null);
    }
  };

  const prefillCustomPush = (item: AdminCustomPush) => {
    setMode("push");
    setCustomPushTitle(item.title);
    setCustomPushBody(item.body);
    setCustomPushAccent(item.accentType);
    setCustomPushRoute(item.targetRoute);
    setError(null);
    setResult(null);
  };

  const updateRequestStatus = async (
    reqItem: AdminUpdateRequest,
    status: "pending" | "resolved" | "dismissed",
  ) => {
    setBusyRequestId(reqItem.id);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/app-update-requests/${reqItem.id}`), {
        method: "PATCH",
        headers: getAdminHeaders(true),
        body: JSON.stringify({ status }),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Could not update request status.",
        );
      }
      await loadDatabase({ silent: true });
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not update request status.");
    } finally {
      setBusyRequestId(null);
    }
  };

  const deleteUpdateRequest = async (id: number) => {
    setBusyRequestId(id);
    setDbError(null);
    try {
      const response = await fetch(apiUrl(`/api/admin/app-update-requests/${id}`), {
        method: "DELETE",
        headers: getAdminHeaders(false),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Could not delete update request.",
        );
      }
      await loadDatabase({ silent: true });
    } catch (cause) {
      setDbError(cause instanceof Error ? cause.message : "Could not delete update request.");
    } finally {
      setBusyRequestId(null);
    }
  };

  const respondWithNewUpdate = (reqItem: AdminUpdateRequest) => {
    setMode("update");
    setActiveTab("publish");
    if (reqItem.targetVersionName) {
      setVersionName(bumpPatch(reqItem.targetVersionName));
    }
    setError(null);
    setResult(null);
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };

  const signOut = () => {
    localStorage.removeItem("hutaotik_release_admin_token");
    clearDatabaseAuthToken();
    setToken("");
    if (hasEmbeddedKey) {
      setEmbeddedKeyRejected(true);
    }
    setResult(null);
    setDbError(null);
    setReleases([]);
    setDevices([]);
    setStats(null);
    setUpdateRequests([]);
    setPendingRequestsCount(0);
    setLiveConnected(false);
    setLastSyncedAt(null);
    setAnnouncements([]);
    setCustomPushes([]);
    setCloudBroadcasts([]);
    setSystemHealth(null);
    setRecentActivity([]);
  };

  const sendCloudBroadcast = async (payload: {
    kind: CloudBroadcastKind;
    versionName?: string;
    title: string;
    message: string;
    accentType: CloudBroadcastAccent;
    actionUrl?: string;
    sendPush: boolean;
  }): Promise<boolean> => {
    setSendingCloudBroadcast(true);
    setDbError(null);
    setResult(null);
    try {
      const response = await fetch(apiUrl("/api/admin/cloud-broadcasts"), {
        method: "POST",
        headers: getAdminHeaders(true),
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        handleUnauthorized();
        return false;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : `Could not send cloud broadcast (HTTP ${response.status}).`,
        );
      }
      const push = isRecord(data.push) ? (data.push as unknown as PushStatus) : undefined;
      setResult({
        message:
          payload.kind === "update"
            ? "Cloud Update sent! Saved locally in users' OPT dropdown with push alerts."
            : "Local Announcement sent! Saved locally in users' OPT dropdown with push alerts.",
        push,
      });
      await loadDatabase({ silent: true });
      return true;
    } catch (cause) {
      setDbError(
        cause instanceof Error ? cause.message : "Could not send cloud broadcast.",
      );
      return false;
    } finally {
      setSendingCloudBroadcast(false);
    }
  };

  const deleteCloudBroadcast = async (id: string): Promise<void> => {
    setDeletingCloudId(id);
    setDbError(null);
    try {
      const response = await fetch(
        apiUrl(`/api/admin/cloud-broadcasts/${encodeURIComponent(id)}`),
        {
          method: "DELETE",
          headers: getAdminHeaders(false),
        },
      );
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : `Could not delete cloud broadcast (HTTP ${response.status}).`,
        );
      }
      setCloudBroadcasts((prev) => prev.filter((item) => item.id !== id));
    } catch (cause) {
      setDbError(
        cause instanceof Error ? cause.message : "Could not delete cloud broadcast.",
      );
    } finally {
      setDeletingCloudId(null);
    }
  };

  const directApkPreview =
    Boolean(selectedApkSummary) ||
    (downloadUrl.trim().length > 0 && isDirectApkInstallUrl(downloadUrl.trim(), `${serverUrl}/`));

  return (
    <main className="min-h-screen bg-background px-4 py-6 pb-16 pt-safe text-foreground">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border/80 bg-card/85 px-4 py-3.5 backdrop-blur-sm">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-primary">
              <Database className="h-3.5 w-3.5 shrink-0" />
              <span>App Update Database</span>
              {isUnlocked && (
                <span className="inline-flex items-center gap-1 font-sans text-[10px] font-semibold normal-case tracking-normal text-muted-foreground">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      liveConnected ? "bg-emerald-400 animate-pulse" : "bg-muted-foreground/60"
                    }`}
                  />
                  {liveConnected ? "Live" : "Syncing"}
                </span>
              )}
            </div>
            <h1 className="mt-1 font-syne text-2xl font-extrabold tracking-tight sm:text-3xl">
              Hutaotik Admin
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Publish releases, send DB-resilient OPT cloud broadcasts, and monitor live users.
            </p>
          </div>
          {isUnlocked && (
            <div className="flex shrink-0 items-center gap-1.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="admin-opt-menu-trigger"
                    className="h-9 gap-1.5 rounded-xl border-primary/40 bg-primary/10 px-3 text-xs font-bold text-foreground hover:bg-primary/20"
                  >
                    <Cloud className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>OPT</span>
                    {cloudBroadcasts.length > 0 && (
                      <span className="font-mono text-[10px] text-primary tabular-nums">
                        ({cloudBroadcasts.length})
                      </span>
                    )}
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={8}
                  className="w-64 rounded-2xl border border-border/85 bg-popover/95 p-1.5 shadow-xl backdrop-blur-xl"
                >
                  <DropdownMenuLabel className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    OPT Cloud &amp; Controls
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    data-testid="admin-opt-cloud-update"
                    onSelect={() => {
                      setCloudKind("update");
                      setActiveTab("opt");
                    }}
                    className="cursor-pointer rounded-xl px-2.5 py-2 gap-2.5"
                  >
                    <Sparkles className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Send Cloud Update</p>
                      <p className="text-[10px] text-muted-foreground">
                        Saved permanently locally + push
                      </p>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="admin-opt-local-announcement"
                    onSelect={() => {
                      setCloudKind("announcement");
                      setActiveTab("opt");
                    }}
                    className="cursor-pointer rounded-xl px-2.5 py-2 gap-2.5"
                  >
                    <Megaphone className="h-4 w-4 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Send Local Announcement</p>
                      <p className="text-[10px] text-muted-foreground">
                        Saved locally on user devices + push
                      </p>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setMode("push");
                      setActiveTab("publish");
                    }}
                    className="cursor-pointer rounded-xl px-2.5 py-2 gap-2.5"
                  >
                    <BellRing className="h-4 w-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Custom Push Alert</p>
                      <p className="text-[10px] text-muted-foreground">
                        Send one-time notification alert
                      </p>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="my-1 bg-border/70" />
                  <DropdownMenuItem
                    onSelect={() => setActiveTab("fleet")}
                    className="cursor-pointer rounded-xl px-2.5 py-2 gap-2.5"
                  >
                    <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Live Fleet Monitoring</p>
                      <p className="text-[10px] text-muted-foreground">
                        System health, devices &amp; activity
                      </p>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setDbDialogOpen(true)}
                    className="cursor-pointer rounded-xl px-2.5 py-2 gap-2.5"
                  >
                    <Database className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">Database Connection</p>
                      <p className="text-[10px] text-muted-foreground">
                        Switch or recover PostgreSQL link
                      </p>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setServerUrlDraft(serverUrl);
                      setServerDialogError(null);
                      setServerDialogOpen(true);
                    }}
                    className="cursor-pointer rounded-xl px-2.5 py-2 gap-2.5"
                  >
                    <Globe className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold leading-tight">API Server URL</p>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {serverUrl}
                      </p>
                    </div>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void loadDatabase()}
                disabled={loadingDb}
                title="Refresh database"
                className="h-9 w-9 rounded-xl"
              >
                <RefreshCw className={`h-4 w-4 ${loadingDb ? "animate-spin" : ""}`} />
              </Button>
              {(!canUseEmbeddedKey || token.length > 0) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={signOut}
                  className="h-9 gap-1.5 rounded-xl px-3 text-xs"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </Button>
              )}
            </div>
          )}
        </header>

        {!isUnlocked ? (
          <Card className="rounded-2xl border-border bg-card shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ShieldCheck className="h-5 w-5 text-primary" />
                Admin Sign-In
              </CardTitle>
              <CardDescription>
                Connect to your Hutaotik API server and sign in with your Render ADMIN_PASSWORD or ADMIN_APP_KEY.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={login} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="admin-api-url">Hutaotik API server URL</Label>
                  <Input
                    id="admin-api-url"
                    type="url"
                    inputMode="url"
                    autoCapitalize="none"
                    value={serverUrl}
                    onChange={(event) => setServerUrl(event.target.value)}
                    placeholder={DEFAULT_API_SERVER_URL}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="admin-password">Admin password or key</Label>
                  <Input
                    id="admin-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </div>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl font-bold">
                  {busy ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Connecting…
                    </>
                  ) : (
                    "Sign in to Database"
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Quick Summary Strip */}
            {stats && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-2xl border border-border/80 bg-card p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Live Version
                  </p>
                  <p className="mt-1 truncate font-mono text-base font-extrabold text-primary tabular-nums">
                    {stats.latestActiveVersionName ? `v${stats.latestActiveVersionName}` : "None"}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {stats.latestActiveVersionName ? "Live for all users" : "No active release"}
                  </p>
                </div>
                <div className="rounded-2xl border border-border/80 bg-card p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Active Fleet
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-foreground tabular-nums">
                    {stats.totalDevices}
                    {typeof stats.onlineNowCount === "number" && stats.onlineNowCount > 0 && (
                      <span className="ml-1.5 text-[11px] font-semibold text-emerald-400">
                        {stats.onlineNowCount} now
                      </span>
                    )}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {stats.outdatedCount === 0
                      ? "All up to date"
                      : `${stats.outdatedCount} need update`}
                  </p>
                </div>
                <div className="rounded-2xl border border-border/80 bg-card p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Adoption Rate
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-emerald-400 tabular-nums">
                    {typeof stats.adoptionRatePercent === "number"
                      ? `${stats.adoptionRatePercent}%`
                      : stats.totalDevices > 0
                        ? `${Math.round((stats.upToDateCount / stats.totalDevices) * 100)}%`
                        : "100%"}
                  </p>
                  <p className="text-[10px] text-muted-foreground tabular-nums">
                    {stats.upToDateCount} on latest build
                  </p>
                </div>
                <div className="rounded-2xl border border-border/80 bg-card p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Update Taps
                  </p>
                  <p className="mt-1 font-mono text-base font-extrabold text-foreground tabular-nums">
                    {stats.totalDownloads}
                  </p>
                  <p className="text-[10px] text-muted-foreground tabular-nums">
                    {pendingRequestsCount > 0
                      ? `${pendingRequestsCount} pending request${pendingRequestsCount === 1 ? "" : "s"}`
                      : `${cloudBroadcasts.length} OPT cloud saved`}
                  </p>
                </div>
              </div>
            )}

            {dbError && (
              <div role="alert" className="flex flex-col gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="break-words">{dbError}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setServerUrlDraft(serverUrl);
                    setServerDialogError(null);
                    setServerDialogOpen(true);
                  }}
                  className="h-8 shrink-0 rounded-lg border-destructive/40 bg-background/60 px-2.5 text-[11px] font-semibold text-foreground hover:bg-background"
                >
                  Server URL
                </Button>
              </div>
            )}

            {result && (
              <div role="status" className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
                <p className="flex items-center gap-1.5 font-bold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {result.message}
                </p>
                {result.push && result.push.status !== "skipped" && (
                  <p className="text-muted-foreground">
                    Push alerts: {result.push.deliveredCount} of {result.push.deviceCount} delivered (
                    {result.push.status.replaceAll("_", " ")}).
                  </p>
                )}
                {result.warning && <p className="text-amber-400">{result.warning}</p>}
                {result.downloadUrl && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      openAdminExternalUrl(
                        resolveReleaseDownloadUrl(result.downloadUrl!, `${serverUrl}/`).toString(),
                      )
                    }
                    className="mt-1 h-9 w-full gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Published {result.versionName ? `v${result.versionName} ` : ""}APK
                  </Button>
                )}
              </div>
            )}

            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <div className="overflow-x-auto pb-1 -mx-1 px-1">
                <TabsList className="inline-flex min-w-full w-max items-center justify-between gap-1 rounded-2xl border border-border/80 bg-card p-1">
                  <TabsTrigger value="publish" className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap">
                    <Send className="h-3.5 w-3.5 shrink-0" />
                    <span>Publish</span>
                  </TabsTrigger>
                  <TabsTrigger value="opt" className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap">
                    <Cloud className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>OPT Cloud</span>
                    {cloudBroadcasts.length > 0 && (
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        ({cloudBroadcasts.length})
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="polls-events"
                    data-testid="admin-publisher-tab-polls-events"
                    className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap"
                  >
                    <Vote className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>Polls &amp; Events</span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="downloader-status"
                    data-testid="admin-tab-downloader-status"
                    className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span>Download Ops</span>
                    {countUnavailableDownloaders(unavailableDownloaders) > 0 && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-400 tabular-nums">
                        {countUnavailableDownloaders(unavailableDownloaders)}
                      </span>
                    )}
                    {countActiveDownloaderNotes(downloaderNotes) > 0 && (
                      <span className="rounded-full bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-400 tabular-nums">
                        {countActiveDownloaderNotes(downloaderNotes)}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="web-edition"
                    data-testid="admin-tab-web-edition"
                    className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap"
                  >
                    <Globe className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>Web &amp; Ads</span>
                    {!webEditionSettings.webAdsEnabled ? (
                      <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
                        OFF
                      </span>
                    ) : (
                      webEditionSettings.webSponsorAds.filter((a) => a.enabled).length > 0 && (
                        <span className="rounded-full bg-primary/20 px-1.5 py-0.5 font-mono text-[10px] text-primary tabular-nums">
                          {webEditionSettings.webSponsorAds.filter((a) => a.enabled).length}
                        </span>
                      )
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="releases" className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap">
                    <Database className="h-3.5 w-3.5 shrink-0" />
                    <span>DB ({releases.length})</span>
                  </TabsTrigger>
                  <TabsTrigger value="suggestions" className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap">
                    <Bug className="h-3.5 w-3.5 shrink-0" />
                    <span>Bug Report &amp; Suggestions</span>
                    {suggestionCounts.reviewing > 0 && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-400 tabular-nums">
                        {suggestionCounts.reviewing}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger value="fleet" className="gap-1.5 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    <span>Users</span>
                    {pendingRequestsCount > 0 && (
                      <span className="rounded-full bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] text-rose-400 tabular-nums">
                        {pendingRequestsCount}
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>
              </div>

              {/* ── TAB: OPT CLOUD BROADCASTS (LOCAL SAVE + PUSH) ────── */}
              <TabsContent value="opt" className="mt-4 space-y-4">
                <AdminCloudBroadcastPanel
                  kind={cloudKind}
                  onKindChange={setCloudKind}
                  items={cloudBroadcasts}
                  storageSource={cloudStorageSource}
                  connectedUserStreams={cloudConnectedStreams}
                  sending={sendingCloudBroadcast}
                  deletingId={deletingCloudId}
                  onSend={sendCloudBroadcast}
                  onDelete={deleteCloudBroadcast}
                />
              </TabsContent>

              {/* ── TAB: LOBBY POLLS & SCHEDULED EVENT BANNER ─────────── */}
              <TabsContent value="polls-events" className="mt-4 space-y-5">
                <AdminPollsPanel adminToken={token} getAdminHeaders={getAdminHeaders} />
                <AdminEventBannerPanel adminToken={token} getAdminHeaders={getAdminHeaders} />
                <AdminSeasonalThemePanel adminToken={token} getAdminHeaders={getAdminHeaders} />
              </TabsContent>

              {/* ── TAB: DOWNLOAD OPTIONS STATUS & NOTES ─────────────── */}
              <TabsContent value="downloader-status" className="mt-4 space-y-4">
                {downloaderNotesError && (
                  <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{downloaderNotesError}</span>
                  </div>
                )}
                <AdminDownloaderNotesPanel
                  value={downloaderNotes}
                  savingPlatform={savingDownloaderNote}
                  onChange={updateDownloaderNotes}
                />

                {downloaderStatusError && (
                  <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{downloaderStatusError}</span>
                  </div>
                )}
                <AdminDownloaderStatusPanel
                  value={unavailableDownloaders}
                  savingPlatform={savingDownloaderStatus}
                  onChange={updateUnavailableDownloaders}
                />
              </TabsContent>

              {/* ── TAB: WEB EDITION & DOWNLOAD ADS MANAGER ──────────── */}
              <TabsContent value="web-edition" className="mt-4 space-y-3">
                {webEditionFeedback && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                      webEditionFeedback.type === "error"
                        ? "border-destructive/30 bg-destructive/10 text-destructive"
                        : "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                    }`}
                  >
                    {webEditionFeedback.type === "error" ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    )}
                    <span>{webEditionFeedback.text}</span>
                  </div>
                )}
                <AdminWebEditionPanel
                  value={webEditionSettings}
                  latestReleaseVersion={releases[0]?.versionName ?? null}
                  saving={savingWebEdition}
                  getUploadHeaders={() => getAdminHeaders(false)}
                  onSave={updateWebEditionSettings}
                />
              </TabsContent>

              {/* ── TAB 1: PUBLISH UPDATE / ANNOUNCEMENT ───────────── */}
              <TabsContent value="publish" className="mt-4 space-y-4">
                <Card className="rounded-2xl border-border bg-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Push New Release or Broadcast</CardTitle>
                    <CardDescription className="text-xs">
                      Publishing an App Update immediately updates the database so every user on an older version receives the update prompt.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={publish} className="space-y-4">
                      <RadioGroup
                        value={mode}
                        onValueChange={(value) => {
                          setMode(value as PublishMode);
                          setError(null);
                          setResult(null);
                        }}
                        className="grid grid-cols-3 gap-2"
                        aria-label="Post type"
                      >
                        <Label
                          htmlFor="post-type-update"
                          className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border p-2.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                            mode === "update"
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-background/50 text-muted-foreground"
                          }`}
                        >
                          <RadioGroupItem id="post-type-update" value="update" />
                          <span>App Update</span>
                        </Label>
                        <Label
                          htmlFor="post-type-announcement"
                          className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border p-2.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                            mode === "announcement"
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-background/50 text-muted-foreground"
                          }`}
                        >
                          <RadioGroupItem id="post-type-announcement" value="announcement" />
                          <span>Banner</span>
                        </Label>
                        <Label
                          htmlFor="post-type-push"
                          className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border p-2.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                            mode === "push"
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-background/50 text-muted-foreground"
                          }`}
                        >
                          <RadioGroupItem id="post-type-push" value="push" />
                          <span>Custom Push</span>
                        </Label>
                      </RadioGroup>

                      {mode === "update" && (
                        <>
                          <div className="space-y-1.5">
                            <Label htmlFor="release-version-name" className="text-xs">
                              Version Name
                            </Label>
                            <Input
                              id="release-version-name"
                              value={versionName}
                              onChange={(e) => setVersionName(e.target.value)}
                              placeholder="1.2.38"
                              maxLength={32}
                              required
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="release-title" className="text-xs">
                              Headline (optional)
                            </Label>
                            <Input
                              id="release-title"
                              value={releaseTitle}
                              onChange={(e) => setReleaseTitle(e.target.value)}
                              placeholder="e.g. Live Download Progress & UI Fixes"
                              maxLength={120}
                            />
                          </div>
                        </>
                      )}

                      {mode === "push" ? (
                        <div className="space-y-3.5">
                          <div className="space-y-1.5">
                            <Label htmlFor="custom-push-title" className="text-xs">
                              Notification Title
                            </Label>
                            <Input
                              id="custom-push-title"
                              value={customPushTitle}
                              onChange={(e) => setCustomPushTitle(e.target.value)}
                              placeholder="e.g. New Feature Drop! / Server Notice"
                              maxLength={100}
                              required
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="custom-push-body" className="text-xs">
                              Notification Message
                            </Label>
                            <Textarea
                              id="custom-push-body"
                              value={customPushBody}
                              onChange={(e) => setCustomPushBody(e.target.value)}
                              maxLength={500}
                              rows={3}
                              placeholder="Write the exact custom push notification message users will see on their phone…"
                              required
                            />
                            <p className="text-right font-mono text-[10px] text-muted-foreground">
                              {customPushBody.length}/500
                            </p>
                          </div>

                          <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-background/60 p-3 sm:grid-cols-2">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Notification Style</Label>
                              <Select
                                value={customPushAccent}
                                onValueChange={(v) => setCustomPushAccent(v as CustomPushAccent)}
                              >
                                <SelectTrigger className="h-9 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="info">Info (Orange)</SelectItem>
                                  <SelectItem value="update">Update (Blue)</SelectItem>
                                  <SelectItem value="promo">Highlight (Green)</SelectItem>
                                  <SelectItem value="warning">Warning (Red)</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1.5">
                              <Label className="text-xs">Opens When Tapped</Label>
                              <Select
                                value={customPushRoute}
                                onValueChange={(v) => setCustomPushRoute(v as CustomPushRoute)}
                              >
                                <SelectTrigger className="h-9 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="/">Lobby (Home)</SelectItem>
                                  <SelectItem value="/updates">App Updates</SelectItem>
                                  <SelectItem value="/suggestions">Bug Report &amp; Suggestions</SelectItem>
                                  <SelectItem value="/history">Download History</SelectItem>
                                  <SelectItem value="/taotools">TaoTools Suite</SelectItem>
                                  <SelectItem value="/settings">Settings</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <Label htmlFor="release-changelog" className="text-xs">
                            {mode === "update" ? "What's new (Changelog)" : "Announcement message"}
                          </Label>
                          <Textarea
                            id="release-changelog"
                            value={changelog}
                            onChange={(e) => setChangelog(e.target.value)}
                            maxLength={5000}
                            rows={4}
                            placeholder={
                              mode === "update"
                                ? "- Added live download progress bar\n- Fixed GCash menu layout\n- Improved Pinterest & Instagram downloads"
                                : "Write an announcement for the HutaoTik lobby…"
                            }
                            required
                          />
                        </div>
                      )}

                      {mode === "update" ? (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <Label className="text-xs">APK Package Source</Label>
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${
                                directApkPreview
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                                  : "border-border text-muted-foreground"
                              }`}
                            >
                              {selectedApkSummary
                                ? "Direct APK · Background Upload"
                                : downloadUrl.trim()
                                  ? directApkPreview
                                    ? "Direct APK · In-app installer"
                                    : "Share link · Opens browser"
                                  : "No link needed for upload"}
                            </Badge>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-background/60 p-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setApkDeliveryMode("upload");
                                setError(null);
                              }}
                              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                                apkDeliveryMode === "upload"
                                  ? "bg-primary text-primary-foreground shadow-sm"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Upload className="h-3.5 w-3.5" />
                              Upload APK File
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setApkDeliveryMode("link");
                                setError(null);
                              }}
                              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition-colors ${
                                apkDeliveryMode === "link"
                                  ? "bg-primary text-primary-foreground shadow-sm"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              <Globe className="h-3.5 w-3.5" />
                              Download Link (Optional)
                            </button>
                          </div>

                          {apkDeliveryMode === "upload" ? (
                            <div className="space-y-2.5">
                              {nativeUploadAvailable && !adminNotifGranted && (
                                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px]">
                                  <span className="flex items-center gap-1.5 text-amber-300">
                                    <BellRing className="h-3.5 w-3.5 shrink-0" />
                                    Allow notifications to see the live upload progress bar in your status bar.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void requestAdminNotificationPermission().then((granted) => {
                                        setAdminNotifGranted(granted);
                                        if (!granted) openAdminNotificationSettings();
                                      });
                                    }}
                                    className="shrink-0 rounded-lg bg-amber-500/20 px-2.5 py-1 font-bold text-amber-200 hover:bg-amber-500/30"
                                  >
                                    Allow
                                  </button>
                                </div>
                              )}

                              {selectedApkSummary ? (
                                <div className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                                    <FileArchive className="h-5 w-5" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-bold text-foreground">
                                      {selectedApkSummary.name}
                                    </p>
                                    <p className="text-[11px] text-emerald-400">
                                      {selectedApkSummary.size > 0
                                        ? `${formatStorageBytes(selectedApkSummary.size)} · `
                                        : ""}
                                      Ready to upload in background (no link needed)
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={clearSelectedApk}
                                    aria-label="Remove selected APK file"
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-background/60 hover:text-destructive disabled:opacity-50"
                                  >
                                    <X className="h-4 w-4" />
                                  </button>
                                </div>
                              ) : nativeUploadAvailable ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handlePickNativeApk()}
                                  className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 px-4 py-5 text-center transition-colors hover:border-primary/70 hover:bg-primary/10 disabled:pointer-events-none disabled:opacity-60"
                                >
                                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                                    <Upload className="h-5 w-5" />
                                  </div>
                                  <div className="space-y-0.5">
                                    <p className="text-xs font-bold text-foreground">
                                      Tap to select your new <span className="font-mono text-primary">.apk</span> file
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                      Uploads in background with live notification progress · Max 250 MB
                                    </p>
                                  </div>
                                </button>
                              ) : (
                                <label
                                  className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 px-4 py-5 text-center transition-colors hover:border-primary/70 hover:bg-primary/10 ${
                                    busy ? "pointer-events-none opacity-60" : ""
                                  }`}
                                >
                                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                                    <Upload className="h-5 w-5" />
                                  </div>
                                  <div className="space-y-0.5">
                                    <p className="text-xs font-bold text-foreground">
                                      Tap to select your new <span className="font-mono text-primary">.apk</span> file
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                      Users download &amp; install directly inside HutaoTik · Max 250 MB
                                    </p>
                                  </div>
                                  <input
                                    type="file"
                                    accept=".apk,application/vnd.android.package-archive,application/octet-stream,*/*"
                                    className="sr-only"
                                    disabled={busy}
                                    onChange={(event) => {
                                      const file = event.currentTarget.files?.[0] ?? null;
                                      if (file) {
                                        if (!file.name.toLowerCase().endsWith(".apk")) {
                                          setError("Please select an Android .apk file (e.g. hutaotik.apk).");
                                        } else {
                                          setApkFile(file);
                                          setError(null);
                                        }
                                      }
                                      event.currentTarget.value = "";
                                    }}
                                  />
                                </label>
                              )}

                              {uploadProgress !== null && (
                                <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
                                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                                    <span className="truncate text-foreground">{uploadStage || "Uploading APK…"}</span>
                                    <span className="shrink-0 font-mono text-primary">{uploadProgress}%</span>
                                  </div>
                                  <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                                    <div
                                      className="h-full rounded-full bg-primary transition-all duration-200"
                                      style={{ width: `${Math.max(uploadProgress, 3)}%` }}
                                    />
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                                    <span className="truncate">
                                      {uploadByteDetail ||
                                        (nativeUploadAvailable
                                          ? "Uploading in background — you can leave the app & track in notifications."
                                          : "Uploading to server…")}
                                    </span>
                                    {activeUploadRequestId && (
                                      <button
                                        type="button"
                                        onClick={() => cancelNativeApkUpload(activeUploadRequestId)}
                                        className="shrink-0 font-bold text-destructive hover:underline"
                                      >
                                        Cancel
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              <p className="text-[11px] text-muted-foreground">
                                {stats?.githubUploadConfigured
                                  ? "Permanent hosting active: uploaded APKs are automatically mirrored to GitHub Releases CDN."
                                  : "Uploads directly to your Hutaotik API server with auto SHA-256 verification. (Optional: add GITHUB_TOKEN on Render to auto-mirror uploads permanently to GitHub Releases.)"}
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <Input
                                id="release-download-url"
                                type="url"
                                inputMode="url"
                                autoCapitalize="none"
                                value={downloadUrl}
                                onChange={(e) => {
                                  setDownloadUrl(e.target.value);
                                  if (e.target.value.trim().length > 0 && selectedApkSummary) {
                                    clearSelectedApk();
                                  }
                                }}
                                placeholder="https://github.com/.../releases/download/v1.2.21/hutaotik.apk"
                                required={!selectedApkSummary}
                              />
                              <p className="text-[11px] text-muted-foreground">
                                Optional alternative: paste a direct .apk URL (in-app installer) or Google Drive / MediaFire share link (opens browser).
                              </p>
                            </div>
                          )}
                        </div>
                      ) : mode === "announcement" ? (
                        <div className="space-y-1.5">
                          <Label htmlFor="release-download-url" className="text-xs">
                            Link (optional)
                          </Label>
                          <Input
                            id="release-download-url"
                            type="url"
                            inputMode="url"
                            autoCapitalize="none"
                            value={downloadUrl}
                            onChange={(e) => setDownloadUrl(e.target.value)}
                            placeholder="https://..."
                          />
                          <p className="text-[11px] text-muted-foreground">
                            Optional HTTPS link rendered as clickable text in the lobby.
                          </p>
                        </div>
                      ) : null}

                      {mode === "update" ? (
                        <div className="space-y-3 rounded-xl border border-border bg-background/60 p-3">
                          <div className="flex items-center justify-between gap-3">
                            <label htmlFor="mandatory-update-switch" className="cursor-pointer">
                              <span className="block text-xs font-semibold text-foreground">
                                Force / Mandatory Update
                              </span>
                              <span className="block text-[11px] text-muted-foreground">
                                Hide &ldquo;Later&rdquo; so users must update before continuing.
                              </span>
                            </label>
                            <Switch
                              id="mandatory-update-switch"
                              checked={isMandatory}
                              onCheckedChange={setIsMandatory}
                            />
                          </div>

                          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-2.5">
                            <label htmlFor="one-day-notice-switch" className="cursor-pointer">
                              <span className="block text-xs font-semibold text-foreground">
                                1-Day Update Notice
                              </span>
                              <span className="block text-[11px] text-muted-foreground">
                                Show &ldquo;This update will only last 1 day&rdquo; countdown banner to users (off by default).
                              </span>
                            </label>
                            <Switch
                              id="one-day-notice-switch"
                              data-testid="one-day-notice-switch"
                              checked={showOneDayNotice}
                              onCheckedChange={setShowOneDayNotice}
                            />
                          </div>

                          <div className="space-y-1">
                            <Label htmlFor="release-sha256" className="text-[11px] text-muted-foreground">
                              APK SHA-256 (optional)
                            </Label>
                            <Input
                              id="release-sha256"
                              value={sha256}
                              onChange={(e) => setSha256(e.target.value)}
                              placeholder={selectedApkSummary ? "Auto-calculated from uploaded APK" : "64-char hex checksum"}
                              maxLength={64}
                              className="h-9 font-mono text-xs"
                            />
                          </div>
                        </div>
                      ) : mode === "announcement" ? (
                        <div className="space-y-3 rounded-xl border border-border bg-background/60 p-3">
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Style</Label>
                              <Select
                                value={announcementColor}
                                onValueChange={(v) => setAnnouncementColor(v as "info" | "warning" | "update")}
                              >
                                <SelectTrigger className="h-9 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="info">Info (Orange)</SelectItem>
                                  <SelectItem value="update">Update (Blue)</SelectItem>
                                  <SelectItem value="warning">Warning (Red)</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            {!announcementPermanent && (
                              <div className="space-y-1.5">
                                <Label className="text-xs">Duration</Label>
                                <Select value={announcementDays} onValueChange={setAnnouncementDays}>
                                  <SelectTrigger className="h-9 text-xs">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="1">1 Day</SelectItem>
                                    <SelectItem value="3">3 Days</SelectItem>
                                    <SelectItem value="7">7 Days</SelectItem>
                                    <SelectItem value="14">14 Days</SelectItem>
                                    <SelectItem value="30">30 Days</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between">
                            <Label htmlFor="ann-perm" className="text-xs">Pin permanently</Label>
                            <Switch
                              id="ann-perm"
                              checked={announcementPermanent}
                              onCheckedChange={setAnnouncementPermanent}
                            />
                          </div>
                        </div>
                      ) : null}

                      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

                      <Button
                        type="submit"
                        disabled={busy}
                        className="h-11 w-full gap-2 rounded-xl font-bold"
                      >
                        {busy ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {uploadProgress !== null
                              ? uploadProgress >= 99
                                ? "Finalizing APK…"
                                : `Uploading APK (${uploadProgress}%)…`
                              : mode === "push"
                                ? "Sending Push Notification…"
                                : "Publishing…"}
                          </>
                        ) : mode === "update" ? (
                          <>
                            {selectedApkSummary ? <Upload className="h-4 w-4" /> : <ArrowUpCircle className="h-4 w-4" />}
                            {selectedApkSummary
                              ? `Upload APK & Publish v${versionName || "?"}`
                              : `Publish v${versionName || "?"} to All Users`}
                          </>
                        ) : mode === "push" ? (
                          <>
                            <BellRing className="h-4 w-4" />
                            Send Custom Push Notification
                          </>
                        ) : (
                          <>
                            <Megaphone className="h-4 w-4" />
                            Publish Lobby Announcement
                          </>
                        )}
                      </Button>
                    </form>
                  </CardContent>
                </Card>

                {/* Live Android Push Preview + Sent Custom Push Log */}
                {mode === "push" && (
                  <>
                    <Card className="rounded-2xl border-border bg-card/70">
                      <CardHeader className="pb-2">
                        <CardTitle className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                          <span className="flex items-center gap-2">
                            <Bell className="h-4 w-4 text-primary" />
                            Android Notification Preview
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            Opens: {CUSTOM_PUSH_ROUTE_LABELS[customPushRoute]}
                          </Badge>
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="rounded-2xl border border-border/80 bg-background p-3.5 shadow-md">
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full ${
                                customPushAccent === "warning"
                                  ? "bg-rose-500/20 text-rose-400"
                                  : customPushAccent === "update"
                                    ? "bg-blue-500/20 text-blue-400"
                                    : customPushAccent === "promo"
                                      ? "bg-emerald-500/20 text-emerald-400"
                                      : "bg-primary/20 text-primary"
                              }`}
                            >
                              <BellRing className="h-3 w-3" />
                            </span>
                            <span className="font-semibold text-foreground/80">HutaoTik</span>
                            <span>·</span>
                            <span>now</span>
                          </div>
                          <p className="mt-1.5 text-sm font-bold text-foreground">
                            {customPushTitle.trim() || "Your custom push title"}
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                            {customPushBody.trim() ||
                              "Your custom push notification message will appear here in the Android notification shade."}
                          </p>
                        </div>
                      </CardContent>
                    </Card>

                    <Card className="rounded-2xl border-border bg-card">
                      <CardHeader className="pb-2.5">
                        <CardTitle className="flex items-center justify-between gap-2 text-sm">
                          <span className="flex items-center gap-2">
                            <BellRing className="h-4 w-4 text-primary" />
                            Sent Custom Push History ({customPushes.length})
                          </span>
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Recent custom notifications sent to HutaoTik users. Tap Reuse to load one into the editor.
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        {customPushes.length === 0 ? (
                          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                            No custom push notifications sent yet.
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            {customPushes.map((item) => (
                              <div
                                key={item.id}
                                className="rounded-xl border border-border bg-background/60 p-3 space-y-2"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-xs font-bold text-foreground">{item.title}</p>
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] capitalize ${
                                          item.accentType === "warning"
                                            ? "border-rose-500/40 bg-rose-500/10 text-rose-400"
                                            : item.accentType === "update"
                                              ? "border-blue-500/40 bg-blue-500/10 text-blue-400"
                                              : item.accentType === "promo"
                                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                                                : "border-primary/40 bg-primary/10 text-primary"
                                        }`}
                                      >
                                        {item.accentType}
                                      </Badge>
                                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                        {CUSTOM_PUSH_ROUTE_LABELS[item.targetRoute] ?? item.targetRoute}
                                      </Badge>
                                    </div>
                                    <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                                      {item.body}
                                    </p>
                                    <p className="mt-1 text-[10px] text-muted-foreground">
                                      Sent {formatDate(item.createdAt)}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => prefillCustomPush(item)}
                                      className="h-7 rounded-lg px-2 text-[11px]"
                                    >
                                      Reuse
                                    </Button>
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="ghost"
                                      disabled={busyCustomPushId === item.id}
                                      onClick={() => void deleteCustomPush(item.id)}
                                      title="Delete push record"
                                      className="h-7 w-7 text-destructive hover:bg-destructive/15"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </>
                )}

                {/* Live User Prompt Preview */}
                {mode === "update" && (
                  <Card className="rounded-2xl border-border bg-card/70">
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                        <span className="flex items-center gap-2">
                          <Smartphone className="h-4 w-4 text-primary" />
                          User Update Popup Preview
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          Preview Only
                        </Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="rounded-xl border border-primary/25 bg-background p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold">
                              HutaoTik {versionName || "1.2.38"} is available
                            </p>
                          </div>
                          {isMandatory && (
                            <Badge variant="destructive" className="text-[10px]">
                              Required
                            </Badge>
                          )}
                        </div>
                        {releaseTitle.trim() && (
                          <p className="text-xs font-semibold text-primary">{releaseTitle.trim()}</p>
                        )}
                        <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                          {changelog.trim() || "Install the latest version to get the newest improvements."}
                        </p>
                        {showOneDayNotice && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>This update will only last 1 day — 24h 0m remaining</span>
                          </div>
                        )}
                        <div className="flex gap-2 pt-1">
                          {!isMandatory && (
                            <div className="flex-1 rounded-lg border border-border py-1.5 text-center text-xs text-muted-foreground">
                              Later
                            </div>
                          )}
                          <div className="flex-1 rounded-lg bg-primary py-1.5 text-center text-xs font-bold text-primary-foreground">
                            {directApkPreview ? "Download & Update" : "Open Update Link"}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              {/* ── TAB 2: RELEASES DATABASE ──────────────────────── */}
              <TabsContent value="releases" className="mt-4 space-y-3">
                {loadingDb && releases.length === 0 ? (
                  <div className="flex justify-center py-12">
                    <Loader2 className="h-7 w-7 animate-spin text-primary" />
                  </div>
                ) : releases.length === 0 ? (
                  <Card className="rounded-2xl border-dashed border-border bg-card p-8 text-center">
                    <Database className="mx-auto mb-3 h-10 w-10 text-muted-foreground/50" />
                    <p className="text-sm font-bold">No Releases in Database Yet</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Publish your first update from the Publish tab to notify users.
                    </p>
                  </Card>
                ) : (
                  releases.map((rel, index) => {
                    const isLatestLive = rel.isActive && releases.find((r) => r.isActive)?.id === rel.id;
                    const isDirect = isDirectApkInstallUrl(rel.downloadUrl, `${serverUrl}/`);
                    const isBusy = busyReleaseId === rel.id;

                    return (
                      <Card
                        key={rel.id}
                        className={`rounded-2xl border bg-card transition-opacity ${
                          isLatestLive
                            ? "border-primary/45 shadow-sm shadow-primary/10"
                            : !rel.isActive
                              ? "border-border opacity-70"
                              : "border-border"
                        }`}
                      >
                        <CardContent className="space-y-3 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-sm font-extrabold text-foreground">
                                  v{rel.versionName}
                                </span>
                                {isLatestLive && (
                                  <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 text-[10px]">
                                    Live
                                  </Badge>
                                )}
                                {rel.downloadAvailable === false && (
                                  <Badge className="border border-amber-500/40 bg-amber-500/15 text-amber-300 text-[10px]">
                                    APK Unavailable
                                  </Badge>
                                )}
                                {!rel.isActive && (
                                  <Badge variant="secondary" className="text-[10px]">
                                    Paused
                                  </Badge>
                                )}
                                {rel.hasUploadedApk && (
                                  <Badge variant="outline" className="border-primary/35 bg-primary/10 text-[10px] text-primary">
                                    Hosted APK
                                  </Badge>
                                )}
                                {rel.isMandatory && (
                                  <Badge variant="destructive" className="text-[10px]">
                                    Mandatory
                                  </Badge>
                                )}
                                {rel.showOneDayNotice && (
                                  <Badge className="border border-cyan-400/35 bg-cyan-500/10 text-cyan-200 text-[10px]">
                                    1-Day Notice
                                  </Badge>
                                )}
                              </div>
                              {rel.title && (
                                <p className="mt-1 text-xs font-semibold text-primary">{rel.title}</p>
                              )}
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                Published {formatDate(rel.createdAt)} ·{" "}
                                <span className="font-semibold text-foreground">{rel.downloadCount}</span>{" "}
                                download{rel.downloadCount === 1 ? "" : "s"}
                                {rel.fileSize ? ` · ${formatStorageBytes(rel.fileSize)}` : ""}
                                {index === 0 ? "" : ""}
                              </p>
                            </div>
                          </div>

                          <p className="whitespace-pre-wrap rounded-xl bg-background/60 p-2.5 text-xs leading-relaxed text-foreground/90">
                            {rel.changelog}
                          </p>

                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            {isDirect ? (
                              <Download className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            ) : (
                              <Globe className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openAdminExternalUrl(
                                  resolveReleaseDownloadUrl(rel.downloadUrl, `${serverUrl}/`).toString(),
                                )
                              }
                              className="min-w-0 flex-1 truncate text-left underline underline-offset-2 hover:text-primary"
                            >
                              {rel.hasUploadedApk
                                ? `Direct APK upload (${rel.downloadUrl})`
                                : rel.downloadUrl}
                            </button>
                            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                          </div>

                          <div className="flex flex-wrap gap-2 pt-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                openAdminExternalUrl(
                                  resolveReleaseDownloadUrl(rel.downloadUrl, `${serverUrl}/`).toString(),
                                )
                              }
                              className="h-8 gap-1.5 rounded-lg border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/20"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void toggleReleaseActive(rel)}
                              className="h-8 gap-1.5 rounded-lg text-xs"
                            >
                              {rel.isActive ? (
                                <>
                                  <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                                  Pause
                                </>
                              ) : (
                                <>
                                  <PlayCircle className="h-3.5 w-3.5 text-emerald-400" />
                                  Resume
                                </>
                              )}
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => openEditDialog(rel)}
                              className="h-8 gap-1.5 rounded-lg text-xs"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>

                            {rel.isActive && stats?.firebaseConfigured && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isBusy}
                                onClick={() => void resendPushForRelease(rel)}
                                className="h-8 gap-1.5 rounded-lg text-xs"
                              >
                                <Bell className="h-3.5 w-3.5 text-primary" />
                                Push
                              </Button>
                            )}

                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setDeleteTarget(rel)}
                              className="ml-auto h-8 gap-1 rounded-lg text-xs text-destructive hover:bg-destructive/15 hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })
                )}
              </TabsContent>

              {/* ── TAB 3: USERS & FLEET ANALYTICS + UPDATE REQUESTS ──── */}
              <TabsContent value="fleet" className="mt-4 space-y-4">
                {/* User Update Requests Card */}
                <Card data-testid="admin-update-requests-card" className="rounded-2xl border-border bg-card">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2 text-base">
                        <ArrowUpCircle className="h-4 w-4 text-primary" />
                        Update Requests
                        {pendingRequestsCount > 0 && (
                          <Badge className="border border-rose-500/40 bg-rose-500/15 font-mono text-[10px] text-rose-300">
                            {pendingRequestsCount} pending
                          </Badge>
                        )}
                      </CardTitle>
                    </div>
                    <CardDescription className="text-xs">
                      Sent by HutaoTik users when an expired or unavailable update fails to download.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          {
                            key: "pending",
                            label: "Pending",
                            count: updateRequests.filter((r) => r.status === "pending").length,
                          },
                          {
                            key: "resolved",
                            label: "Resolved",
                            count: updateRequests.filter((r) => r.status === "resolved").length,
                          },
                          {
                            key: "dismissed",
                            label: "Dismissed",
                            count: updateRequests.filter((r) => r.status === "dismissed").length,
                          },
                          { key: "all", label: "All", count: updateRequests.length },
                        ] as const
                      ).map((tab) => {
                        const isActive = requestFilter === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setRequestFilter(tab.key)}
                            className={`flex flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors ${
                              isActive
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                            }`}
                          >
                            <span className="text-[11px] font-bold">{tab.label}</span>
                            <span className="font-mono text-xs font-extrabold">{tab.count}</span>
                          </button>
                        );
                      })}
                    </div>

                    {(() => {
                      const visibleRequests =
                        requestFilter === "all"
                          ? updateRequests
                          : updateRequests.filter((r) => r.status === requestFilter);
                      if (visibleRequests.length === 0) {
                        return (
                          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                            {requestFilter === "pending"
                              ? "No pending update requests right now."
                              : "No update requests in this category."}
                          </p>
                        );
                      }
                      return (
                        <div className="space-y-2.5">
                          {visibleRequests.map((reqItem) => {
                            const isReqBusy = busyRequestId === reqItem.id;
                            return (
                              <div
                                key={reqItem.id}
                                className="space-y-2.5 rounded-xl border border-border bg-background/60 p-3"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <p className="truncate text-xs font-bold text-foreground">
                                      {reqItem.deviceModel || "Android Device"}
                                      {reqItem.androidVersion ? ` · Android ${reqItem.androidVersion}` : ""}
                                    </p>
                                    <p className="text-[11px] text-muted-foreground">
                                      On{" "}
                                      <span className="font-mono font-semibold text-foreground">
                                        {reqItem.currentVersionName ? `v${reqItem.currentVersionName}` : "unknown"}
                                      </span>
                                      {reqItem.targetVersionName || reqItem.targetVersionCode
                                        ? ` → requested ${reqItem.targetVersionName ? `v${reqItem.targetVersionName}` : "latest update"}`
                                        : ""}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground">
                                      {formatRelativeTime(reqItem.createdAt)}
                                      {reqItem.installId ? ` · ID ${reqItem.installId.slice(0, 12)}` : ""}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                                    <Badge
                                      variant="outline"
                                      className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-300"
                                    >
                                      {formatUpdateRequestReason(reqItem.reason)}
                                    </Badge>
                                    {reqItem.status === "resolved" ? (
                                      <Badge className="border border-emerald-500/35 bg-emerald-500/15 text-[10px] text-emerald-400">
                                        Resolved
                                      </Badge>
                                    ) : reqItem.status === "dismissed" ? (
                                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                        Dismissed
                                      </Badge>
                                    ) : (
                                      <Badge className="border border-rose-500/35 bg-rose-500/15 text-[10px] text-rose-300">
                                        Pending
                                      </Badge>
                                    )}
                                  </div>
                                </div>

                                {reqItem.errorMessage && (
                                  <p className="rounded-lg bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
                                    {reqItem.errorMessage}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={isReqBusy}
                                    onClick={() => respondWithNewUpdate(reqItem)}
                                    className="h-7 gap-1 rounded-lg border-primary/40 bg-primary/10 px-2.5 text-[11px] font-bold text-primary hover:bg-primary/20"
                                  >
                                    <Upload className="h-3 w-3" />
                                    Publish Update
                                  </Button>
                                  {reqItem.status !== "resolved" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={isReqBusy}
                                      onClick={() => void updateRequestStatus(reqItem, "resolved")}
                                      className="h-7 gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-500"
                                    >
                                      <CheckCircle2 className="h-3 w-3" />
                                      Resolve
                                    </Button>
                                  )}
                                  {reqItem.status !== "dismissed" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isReqBusy}
                                      onClick={() => void updateRequestStatus(reqItem, "dismissed")}
                                      className="h-7 gap-1 rounded-lg px-2.5 text-[11px]"
                                    >
                                      <XCircle className="h-3 w-3" />
                                      Dismiss
                                    </Button>
                                  )}
                                  {reqItem.status !== "pending" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isReqBusy}
                                      onClick={() => void updateRequestStatus(reqItem, "pending")}
                                      className="h-7 gap-1 rounded-lg px-2.5 text-[11px]"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      Reopen
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    disabled={isReqBusy}
                                    onClick={() => void deleteUpdateRequest(reqItem.id)}
                                    title="Delete update request"
                                    className="ml-auto h-7 w-7 text-destructive hover:bg-destructive/15"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>

                <AdminMonitoringPanel
                  stats={stats}
                  devices={devices}
                  systemHealth={systemHealth}
                  recentActivity={recentActivity}
                  liveConnected={liveConnected}
                  lastSyncedAt={lastSyncedAt}
                  onOpenDatabaseControls={() => setDbDialogOpen(true)}
                />

                {/* Lobby Announcements Management */}
                <Card className="rounded-2xl border-border bg-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Megaphone className="h-4 w-4 text-primary" />
                      Lobby Announcements ({announcements.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {announcements.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                        No lobby announcements posted.
                      </p>
                    ) : (
                      announcements.map((ann) => (
                        <div
                          key={ann.id}
                          className={`flex items-start justify-between gap-3 rounded-xl border border-border bg-background/60 p-3 ${
                            ann.isActive ? "" : "opacity-60"
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <Badge variant="outline" className="text-[10px] uppercase">
                                {ann.colorType}
                              </Badge>
                              <span className="text-[10px] text-muted-foreground">
                                {ann.isPermanent ? "Permanent" : "Timed"}
                              </span>
                            </div>
                            <p className="whitespace-pre-wrap break-words text-xs">{ann.content}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Switch
                              checked={ann.isActive}
                              onCheckedChange={() => void toggleAnnouncement(ann)}
                              aria-label="Toggle announcement active"
                            />
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => void deleteAnnouncement(ann.id)}
                              className="h-8 w-8 text-destructive hover:bg-destructive/15"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* ── TAB 4: BUG REPORT & SUGGESTIONS ──────────────────── */}
              <TabsContent value="suggestions" className="mt-4 space-y-4">
                <Card className="rounded-2xl border-border bg-card">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                      <Lightbulb className="h-4 w-4 text-primary" />
                      <span>Bug Report &amp; Suggestions</span>
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Review bug reports and feature ideas sent from HutaoTik. Approve or reject them below — unnoticed items automatically move to the Archive after 3 days.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Sub-filter bar */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { key: "reviewing", label: "Inbox", count: suggestionCounts.reviewing },
                          { key: "approved", label: "Approved", count: suggestionCounts.approved },
                          { key: "rejected", label: "Rejected", count: suggestionCounts.rejected },
                          { key: "archived", label: "Archive", count: suggestionCounts.archived },
                        ] as const
                      ).map((tab) => {
                        const isActive = suggestionFilter === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setSuggestionFilter(tab.key)}
                            className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors ${
                              isActive
                                ? "border-primary bg-primary/15 text-primary"
                                : "border-border bg-background/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                            }`}
                          >
                            <span className="text-[11px] font-bold">{tab.label}</span>
                            <span className="mt-0.5 font-mono text-xs font-extrabold">{tab.count}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Sort bar */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        Sort suggestions
                      </span>
                      <div className="inline-flex rounded-xl border border-border bg-background/60 p-0.5">
                        <button
                          type="button"
                          onClick={() => setSuggestionSort("top")}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                            suggestionSort === "top"
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Flame className="h-3 w-3" />
                          Most Upvoted
                        </button>
                        <button
                          type="button"
                          onClick={() => setSuggestionSort("newest")}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                            suggestionSort === "newest"
                              ? "bg-primary text-primary-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          Newest
                        </button>
                      </div>
                    </div>

                    {/* Filtered suggestions list */}
                    {(() => {
                      const visibleSuggestions = suggestions
                        .filter((item) => item.status === suggestionFilter)
                        .sort((a, b) => {
                          if (suggestionSort === "top" && b.upvotes !== a.upvotes) {
                            return b.upvotes - a.upvotes;
                          }
                          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                        });
                      if (visibleSuggestions.length === 0) {
                        return (
                          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                            {suggestionFilter === "reviewing"
                              ? "All caught up! No pending suggestions waiting for review."
                              : suggestionFilter === "archived"
                                ? "Archive is empty. Suggestions left unnoticed for 3 days automatically appear here."
                                : `No ${getSuggestionStatusLabel(suggestionFilter).toLowerCase()} suggestions yet.`}
                          </div>
                        );
                      }

                      return (
                        <div className="space-y-3">
                          {visibleSuggestions.map((item) => {
                            const isItemBusy = busySuggestionId === item.id;
                            const countdown =
                              item.status === "reviewing"
                                ? formatArchiveCountdown(item.autoArchiveAt)
                                : null;
                            const noteValue =
                              noteDrafts[item.id] !== undefined
                                ? noteDrafts[item.id]
                                : item.adminNote ?? "";

                            const isBug = isBugReportContent(item.content);
                            return (
                              <div
                                key={item.id}
                                className={`space-y-3 rounded-xl border p-3.5 ${
                                  isBug
                                    ? "border-rose-500/35 bg-rose-500/5"
                                    : "border-border bg-background/60"
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="truncate text-xs font-bold text-foreground">
                                        {item.authorName}
                                      </p>
                                      {isBug && (
                                        <Badge className="gap-1 border border-rose-500/40 bg-rose-500/15 text-[10px] font-bold text-rose-400">
                                          <Bug className="h-2.5 w-2.5" />
                                          Bug
                                        </Badge>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-muted-foreground">
                                      {formatRelativeTime(item.createdAt)}
                                      {countdown ? ` • ${countdown}` : ""}
                                      {item.status === "archived" && item.archivedAt
                                        ? ` • Archived ${formatRelativeTime(item.archivedAt)}`
                                        : ""}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <Badge
                                      variant="outline"
                                      className="gap-1 border-primary/30 bg-primary/10 font-mono text-[10px] font-bold text-primary"
                                    >
                                      <ThumbsUp className="h-2.5 w-2.5" />
                                      {item.upvotes}
                                    </Badge>
                                    {item.status === "approved" ? (
                                      <Badge className="gap-1 border border-emerald-500/35 bg-emerald-500/15 text-[10px] text-emerald-400">
                                        <CheckCircle2 className="h-3 w-3" />
                                        Approved
                                      </Badge>
                                    ) : item.status === "rejected" ? (
                                      <Badge className="gap-1 border border-rose-500/35 bg-rose-500/15 text-[10px] text-rose-400">
                                        <XCircle className="h-3 w-3" />
                                        Rejected
                                      </Badge>
                                    ) : item.status === "archived" ? (
                                      <Badge variant="outline" className="gap-1 text-[10px] text-muted-foreground">
                                        <Archive className="h-3 w-3" />
                                        Archived
                                      </Badge>
                                    ) : (
                                      <Badge className="gap-1 border border-amber-500/35 bg-amber-500/15 text-[10px] text-amber-400">
                                        <Clock className="h-3 w-3" />
                                        Reviewing
                                      </Badge>
                                    )}
                                  </div>
                                </div>

                                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">
                                  {item.content}
                                </p>

                                {Array.isArray(item.imageUrls) && item.imageUrls.length > 0 && (
                                  <ReportImageGallery imageUrls={item.imageUrls} compact />
                                )}

                                <Input
                                  value={noteValue}
                                  onChange={(e) =>
                                    setNoteDrafts((prev) => ({
                                      ...prev,
                                      [item.id]: e.target.value,
                                    }))
                                  }
                                  maxLength={500}
                                  placeholder="Optional admin reply (shown to users)…"
                                  className="h-9 rounded-lg bg-card text-xs"
                                  disabled={isItemBusy}
                                />

                                <div className="flex flex-wrap items-center gap-1.5">
                                  {item.status !== "approved" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={isItemBusy}
                                      onClick={() => void updateSuggestionStatus(item, "approved")}
                                      className="h-8 gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500"
                                    >
                                      {isItemBusy ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                      )}
                                      Approve
                                    </Button>
                                  )}

                                  {item.status !== "rejected" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="destructive"
                                      disabled={isItemBusy}
                                      onClick={() => void updateSuggestionStatus(item, "rejected")}
                                      className="h-8 gap-1 rounded-lg px-3 text-xs font-bold"
                                    >
                                      <XCircle className="h-3.5 w-3.5" />
                                      Reject
                                    </Button>
                                  )}

                                  {item.status === "reviewing" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isItemBusy}
                                      onClick={() => void updateSuggestionStatus(item, "archived")}
                                      className="h-8 gap-1 rounded-lg px-2.5 text-xs"
                                    >
                                      <Archive className="h-3.5 w-3.5" />
                                      Archive
                                    </Button>
                                  )}

                                  {item.status !== "reviewing" && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isItemBusy}
                                      onClick={() => void updateSuggestionStatus(item, "reviewing")}
                                      className="h-8 gap-1 rounded-lg px-2.5 text-xs"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                      Reviewing
                                    </Button>
                                  )}

                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    disabled={isItemBusy}
                                    onClick={() => void deleteSuggestion(item.id)}
                                    title="Delete suggestion"
                                    className="ml-auto h-8 w-8 text-destructive hover:bg-destructive/15"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>

                                {/* Discussion & User Replies to Admin */}
                                {(() => {
                                  const comments = item.comments ?? [];
                                  const replyDraft = adminCommentDrafts[item.id] ?? "";
                                  return (
                                    <div className="space-y-2 border-t border-border/60 pt-2.5">
                                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                                        <MessageCircle className="h-3.5 w-3.5 text-primary" />
                                        <span>
                                          Comments ({comments.length})
                                        </span>
                                      </div>

                                      {comments.length > 0 && (
                                        <div className="space-y-1.5">
                                          {comments.map((comment) => (
                                            <div
                                              key={comment.id}
                                              className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                                                comment.isAdmin
                                                  ? "border-primary/25 bg-primary/5"
                                                  : "border-border/70 bg-card"
                                              }`}
                                            >
                                              <div className="min-w-0 flex-1 space-y-0.5">
                                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                                  <span className="font-semibold text-foreground">
                                                    {comment.authorName}
                                                  </span>
                                                  {comment.isAdmin && (
                                                    <span className="inline-flex items-center gap-0.5 rounded bg-primary/15 px-1 py-0.5 text-[10px] font-bold text-primary">
                                                      <ShieldCheck className="h-2.5 w-2.5" />
                                                      Admin
                                                    </span>
                                                  )}
                                                  {comment.replyTo === "admin" && !comment.isAdmin && (
                                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-primary">
                                                      <CornerDownRight className="h-2.5 w-2.5" />
                                                      Replied to Admin
                                                    </span>
                                                  )}
                                                  <span>·</span>
                                                  <span>{formatRelativeTime(comment.createdAt)}</span>
                                                </div>
                                                <p className="whitespace-pre-wrap break-words text-foreground/90">
                                                  {comment.content}
                                                </p>
                                              </div>
                                              <Button
                                                type="button"
                                                size="icon"
                                                variant="ghost"
                                                disabled={busyCommentId === comment.id}
                                                onClick={() => void deleteSuggestionComment(item.id, comment.id)}
                                                title="Delete comment"
                                                className="h-7 w-7 shrink-0 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                                              >
                                                {busyCommentId === comment.id ? (
                                                  <Loader2 className="h-3 w-3 animate-spin" />
                                                ) : (
                                                  <Trash2 className="h-3 w-3" />
                                                )}
                                              </Button>
                                            </div>
                                          ))}
                                        </div>
                                      )}

                                      <div className="flex items-center gap-1.5">
                                        <Input
                                          value={replyDraft}
                                          onChange={(e) =>
                                            setAdminCommentDrafts((prev) => ({
                                              ...prev,
                                              [item.id]: e.target.value,
                                            }))
                                          }
                                          maxLength={600}
                                          placeholder="Post a follow-up admin reply in comments…"
                                          className="h-8 flex-1 rounded-lg bg-card text-xs"
                                          disabled={isItemBusy}
                                          onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.shiftKey) {
                                              e.preventDefault();
                                              void postAdminSuggestionComment(item.id);
                                            }
                                          }}
                                        />
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          disabled={isItemBusy || replyDraft.trim().length < 2}
                                          onClick={() => void postAdminSuggestionComment(item.id)}
                                          className="h-8 gap-1 rounded-lg px-2.5 text-xs font-semibold"
                                        >
                                          <Send className="h-3 w-3" />
                                          Reply
                                        </Button>
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>

      {/* Edit Release Dialog */}
      <Dialog open={editingRelease !== null} onOpenChange={(open) => !open && setEditingRelease(null)}>
        <DialogContent className="max-w-md rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle>
              Edit Release {editingRelease ? `v${editingRelease.versionName}` : ""}
            </DialogTitle>
            <DialogDescription>
              Update the release title, download link, changelog, or mandatory requirement.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveEditRelease} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="edit-ver-name" className="text-xs">Version Name</Label>
              <Input
                id="edit-ver-name"
                value={editVersionName}
                onChange={(e) => setEditVersionName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-title" className="text-xs">Headline</Label>
              <Input
                id="edit-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                maxLength={120}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-url" className="text-xs">
                {editingRelease?.hasUploadedApk
                  ? "Replace Hosted APK with HTTPS Link (optional)"
                  : "HTTPS APK Download Link"}
              </Label>
              <Input
                id="edit-url"
                type="url"
                value={editDownloadUrl}
                onChange={(e) => setEditDownloadUrl(e.target.value)}
                placeholder={
                  editingRelease?.hasUploadedApk
                    ? "Leave blank to keep uploaded APK on server"
                    : "https://..."
                }
                required={!editingRelease?.hasUploadedApk}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-changelog" className="text-xs">Changelog</Label>
              <Textarea
                id="edit-changelog"
                rows={4}
                value={editChangelog}
                onChange={(e) => setEditChangelog(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-sha256" className="text-xs">SHA-256 (optional)</Label>
              <Input
                id="edit-sha256"
                value={editSha256}
                onChange={(e) => setEditSha256(e.target.value)}
                className="font-mono text-xs"
                maxLength={64}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/60 px-3 py-2.5">
              <Label htmlFor="edit-mandatory" className="text-xs">Mandatory Update</Label>
              <Switch
                id="edit-mandatory"
                checked={editMandatory}
                onCheckedChange={setEditMandatory}
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-background/60 px-3 py-2.5">
              <Label htmlFor="edit-one-day-notice" className="text-xs">1-Day Update Notice</Label>
              <Switch
                id="edit-one-day-notice"
                checked={editShowOneDayNotice}
                onCheckedChange={setEditShowOneDayNotice}
              />
            </div>
            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditingRelease(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? "Saving…" : "Save Changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Database Connection Switcher Dialog */}
      <Dialog open={dbDialogOpen} onOpenChange={setDbDialogOpen}>
        <DialogContent className="max-h-[88dvh] max-w-lg overflow-y-auto rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Database className="h-4 w-4 text-primary" />
              Switch &amp; Migrate All Users&apos; Database
            </DialogTitle>
            <DialogDescription>
              Paste a new PostgreSQL link to copy all existing data from your active database and transfer every connected HutaoTik user to the new database at once.
            </DialogDescription>
          </DialogHeader>
          <DatabaseSettingsPanel defaultOpen adminMode />
        </DialogContent>
      </Dialog>

      {/* Server URL Settings Dialog */}
      <Dialog open={serverDialogOpen} onOpenChange={setServerDialogOpen}>
        <DialogContent className="max-w-md rounded-2xl border-border bg-card">
          <DialogHeader>
            <DialogTitle>Hutaotik API Server</DialogTitle>
            <DialogDescription>
              Direct passwordless access is enabled via this admin app&apos;s built-in private key. Update the Render server URL here if it ever changes.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveServerSettings} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="settings-api-url" className="text-xs">API Base URL</Label>
              <Input
                id="settings-api-url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                value={serverUrlDraft}
                onChange={(event) => setServerUrlDraft(event.target.value)}
                placeholder={DEFAULT_API_SERVER_URL}
                required
              />
            </div>
            {serverDialogError && (
              <p role="alert" className="text-xs text-destructive">
                {serverDialogError}
              </p>
            )}
            <DialogFooter className="gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setServerDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingServerUrl}>
                {savingServerUrl ? "Checking…" : "Save & Reconnect"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Release Confirmation */}
      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete v{deleteTarget?.versionName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes v{deleteTarget?.versionName} from the App Update Database. If you only want to stop users from updating to it, use Pause instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void confirmDeleteRelease()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete Release
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
