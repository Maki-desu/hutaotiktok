import { useCallback, useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  PlugZap,
  Redo2,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Undo2,
  Unplug,
} from "lucide-react";
import { SettingsAccordion } from "@/components/settings-accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  clearDatabaseAuthToken,
  fetchDatabaseStatus,
  maskDatabaseLinkPreview,
  migrateAndSwitchDatabaseLink,
  redoDatabaseChange,
  removeDatabaseLink,
  restorePreviousDatabase,
  setupDatabaseAdminPasscode,
  testDatabaseLink,
  unlockDatabaseAdmin,
  validateDatabaseLinkInput,
  type DatabaseMigrationReport,
  type DatabaseStatusResponse,
  type RenderEnvSyncResult,
} from "@/lib/database-connection";

import { triggerCloudBroadcastSync } from "@/lib/cloud-broadcasts";
import {
  evaluateStatusResponseActive,
  reportDatabaseHealth,
} from "@/lib/database-health-alert";

export function DatabaseSettingsPanel({
  defaultOpen = false,
  adminMode = import.meta.env.VITE_APP_MODE === "admin",
}: {
  defaultOpen?: boolean;
  adminMode?: boolean;
} = {}) {
  const { toast } = useToast();
  const queryClient = useContext(QueryClientContext);
  const [status, setStatus] = useState<DatabaseStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Admin passcode gate (bearer token stays in JS memory only)
  const [passcodeInput, setPasscodeInput] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Connection form state
  const [dbUrlInput, setDbUrlInput] = useState("");
  const [showDbUrl, setShowDbUrl] = useState(false);
  const [migrateData, setMigrateData] = useState(true);
  const [testingLink, setTestingLink] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [lastMigrationResult, setLastMigrationResult] = useState<{
    migration: DatabaseMigrationReport;
    renderSync: RenderEnvSyncResult;
    targetLabel: string;
    connectedUsersCount: number;
  } | null>(null);

  // Confirmation dialogs & mutation loading states
  const [confirmAction, setConfirmAction] = useState<"connect" | "remove" | null>(
    null,
  );
  const [mutating, setMutating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const refreshStatus = useCallback(async (fresh = false) => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const next = await fetchDatabaseStatus({ fresh });
      setStatus(next);
      const evaluated = evaluateStatusResponseActive(next);
      reportDatabaseHealth({
        active: evaluated.active,
        reason: evaluated.reason,
        notify: false,
      });
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Could not check database status.",
      );
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus(false);
  }, [refreshStatus]);

  const handleAuthSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setAuthError("Enter an admin passcode.");
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (status?.authMode === "unclaimed") {
        if (trimmed.length < 6) {
          setAuthError("Use at least 6 characters for your admin passcode.");
          setAuthBusy(false);
          return;
        }
        await setupDatabaseAdminPasscode(trimmed);
        toast({
          title: "Database controls protected",
          description: "Admin passcode set and database controls unlocked.",
        });
      } else {
        await unlockDatabaseAdmin(trimmed);
        toast({
          title: "Database controls unlocked",
          description: "You can now test, switch, or restore the database link.",
        });
      }
      setPasscodeInput("");
      await refreshStatus();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication failed.",
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLock = () => {
    clearDatabaseAuthToken();
    setDbUrlInput("");
    setTestResult(null);
    setActionError(null);
    void refreshStatus();
  };

  const handleTestLink = async () => {
    const clientError = validateDatabaseLinkInput(dbUrlInput);
    if (clientError) {
      setTestResult({ ok: false, message: clientError });
      return;
    }
    setTestingLink(true);
    setTestResult(null);
    setActionError(null);
    try {
      const res = await testDatabaseLink(dbUrlInput);
      setTestResult({
        ok: true,
        message: `Connected to ${res.host}/${res.databaseName} in ${res.latencyMs}ms.`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message:
          err instanceof Error ? err.message : "Could not reach that database.",
      });
    } finally {
      setTestingLink(false);
    }
  };

  const handleRequestConnect = () => {
    const clientError = validateDatabaseLinkInput(dbUrlInput);
    if (clientError) {
      setActionError(clientError);
      return;
    }
    setActionError(null);
    setConfirmAction("connect");
  };

  const refreshAppAfterDbChange = useCallback(() => {
    void queryClient?.invalidateQueries();
    triggerCloudBroadcastSync();
  }, [queryClient]);

  const handleConfirmConnect = async () => {
    setMutating(true);
    setActionError(null);
    const shouldCopyData = migrateData && Boolean(status?.mode === "connected" && status?.dbReachable !== false);
    try {
      const response = await migrateAndSwitchDatabaseLink(dbUrlInput, {
        migrateData: shouldCopyData,
        syncToRender: true,
      });
      const next = response.status;
      setStatus(next);
      const evaluated = evaluateStatusResponseActive(next);
      reportDatabaseHealth({
        active: evaluated.active,
        reason: evaluated.reason,
        notify: false,
      });
      const targetLabel = next.host
        ? `${next.host}/${next.databaseName ?? "postgres"}`
        : "new PostgreSQL database";
      setLastMigrationResult({
        migration: response.migration,
        renderSync: response.renderSync,
        targetLabel,
        connectedUsersCount: response.connectedUsersCount ?? next.connectedUsersCount ?? 0,
      });
      setDbUrlInput("");
      setTestResult(null);
      setConfirmAction(null);
      refreshAppAfterDbChange();

      const copiedDetail =
        response.migration.status === "migrated"
          ? `Copied ${response.migration.totalRowsCopied.toLocaleString()} records across ${response.migration.tablesMigrated} tables and switched all users to ${targetLabel}.`
          : `All users are now switched to ${targetLabel} with initialized tables.`;
      toast({
        title:
          response.migration.status === "migrated"
            ? "Data migrated & all users switched"
            : "All users switched to new database",
        description: copiedDetail,
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to switch database.",
      );
      setConfirmAction(null);
    } finally {
      setMutating(false);
    }
  };

  const handleConfirmRemove = async () => {
    setMutating(true);
    setActionError(null);
    try {
      const next = await removeDatabaseLink();
      setStatus(next);
      reportDatabaseHealth({ active: false, reason: "removed", notify: false });
      setTestResult(null);
      setConfirmAction(null);
      refreshAppAfterDbChange();
      toast({
        title: "Database connection removed",
        description:
          "Switched to temporary fallback storage. Click Restore Previous DB if this was accidental.",
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to remove database.",
      );
      setConfirmAction(null);
    } finally {
      setMutating(false);
    }
  };

  const handleRestorePrevious = async () => {
    setMutating(true);
    setActionError(null);
    try {
      const next = await restorePreviousDatabase();
      setStatus(next);
      const evaluated = evaluateStatusResponseActive(next);
      reportDatabaseHealth({
        active: evaluated.active,
        reason: evaluated.reason,
        notify: false,
      });
      setTestResult(null);
      refreshAppAfterDbChange();
      toast({
        title: "Previous database restored",
        description: next.maskedUrl
          ? `Reconnected to ${next.host}/${next.databaseName}.`
          : "Restored your previous session data.",
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not restore previous database.",
      );
    } finally {
      setMutating(false);
    }
  };

  const handleRedoChange = async () => {
    setMutating(true);
    setActionError(null);
    try {
      const next = await redoDatabaseChange();
      setStatus(next);
      const evaluated = evaluateStatusResponseActive(next);
      reportDatabaseHealth({
        active: evaluated.active,
        reason: evaluated.reason,
        notify: false,
      });
      setTestResult(null);
      refreshAppAfterDbChange();
      toast({
        title: "Change re-applied",
        description:
          next.mode === "removed"
            ? "Database connection detached again."
            : `Reconnected to ${next.host ?? "database"}.`,
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not re-apply database change.",
      );
    } finally {
      setMutating(false);
    }
  };

  const isDbUnreachable = Boolean(
    status && status.mode === "connected" && status.dbReachable === false,
  );
  const canCopyFromCurrentDb = Boolean(
    status && status.mode === "connected" && status.dbReachable !== false,
  );
  const willMigrateData = migrateData && canCopyFromCurrentDb;
  const summaryBadge = !status
    ? "Checking…"
    : isDbUnreachable
      ? "Inactive"
      : status.mode === "connected"
        ? "Connected"
        : status.mode === "removed"
          ? "Removed"
          : "Fallback";

  const maskedPendingPreview = dbUrlInput.trim()
    ? maskDatabaseLinkPreview(dbUrlInput)
    : null;

  return (
    <>
      <SettingsAccordion
        defaultOpen={defaultOpen}
        testId="database-settings-disclosure"
        title="Database Connection"
        icon={<Database className="h-4 w-4" />}
        iconMotion="slide"
        animationDelay="120ms"
        summary={
          <span
            data-testid="db-status-summary"
            className={`text-xs font-medium ${
              isDbUnreachable
                ? "text-amber-400"
                : status?.mode === "connected"
                  ? "text-emerald-400"
                  : status?.mode === "removed"
                    ? "text-amber-400"
                    : "text-muted-foreground"
            }`}
          >
            {summaryBadge}
          </span>
        }
      >
        <div className="space-y-3 pb-4 pt-1">
          {/* Current Status Card */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isDbUnreachable
                      ? "bg-amber-400"
                      : status?.mode === "connected"
                        ? "bg-emerald-400"
                        : status?.mode === "removed"
                          ? "bg-amber-400"
                          : "bg-muted-foreground/70"
                  }`}
                />
                <p className="text-xs font-semibold text-foreground">
                  {isDbUnreachable
                    ? "Database Inactive / Unreachable"
                    : status?.mode === "connected"
                      ? "Connected to PostgreSQL"
                      : status?.mode === "removed"
                        ? "Database Removed (Temporary Fallback)"
                        : "Temporary In-Memory Fallback"}
                </p>
              </div>
              {status?.maskedUrl ? (
                <p
                  data-testid="db-masked-url"
                  className="truncate font-mono text-[11px] text-muted-foreground"
                >
                  {status.maskedUrl}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  {status?.mode === "removed"
                    ? "No external database is connected. Paste a new PostgreSQL link or restore your previous DB below."
                    : "No external PostgreSQL link active. Paste one below to connect."}
                </p>
              )}
              {isDbUnreachable && status?.dbErrorSummary && (
                <p className="text-[11px] text-amber-400/90 leading-snug pt-0.5">
                  {status.dbErrorSummary}
                </p>
              )}
              {status && (
                <p
                  data-testid="db-persistence-meta"
                  className="pt-1 text-[11px] text-muted-foreground tabular-nums"
                >
                  {status.renderPersistenceConfigured
                    ? "Render Auto-Save: Active"
                    : "Render Auto-Save: Off (add RENDER_API_KEY in Render)"}
                  {typeof status.connectedUsersCount === "number" && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {status.connectedUsersCount} live{" "}
                        {status.connectedUsersCount === 1 ? "user" : "users"}
                      </span>
                    </>
                  )}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void refreshStatus(true)}
              disabled={loadingStatus || mutating}
              aria-label="Refresh database status"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loadingStatus ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          {lastMigrationResult && (
            <div
              role="status"
              data-testid="db-migration-summary"
              className="space-y-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    {lastMigrationResult.migration.status === "migrated"
                      ? "Migration complete · All users transferred"
                      : "All users switched to new database"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLastMigrationResult(null)}
                  className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-foreground/90 tabular-nums">
                {lastMigrationResult.migration.status === "migrated" ? (
                  <>
                    Copied{" "}
                    <strong>
                      {lastMigrationResult.migration.totalRowsCopied.toLocaleString()}
                    </strong>{" "}
                    rows across{" "}
                    <strong>{lastMigrationResult.migration.tablesMigrated}</strong>{" "}
                    tables in {lastMigrationResult.migration.durationMs}ms to{" "}
                    <span className="font-mono">{lastMigrationResult.targetLabel}</span>.
                  </>
                ) : (
                  <>
                    Active database is now{" "}
                    <span className="font-mono">{lastMigrationResult.targetLabel}</span>.
                    {lastMigrationResult.migration.warning
                      ? ` ${lastMigrationResult.migration.warning}`
                      : ""}
                  </>
                )}
              </p>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Cloud className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span>{lastMigrationResult.renderSync.message}</span>
              </p>
            </div>
          )}

          {statusError && (
            <p role="alert" className="text-xs text-destructive">
              {statusError}
            </p>
          )}

          {/* Undo / Restore Banner if DB was accidentally removed or switched */}
          {status && (status.canUndo || status.canRedo) && (
            <div
              data-testid="db-recovery-banner"
              className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    {status.canUndo
                      ? status.mode === "removed"
                        ? "Accidentally removed your database?"
                        : "Changed database by mistake?"
                      : "Previous database restored"}
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {status.canUndo
                      ? status.previousSummary?.maskedUrl
                        ? `Previous connection saved: ${status.previousSummary.maskedUrl}`
                        : "Your previous database state is still saved in memory. Restore it right now to bring your data back."
                      : "You can re-apply the undone database change if you meant to keep it."}
                  </p>
                </div>
              </div>

              {status.authorized && (
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {status.canUndo && (
                    <button
                      type="button"
                      data-testid="db-restore-previous-btn"
                      disabled={mutating}
                      onClick={() => void handleRestorePrevious()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-black transition-colors hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                    >
                      {mutating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Undo2 className="h-3.5 w-3.5" />
                      )}
                      Restore Previous DB
                    </button>
                  )}
                  {status.canRedo && (
                    <button
                      type="button"
                      data-testid="db-redo-btn"
                      disabled={mutating}
                      onClick={() => void handleRedoChange()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/50 disabled:opacity-50 cursor-pointer"
                    >
                      {mutating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Redo2 className="h-3.5 w-3.5" />
                      )}
                      Re-apply Change (Redo)
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Admin Auth Gate, Loading/Unreachable State, or Active Controls */}
          {!status ? (
            <div
              data-testid="db-status-unavailable"
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 p-3"
            >
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {loadingStatus ? (
                  <>
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
                    <span>Checking database server status…</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    <span>
                      Database controls are unavailable until the API server responds.
                    </span>
                  </>
                )}
              </div>
              {!loadingStatus && (
                <button
                  type="button"
                  data-testid="db-retry-status-btn"
                  onClick={() => void refreshStatus()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:border-primary/50 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              )}
            </div>
          ) : !status.authorized ? (
            <form
              onSubmit={(e) => void handleAuthSubmit(e)}
              className="space-y-2.5 rounded-xl border border-border bg-background/70 p-3"
            >
              <div className="flex items-start gap-2">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    {status.authMode === "unclaimed"
                      ? "Set Admin Passcode to Manage Database"
                      : "Unlock Database Controls"}
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {status.authMode === "unclaimed"
                      ? "Create a passcode (6+ characters) to protect connecting, switching, or removing your database."
                      : "Enter your admin passcode to paste a new database link, remove, or restore connections."}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="password"
                  data-testid="db-passcode-input"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder={
                    status.authMode === "unclaimed"
                      ? "Choose admin passcode (6+ chars)"
                      : "Enter admin passcode"
                  }
                  autoComplete="off"
                  className="h-9 flex-1 rounded-lg border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="submit"
                  data-testid="db-auth-submit-btn"
                  disabled={authBusy}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50 cursor-pointer"
                >
                  {authBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  {status.authMode === "unclaimed" ? "Set & Unlock" : "Unlock"}
                </button>
              </div>

              {authError && (
                <p role="alert" className="text-xs text-destructive">
                  {authError}
                </p>
              )}
            </form>
          ) : (
            <div className="space-y-3">
              {/* Fleet Switch / Data Preservation Callout */}
              <div
                role="note"
                data-testid="db-warning-callout"
                className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 ${
                  willMigrateData
                    ? "border-primary/35 bg-primary/8"
                    : "border-destructive/35 bg-destructive/8"
                }`}
              >
                {willMigrateData ? (
                  <ArrowRightLeft className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                )}
                <p className="text-[11px] leading-relaxed text-foreground/90">
                  {willMigrateData ? (
                    <>
                      <strong className="font-semibold text-foreground">
                        Zero-downtime transfer ready:
                      </strong>{" "}
                      Both databases can stay active while HutaoTik copies your
                      announcements, updates, suggestions, comments, settings,
                      and push device tokens to the new database, then transfers
                      all connected users at once.
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-destructive">
                        Fresh switch notice:
                      </strong>{" "}
                      Switching without copying data connects all users to the
                      new database immediately with fresh tables (existing data
                      on the old database will not be copied). You can still use{" "}
                      <strong className="font-semibold">
                        Restore Previous DB
                      </strong>{" "}
                      to undo right away.
                    </>
                  )}
                </p>
              </div>

              {/* Paste New DB Link */}
              <div className="space-y-2 rounded-xl border border-border bg-background/70 p-3">
                <label
                  htmlFor="hutaotik-db-link-input"
                  className="flex items-center justify-between text-xs font-medium text-foreground"
                >
                  <span className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5 text-primary" />
                    New PostgreSQL Database Link
                  </span>
                  <button
                    type="button"
                    onClick={handleLock}
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Lock className="h-3 w-3" />
                    Lock
                  </button>
                </label>

                <div className="relative flex items-center">
                  <input
                    id="hutaotik-db-link-input"
                    data-testid="db-url-input"
                    type={showDbUrl ? "text" : "password"}
                    value={dbUrlInput}
                    onChange={(e) => {
                      setDbUrlInput(e.target.value);
                      setTestResult(null);
                      setActionError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && dbUrlInput.trim() && !testingLink && !mutating) {
                        e.preventDefault();
                        handleRequestConnect();
                      }
                    }}
                    placeholder="postgresql://user:password@host:5432/database"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-10 w-full rounded-lg border border-border bg-card pl-3 pr-9 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDbUrl((v) => !v)}
                    aria-label={showDbUrl ? "Hide database link" : "Show database link"}
                    className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showDbUrl ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                <p className="text-[11px] text-muted-foreground">
                  Paste your cloud provider&apos;s{" "}
                  <span className="font-medium text-foreground/80">
                    External Database URL
                  </span>{" "}
                  (Render, Neon, Supabase, Railway, etc.). Credentials stay on
                  the server and are never stored on users&apos; devices.
                </p>

                {canCopyFromCurrentDb && (
                  <label
                    htmlFor="hutaotik-migrate-data-toggle"
                    className="flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-card/70 px-3 py-2.5"
                  >
                    <input
                      id="hutaotik-migrate-data-toggle"
                      data-testid="db-migrate-data-checkbox"
                      type="checkbox"
                      checked={migrateData}
                      onChange={(e) => setMigrateData(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer"
                    />
                    <span className="space-y-0.5 text-[11px] leading-snug">
                      <span className="block font-semibold text-foreground">
                        Copy all existing data before switching all users
                      </span>
                      <span className="block text-muted-foreground">
                        Recommended when both your old and new databases are active.
                        Copies updates, announcements, suggestions, comments, settings, and push devices.
                      </span>
                    </span>
                  </label>
                )}

                {testResult && (
                  <p
                    role={testResult.ok ? "status" : "alert"}
                    data-testid="db-test-result"
                    className={`flex items-center gap-1.5 text-xs ${
                      testResult.ok ? "text-emerald-400" : "text-destructive"
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{testResult.message}</span>
                  </p>
                )}

                {actionError && (
                  <p
                    role="alert"
                    data-testid="db-action-error"
                    className="text-xs text-destructive"
                  >
                    {actionError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="db-test-btn"
                    disabled={testingLink || mutating || !dbUrlInput.trim()}
                    onClick={() => void handleTestLink()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {testingLink ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5 text-primary" />
                    )}
                    Test Link
                  </button>

                  <button
                    type="button"
                    data-testid="db-connect-btn"
                    disabled={testingLink || mutating || !dbUrlInput.trim()}
                    onClick={handleRequestConnect}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    {willMigrateData ? (
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                    ) : (
                      <Database className="h-3.5 w-3.5" />
                    )}
                    {willMigrateData
                      ? "Migrate & Switch All Users"
                      : adminMode
                        ? "Switch All Users to New DB"
                        : "Connect New DB"}
                  </button>
                </div>
              </div>

              {/* Remove Active Database Button */}
              {status?.mode !== "removed" && (
                <button
                  type="button"
                  data-testid="db-remove-btn"
                  disabled={mutating}
                  onClick={() => {
                    setActionError(null);
                    setConfirmAction("remove");
                  }}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3 text-xs font-semibold text-destructive transition-colors hover:bg-destructive/20 disabled:opacity-50 cursor-pointer"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Remove / Disconnect Current Database
                </button>
              )}
            </div>
          )}
        </div>
      </SettingsAccordion>

      {/* Warning Confirmation Dialog for Switch or Remove */}
      <Dialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open && !mutating) setConfirmAction(null);
        }}
      >
        <DialogContent
          data-testid="db-warning-dialog"
          className={
            confirmAction === "connect" && willMigrateData
              ? "border-primary/40 bg-card"
              : "border-destructive/40 bg-card"
          }
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              {confirmAction === "connect" && willMigrateData ? (
                <ArrowRightLeft className="h-5 w-5 shrink-0 text-primary" />
              ) : (
                <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
              )}
              {confirmAction === "remove"
                ? "Remove Active Database?"
                : willMigrateData
                  ? "Migrate Data & Switch All Users?"
                  : "Switch All Users Without Copying Data?"}
            </DialogTitle>
            <DialogDescription className="pt-1 text-left text-xs leading-relaxed text-muted-foreground">
              {confirmAction === "remove" ? (
                <>
                  Removing the database connection will disconnect HutaoTik from
                  all data stored in the current database and switch to empty
                  temporary fallback storage.{" "}
                  <strong className="font-semibold text-foreground">
                    Users will lose access to live data
                  </strong>{" "}
                  until you reconnect.
                </>
              ) : willMigrateData ? (
                <>
                  HutaoTik will initialize all tables on the new database,{" "}
                  <strong className="font-semibold text-foreground">
                    copy all existing data from your current database
                  </strong>{" "}
                  (updates, announcements, suggestions, comments, settings, and
                  push devices), and then transfer every connected user over
                  automatically. Your old database will not be deleted or
                  modified.
                </>
              ) : (
                <>
                  Switching without migration will immediately transfer all
                  connected users to the new database with fresh tables.{" "}
                  <strong className="font-semibold text-foreground">
                    Existing records on the old database will not be copied
                  </strong>{" "}
                  unless you switch back or enable data copy.
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {confirmAction === "connect" && maskedPendingPreview && (
            <div className="space-y-2 rounded-xl border border-border bg-background/70 px-3 py-2.5">
              {status?.maskedUrl && (
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground">
                    From current database
                  </p>
                  <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                    {status.maskedUrl}
                  </p>
                </div>
              )}
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  To new database
                </p>
                <p className="mt-0.5 truncate font-mono text-xs text-foreground">
                  {maskedPendingPreview}
                </p>
              </div>
              <p className="border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                {status?.renderPersistenceConfigured
                  ? "Render Auto-Save is active — DATABASE_URL will also be updated permanently on Render."
                  : "Applies to all live users immediately. To also persist across Render restarts, add RENDER_API_KEY in Render Environment Variables."}
              </p>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-foreground/90">
            <Undo2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              <strong>Safe recovery included:</strong> If anything looks off
              after switching, tap <strong>Restore Previous DB</strong> right
              away to roll back immediately.
            </span>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              disabled={mutating}
              onClick={() => setConfirmAction(null)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid={
                confirmAction === "remove"
                  ? "db-confirm-remove-btn"
                  : "db-confirm-connect-btn"
              }
              disabled={mutating}
              onClick={() =>
                void (confirmAction === "remove"
                  ? handleConfirmRemove()
                  : handleConfirmConnect())
              }
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                confirmAction === "connect" && willMigrateData
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "bg-destructive text-destructive-foreground hover:bg-destructive/90"
              }`}
            >
              {mutating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : confirmAction === "remove" ? (
                <Trash2 className="h-3.5 w-3.5" />
              ) : willMigrateData ? (
                <ArrowRightLeft className="h-3.5 w-3.5" />
              ) : (
                <Database className="h-3.5 w-3.5" />
              )}
              {mutating
                ? willMigrateData && confirmAction === "connect"
                  ? "Migrating & Switching…"
                  : "Switching…"
                : confirmAction === "remove"
                  ? "Yes, Remove Database"
                  : willMigrateData
                    ? "Migrate & Switch All Users"
                    : "Yes, Switch All Users"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
