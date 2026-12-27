import { useMemo, useState } from "react";
import {
  Activity,
  Bell,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Radio,
  Search,
  Server,
  Smartphone,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatRelativeTime } from "@/lib/suggestions";
import type { AdminUpdateDevice } from "@/lib/app-updates";

export interface AdminSystemHealth {
  uptimeSeconds: number;
  rssMb: number;
  heapUsedMb: number;
  database: {
    mode: "connected" | "fallback" | "removed";
    source: "env" | "custom" | "none";
    host: string | null;
    databaseName: string | null;
    maskedUrl: string | null;
  };
  sseAdminClients: number;
  sseUserPushClients: number;
  cloudBroadcasts: {
    mirrorCount: number;
    updatesCount: number;
    announcementsCount: number;
    mirrorReady: boolean;
  };
  serverTime: string;
}

export interface FleetActivityItem {
  id: string;
  type: string;
  label: string;
  detail: string | null;
  at: string;
}

export interface AdminMonitoringStats {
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
}

type DeviceMonitorFilter = "all" | "online" | "up_to_date" | "outdated";
type DeviceSortKey = "last_seen" | "version" | "model";

function formatUptime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86_400);
  const hours = Math.floor((safe % 86_400) / 3_600);
  const mins = Math.floor((safe % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${safe}s`;
}

function activityDotColor(type: string): string {
  switch (type) {
    case "device_checkin":
      return "bg-emerald-400";
    case "cloud_broadcast":
      return "bg-primary";
    case "release_changed":
    case "release_download":
      return "bg-sky-400";
    case "update_request":
      return "bg-amber-400";
    default:
      return "bg-muted-foreground";
  }
}

export function AdminMonitoringPanel({
  stats,
  devices,
  systemHealth,
  recentActivity,
  liveConnected,
  lastSyncedAt,
  onOpenDatabaseControls,
}: {
  stats: AdminMonitoringStats | null;
  devices: Array<AdminUpdateDevice & { onlineNow?: boolean }>;
  systemHealth: AdminSystemHealth | null;
  recentActivity: FleetActivityItem[];
  liveConnected: boolean;
  lastSyncedAt: string | null;
  onOpenDatabaseControls?: () => void;
}) {
  const [deviceFilter, setDeviceFilter] = useState<DeviceMonitorFilter>("all");
  const [deviceSearch, setDeviceSearch] = useState("");
  const [deviceSort, setDeviceSort] = useState<DeviceSortKey>("last_seen");

  const onlineNowCount = useMemo(() => {
    if (typeof stats?.onlineNowCount === "number") return stats.onlineNowCount;
    return devices.filter((d) => d.onlineNow).length;
  }, [devices, stats?.onlineNowCount]);

  const adoptionRate = useMemo(() => {
    if (typeof stats?.adoptionRatePercent === "number") return stats.adoptionRatePercent;
    if (!stats || stats.totalDevices === 0) return 100;
    return Math.round((stats.upToDateCount / stats.totalDevices) * 100);
  }, [stats]);

  const filteredDevices = useMemo(() => {
    const q = deviceSearch.trim().toLowerCase();
    return devices
      .filter((device) => {
        if (deviceFilter === "online" && !device.onlineNow) return false;
        if (deviceFilter === "up_to_date" && device.status !== "up_to_date") return false;
        if (deviceFilter === "outdated" && device.status !== "outdated") return false;
        if (!q) return true;
        const haystack = [
          device.username ?? "",
          device.deviceModel ?? "",
          device.androidVersion ?? "",
          device.versionName ?? "",
          device.installId ?? "",
          device.platform ?? "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        if (deviceSort === "version") {
          return b.effectiveVersionCode - a.effectiveVersionCode;
        }
        if (deviceSort === "model") {
          return (a.deviceModel || "Android").localeCompare(b.deviceModel || "Android");
        }
        return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
      });
  }, [deviceFilter, deviceSearch, deviceSort, devices]);

  return (
    <div className="space-y-4">
      {/* ── Live System Health Card ────────────────────────── */}
      <Card
        data-testid="admin-system-health-card"
        className="rounded-2xl border-border/80 bg-card shadow-none"
      >
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base font-bold">
              <Server className="h-4 w-4 text-primary" />
              System &amp; Fleet Health
            </CardTitle>
            <span
              data-testid="fleet-live-indicator"
              className="inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <Radio
                className={`h-3.5 w-3.5 ${
                  liveConnected ? "text-emerald-400 animate-pulse" : "text-muted-foreground"
                }`}
              />
              <span className={liveConnected ? "text-emerald-400" : "text-muted-foreground"}>
                {liveConnected ? "Live Stream Connected" : "Auto-Sync (15s)"}
              </span>
            </span>
          </div>
          <CardDescription className="text-xs">
            Real-time server telemetry, database state, push delivery, and fleet version adoption.
            {lastSyncedAt ? ` · Synced ${formatRelativeTime(lastSyncedAt)}` : ""}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {systemHealth && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-border/75 bg-background/50 p-3 space-y-1">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Cpu className="h-3 w-3 text-primary" />
                  API Uptime
                </p>
                <p className="font-mono text-sm font-bold text-foreground tabular-nums">
                  {formatUptime(systemHealth.uptimeSeconds)}
                </p>
                <p className="text-[10px] text-muted-foreground tabular-nums">
                  {systemHealth.rssMb} MB RSS
                </p>
              </div>

              <button
                type="button"
                onClick={onOpenDatabaseControls}
                className="rounded-xl border border-border/75 bg-background/50 p-3 space-y-1 text-left transition-colors hover:border-primary/45 cursor-pointer"
              >
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Database className="h-3 w-3 text-primary" />
                  Database
                </p>
                <p
                  className={`text-sm font-bold ${
                    systemHealth.database.mode === "connected"
                      ? "text-emerald-400"
                      : "text-amber-400"
                  }`}
                >
                  {systemHealth.database.mode === "connected"
                    ? "Connected"
                    : systemHealth.database.mode === "removed"
                      ? "Removed"
                      : "Fallback"}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">
                  {systemHealth.database.databaseName || "Tap to configure"}
                </p>
              </button>

              <div className="rounded-xl border border-border/75 bg-background/50 p-3 space-y-1">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Bell className="h-3 w-3 text-primary" />
                  Push &amp; Live SSE
                </p>
                <p className="font-mono text-sm font-bold text-foreground tabular-nums">
                  {stats?.firebaseConfigured ? "FCM + SSE" : "SSE + Poll"}
                </p>
                <p className="text-[10px] text-muted-foreground tabular-nums">
                  {systemHealth.sseUserPushClients} live · {stats?.pushTokenCount ?? 0} tokens
                </p>
              </div>

              <div className="rounded-xl border border-border/75 bg-background/50 p-3 space-y-1">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Cloud className="h-3 w-3 text-primary" />
                  Cloud Vault
                </p>
                <p className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                  {systemHealth.cloudBroadcasts.mirrorCount} saved
                </p>
                <p className="text-[10px] text-muted-foreground tabular-nums">
                  {systemHealth.cloudBroadcasts.updatesCount} upd ·{" "}
                  {systemHealth.cloudBroadcasts.announcementsCount} ann
                </p>
              </div>
            </div>
          )}

          {/* Fleet Adoption Progress Bar */}
          {stats && (
            <div className="rounded-xl border border-border/75 bg-background/50 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground">
                  Latest Version Adoption{" "}
                  {stats.latestActiveVersionName ? (
                    <span className="font-mono text-primary">
                      (v{stats.latestActiveVersionName})
                    </span>
                  ) : null}
                </span>
                <span className="font-mono font-bold text-emerald-400 tabular-nums">
                  {adoptionRate}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${Math.max(adoptionRate, stats.totalDevices > 0 ? 4 : 0)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                <span>
                  {stats.upToDateCount} up to date · {stats.outdatedCount} outdated
                </span>
                <span>{stats.totalDownloads} total update downloads</span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Active Fleet & Device Monitor ──────────────────── */}
      <Card className="rounded-2xl border-border/80 bg-card shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-bold">
            <Users className="h-4 w-4 text-primary" />
            User Fleet Monitor
          </CardTitle>
          <CardDescription className="text-xs">
            Active Android APK devices matched by version and APK SHA-256 checksum.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {stats ? (
            <>
              {/* Active Windows KPI Strip */}
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
                    Online 15m
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-emerald-400 tabular-nums">
                    {onlineNowCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border/75 bg-background/50 p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Active 24h
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-foreground tabular-nums">
                    {stats.activeLast24Hours ?? stats.activeLast7Days}
                  </p>
                </div>
                <div className="rounded-xl border border-border/75 bg-background/50 p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Active 7d
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-primary tabular-nums">
                    {stats.activeLast7Days}
                  </p>
                </div>
                <div className="rounded-xl border border-border/75 bg-background/50 p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Total 30d
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-foreground tabular-nums">
                    {stats.totalDevices}
                  </p>
                </div>
                <div className="rounded-xl border border-border/75 bg-background/50 p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Up to Date
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-emerald-400 tabular-nums">
                    {stats.upToDateCount}
                  </p>
                </div>
                <div className="rounded-xl border border-border/75 bg-background/50 p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Outdated
                  </p>
                  <p className="mt-0.5 font-mono text-base font-bold text-amber-400 tabular-nums">
                    {stats.outdatedCount}
                  </p>
                </div>
              </div>

              {stats.totalDevices > 0 && stats.outdatedCount === 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>All active Android users are up to date (0 outdated).</span>
                </div>
              )}

              {/* Installed Versions Distribution */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Installed Versions
                </p>
                {stats.versionBreakdown.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border/80 p-4 text-center text-xs text-muted-foreground">
                    No users checked in yet. Users appear here once they enter a username in Taotik.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {stats.versionBreakdown.map((row) => {
                      const pct =
                        stats.totalDevices > 0
                          ? Math.round((row.count / stats.totalDevices) * 100)
                          : 0;
                      const isCurrent =
                        stats.latestActiveVersionCode !== null &&
                        row.versionCode >= stats.latestActiveVersionCode;
                      return (
                        <div
                          key={row.versionCode}
                          className="space-y-1.5 rounded-xl border border-border/75 bg-background/50 p-2.5"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-bold text-foreground">
                              v{row.versionName}
                              {isCurrent && (
                                <span className="ml-1.5 font-sans text-[10px] font-semibold text-emerald-400">
                                  Latest
                                </span>
                              )}
                            </span>
                            <span className="font-mono font-semibold text-muted-foreground tabular-nums">
                              {row.count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                            <div
                              className={`h-full rounded-full ${
                                isCurrent ? "bg-emerald-500" : "bg-primary"
                              }`}
                              style={{ width: `${Math.max(pct, 4)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Searchable / Filterable / Sortable Device List */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Devices ({filteredDevices.length} of {devices.length})
                  </p>
                  <div className="inline-flex rounded-xl border border-border/80 bg-background/60 p-0.5">
                    {(
                      [
                        { key: "all", label: `All (${devices.length})` },
                        { key: "online", label: `Online (${onlineNowCount})` },
                        { key: "up_to_date", label: `Current (${stats.upToDateCount})` },
                        { key: "outdated", label: `Outdated (${stats.outdatedCount})` },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setDeviceFilter(opt.key)}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold transition-colors cursor-pointer ${
                          deviceFilter === opt.key
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={deviceSearch}
                      onChange={(e) => setDeviceSearch(e.target.value)}
                      placeholder="Search username, device, OS, version, or ID…"
                      className="h-9 rounded-xl pl-8 text-xs"
                    />
                  </div>
                  <Select
                    value={deviceSort}
                    onValueChange={(v) => setDeviceSort(v as DeviceSortKey)}
                  >
                    <SelectTrigger className="h-9 w-full rounded-xl text-xs sm:w-36">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="last_seen">Sort: Last Seen</SelectItem>
                      <SelectItem value="version">Sort: Version</SelectItem>
                      <SelectItem value="model">Sort: Model</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {filteredDevices.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border/80 p-4 text-center text-xs text-muted-foreground">
                    {deviceSearch.trim()
                      ? "No devices match that search."
                      : deviceFilter === "outdated"
                        ? "Zero outdated users — everyone is running the latest version."
                        : deviceFilter === "online"
                          ? "No devices checked in during the last 15 minutes."
                          : "No active Android devices in this view."}
                  </p>
                ) : (
                  <div className="max-h-72 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border/75 bg-background/40">
                    {filteredDevices.map((device) => (
                      <div
                        key={device.installId}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              title={device.onlineNow ? "Online now (last 15m)" : "Offline"}
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                device.onlineNow ? "bg-emerald-400" : "bg-muted-foreground/40"
                              }`}
                            />
                            <Smartphone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            <p className="truncate font-semibold text-foreground">
                              {device.username ? (
                                <span className="text-primary mr-1.5">@{device.username}</span>
                              ) : null}
                              <span>
                                {device.deviceModel ||
                                  (device.platform === "web"
                                    ? "Web User"
                                    : device.platform === "windows"
                                      ? "Windows PC"
                                      : "Android Device")}
                                {device.androidVersion
                                  ? ` · Android ${device.androidVersion}`
                                  : ""}
                              </span>
                            </p>
                          </div>
                          <p className="mt-0.5 pl-3.5 text-[11px] text-muted-foreground tabular-nums">
                            <span className="font-mono font-semibold text-foreground">
                              v{device.versionName}
                            </span>{" "}
                            · Seen {formatRelativeTime(device.lastSeenAt)} ·{" "}
                            <span className="font-mono text-[10px]">
                              {device.installId.slice(0, 10)}
                            </span>
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-semibold ${
                            device.status === "up_to_date"
                              ? "text-emerald-400"
                              : "text-amber-400"
                          }`}
                        >
                          {device.status === "up_to_date" ? "Up to Date" : "Outdated"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="text-center text-xs text-muted-foreground py-4">
              Loading fleet monitoring data…
            </p>
          )}
        </CardContent>
      </Card>

      {/* ── Live Activity Timeline ─────────────────────────── */}
      <Card
        data-testid="admin-live-activity-card"
        className="rounded-2xl border-border/80 bg-card shadow-none"
      >
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm font-bold">
              <Activity className="h-4 w-4 text-primary" />
              Live Activity Feed
            </CardTitle>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {recentActivity.length} recent events
            </span>
          </div>
        </CardHeader>
        <CardContent>
          {recentActivity.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/80 px-4 py-5 text-center text-xs text-muted-foreground">
              Live check-ins, downloads, update requests, and cloud broadcasts will stream here automatically.
            </p>
          ) : (
            <div className="max-h-60 divide-y divide-border/60 overflow-y-auto">
              {recentActivity.map((event) => (
                <div
                  key={event.id}
                  className="flex items-start justify-between gap-3 py-2 text-xs first:pt-0 last:pb-0"
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 rounded-full shrink-0 ${activityDotColor(event.type)}`}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground leading-snug">
                        {event.label}
                      </p>
                      {event.detail && (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {event.detail}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {formatRelativeTime(event.at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
