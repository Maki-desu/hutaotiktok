import { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckCircle2, Clock, Loader2, Sparkles, Vote } from "lucide-react";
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
        className="w-full animate-card-bounce-in group flex items-center justify-between gap-3 rounded-2xl border border-primary/45 bg-gradient-to-r from-primary/15 via-card to-primary/10 px-4 py-3 text-left shadow-sm hover:border-primary hover:shadow-md transition-all cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm shadow-primary/30">
            <Vote className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md bg-primary/20 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
                <Sparkles className="w-2.5 h-2.5" />
                Live Poll{polls.length > 1 ? ` (${polls.length})` : ""}
              </span>
              {remainingMs !== null && remainingMs > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-muted-foreground tabular-nums">
                  <Clock className="w-2.5 h-2.5" />
                  {formatCountdownLabel(remainingMs)} left
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm font-bold text-foreground truncate">{activePoll.title}</p>
            <p className="text-[11px] text-muted-foreground truncate">
              {hasVoted
                ? `You voted · ${activePoll.totalVotes} total vote${activePoll.totalVotes === 1 ? "" : "s"} — tap to view results`
                : `${activePoll.options.length} choices · Tap to cast your vote now`}
            </p>
          </div>
        </div>

        <span className="shrink-0 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground group-hover:bg-primary/90 transition-colors">
          {hasVoted ? "Results" : "Vote"}
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-testid="lobby-poll-dialog"
          className="max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border-border bg-card p-5"
        >
          <DialogHeader className="space-y-1.5 text-left">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-primary/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
                <BarChart3 className="w-3 h-3" />
                Lobby Community Poll
              </span>
              {remainingMs !== null && remainingMs > 0 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground tabular-nums">
                  <Clock className="w-3 h-3 text-primary" />
                  Ends in {formatCountdownLabel(remainingMs)}
                </span>
              )}
            </div>
            <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
              {activePoll.title}
            </DialogTitle>
            {activePoll.description && (
              <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
                {activePoll.description}
              </DialogDescription>
            )}
          </DialogHeader>

          {polls.length > 1 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {polls.map((poll, idx) => (
                <button
                  key={poll.id}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer transition-colors ${
                    idx === selectedIndex
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {poll.title.slice(0, 28)}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-2.5 pt-2">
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
                  className={`relative w-full overflow-hidden rounded-xl border p-3 text-left transition-all ${
                    isUserChoice
                      ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                      : "border-border/85 bg-secondary/35 hover:border-primary/50"
                  } ${canClick ? "cursor-pointer" : "cursor-default"}`}
                >
                  {/* Animated progress fill */}
                  {(hasVoted || activePoll.totalVotes > 0) && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-500 ${
                        isUserChoice ? "bg-primary/18" : "bg-primary/8"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  )}

                  <div className="relative flex items-center gap-3">
                    {imgSrc && (
                      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-border/80 bg-background/80">
                        <img
                          src={imgSrc}
                          alt={opt.label}
                          className="h-full w-full object-cover"
                          onError={(e) => {
                            const parent = e.currentTarget.parentElement;
                            if (parent) parent.style.display = "none";
                          }}
                        />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-foreground leading-snug break-words">
                          {opt.label}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          ) : isUserChoice ? (
                            <CheckCircle2 className="w-4 h-4 text-primary" />
                          ) : null}
                          <span className="text-xs font-extrabold tabular-nums text-foreground">
                            {pct}%
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {opt.votes} vote{opt.votes === 1 ? "" : "s"}
                        </span>
                        {isUserChoice && (
                          <span className="font-semibold text-primary">Your vote</span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border/70 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {activePoll.totalVotes} total vote{activePoll.totalVotes === 1 ? "" : "s"}
              {activePoll.allowVoteChange ? " · You can change your vote" : ""}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="lobby-poll-close"
              onClick={() => setOpen(false)}
              className="h-8 rounded-lg text-xs cursor-pointer"
            >
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
