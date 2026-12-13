import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, Loader2, Vote } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  calculateOptionPercent,
  castLobbyPollVote,
  fetchActiveLobbyPolls,
  type LobbyPoll,
} from "@/lib/polls";
import { formatCountdownLabel } from "@/lib/event-banner";
import { apiUrl } from "@/lib/api-url";
import { useToast } from "@/hooks/use-toast";

function resolvePollImageUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("/api/")) return apiUrl(url);
  return url;
}

export function LobbyPollWidget() {
  const { toast } = useToast();
  const [polls, setPolls] = useState<LobbyPoll[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const [votingOptionId, setVotingOptionId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadPolls = useCallback(async () => {
    try {
      const active = await fetchActiveLobbyPolls();
      setPolls(active);
      setSelectedIndex((prev) => (prev < active.length ? prev : 0));
    } catch {
      /* ignore transient network errors */
    }
  }, []);

  useEffect(() => {
    void loadPolls();
    const interval = window.setInterval(() => void loadPolls(), 60_000);
    const onFocus = () => void loadPolls();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadPolls]);

  useEffect(() => {
    if (!polls.some((p) => p.endsAt)) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [polls]);

  if (polls.length === 0) return null;

  const activePoll = polls[selectedIndex] ?? polls[0];
  const hasVoted = Boolean(activePoll.userVoteOptionId);
  const remainingMs = activePoll.endsAt ? Date.parse(activePoll.endsAt) - nowMs : null;

  const handleVote = async (optionId: string) => {
    if (votingOptionId) return;
    if (hasVoted && !activePoll.allowVoteChange) {
      toast({ title: "Vote already recorded", description: "This poll allows one vote per person." });
      return;
    }
    setVotingOptionId(optionId);
    try {
      const updated = await castLobbyPollVote(activePoll.id, optionId);
      setPolls((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      toast({
        title: hasVoted ? "Vote updated!" : "Vote counted!",
        description: "Thanks for voting in the Lobby poll.",
      });
    } catch (err) {
      toast({
        title: "Could not cast vote",
        description: err instanceof Error ? err.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setVotingOptionId(null);
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid="lobby-poll-trigger"
        onClick={() => setOpen(true)}
        className="w-full animate-card-bounce-in group flex items-center justify-between gap-2.5 rounded-xl border border-border/80 bg-card/95 px-3 py-2 min-h-[44px] text-left hover:border-primary/50 hover:bg-card transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Vote className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-semibold text-primary whitespace-nowrap shrink-0">
            Poll{polls.length > 1 ? ` · ${polls.length}` : ""}
          </span>
          <span className="text-muted-foreground/45 text-xs select-none" aria-hidden="true">
            ·
          </span>
          <span className="text-xs font-medium text-foreground truncate">
            {activePoll.title}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {remainingMs !== null && remainingMs > 0 && (
            <span className="hidden sm:inline text-[11px] font-mono text-muted-foreground tabular-nums whitespace-nowrap">
              {formatCountdownLabel(remainingMs)}
            </span>
          )}
          <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary whitespace-nowrap">
            <span>{hasVoted ? "Results" : "Vote"}</span>
            <ChevronRight
              className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </span>
        </div>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-testid="lobby-poll-dialog"
          className="w-[calc(100%-2rem)] max-w-sm sm:max-w-md max-h-[82vh] overflow-y-auto rounded-2xl border-border/80 bg-card p-4 gap-3"
        >
          <DialogHeader className="space-y-1 text-left">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
              <span className="font-semibold text-primary">Live Poll</span>
              {remainingMs !== null && remainingMs > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatCountdownLabel(remainingMs)} left</span>
                </>
              )}
            </div>
            <DialogTitle className="text-sm sm:text-[15px] font-bold text-foreground leading-snug pr-6">
              {activePoll.title}
            </DialogTitle>
            {activePoll.description && (
              <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
                {activePoll.description}
              </DialogDescription>
            )}
          </DialogHeader>

          {polls.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {polls.map((poll, idx) => (
                <button
                  key={poll.id}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={`whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    idx === selectedIndex
                      ? "border-primary/60 bg-primary/12 text-primary"
                      : "border-border/80 bg-secondary/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {poll.title.slice(0, 26)}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            {activePoll.options.map((opt) => {
              const pct = calculateOptionPercent(opt.votes, activePoll.totalVotes);
              const isUserChoice = activePoll.userVoteOptionId === opt.id;
              const isBusy = votingOptionId === opt.id;
              const imgSrc = resolvePollImageUrl(opt.imageUrl);
              const canClick = !votingOptionId && (!hasVoted || activePoll.allowVoteChange);

              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`poll-option-${opt.id}`}
                  disabled={!canClick}
                  onClick={() => void handleVote(opt.id)}
                  className={`relative w-full min-h-[44px] overflow-hidden rounded-xl border px-3 py-2 text-left transition-colors ${
                    isUserChoice
                      ? "border-primary/70 bg-primary/10"
                      : "border-border/80 bg-secondary/30 hover:border-primary/45"
                  } ${canClick ? "cursor-pointer" : "cursor-default"}`}
                >
                  {(hasVoted || activePoll.totalVotes > 0) && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-300 ${
                        isUserChoice ? "bg-primary/16" : "bg-muted/45"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  )}

                  <div className="relative flex items-center gap-2.5">
                    {imgSrc && (
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-border/70 bg-background/80">
                        <img
                          src={imgSrc}
                          alt={opt.label}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                          onError={(e) => {
                            const parent = e.currentTarget.parentElement;
                            if (parent) parent.style.display = "none";
                          }}
                        />
                      </div>
                    )}

                    <span className="min-w-0 flex-1 text-xs sm:text-[13px] font-semibold text-foreground leading-snug break-words">
                      {opt.label}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                      ) : isUserChoice ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-primary" aria-label="Your vote" />
                      ) : null}
                      <span className="text-xs font-semibold text-foreground">{pct}%</span>
                      <span className="text-[11px] text-muted-foreground">({opt.votes})</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-border/60 text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              {activePoll.totalVotes} vote{activePoll.totalVotes === 1 ? "" : "s"}
              {activePoll.allowVoteChange ? " · Can change" : ""}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="lobby-poll-close"
              onClick={() => setOpen(false)}
              className="h-7 px-2.5 rounded-lg text-xs cursor-pointer"
            >
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
