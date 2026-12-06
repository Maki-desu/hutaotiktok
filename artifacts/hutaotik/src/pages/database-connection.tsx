import { AlertTriangle, Database, Megaphone, ExternalLink } from "lucide-react";
import { SiDiscord } from "react-icons/si";
import { DatabaseSettingsPanel } from "@/components/database-settings-panel";

const DISCORD_INVITE_URL = "https://discord.gg/wu6ndP3Qgf";

export default function DatabaseConnectionPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold font-syne">
          <Database className="h-5 w-5 text-primary" />
          Database Connection
        </h1>
        <p className="text-xs text-muted-foreground">
          Backup &amp; recovery endpoint settings
        </p>
      </header>

      {/* Permanent TaoUsers Announcement */}
      <section
        aria-label="Permanent announcement for TaoUsers"
        data-testid="database-permanent-announcement"
        className="animate-card-bounce-in relative overflow-hidden rounded-2xl border border-amber-500/40 bg-card px-4 py-4 shadow-sm"
        style={{ animationDelay: "40ms" }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-amber-500/12 via-transparent to-primary/8"
        />
        <div className="relative space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
                <Megaphone className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-foreground leading-tight">
                  Important Notice for TaoUsers
                </h2>
                <p className="text-[11px] font-medium text-amber-400/90">
                  Pinned Announcement
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2 text-xs leading-relaxed text-foreground/90">
            <p>
              Hey TaoUsers — if every fetching service suddenly stops working, it
              likely means the current database has reached its expiration date.
              This section was added so you can easily connect HutaoTik to a new
              database whenever that happens. Join our Discord server to grab the
              latest working database link.
            </p>
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-foreground">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <p>
                <strong className="font-semibold text-amber-300">
                  Do not change if everything works:
                </strong>{" "}
                If fetching is still working normally, there is no need to switch
                your database — changing it unnecessarily may break the app.
              </p>
            </div>
          </div>

          <div className="pt-0.5">
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="database-announcement-discord-link"
              className="interactive-element inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-indigo-400/45 bg-indigo-500/15 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-indigo-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
            >
              <SiDiscord className="h-4 w-4 shrink-0 text-indigo-300" />
              Join Discord for New Database Link
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" />
            </a>
          </div>
        </div>
      </section>

      {/* Transferred Database Connection controls */}
      <DatabaseSettingsPanel defaultOpen />
    </div>
  );
}
