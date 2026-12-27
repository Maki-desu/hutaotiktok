import { useState, type FormEvent } from "react";
import { ArrowRight, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  saveUserProfile,
  syncUserProfileToServer,
  validateTaotikUsername,
  type TaotikUserProfile,
} from "@/lib/user-profile";
import { resolveEffectiveCompanionBranding } from "@/lib/companion-branding";
import { loadCompanionCharacter } from "@/lib/companion-character";
import logoFallback from "@assets/b52ef5e5af44af36517e4b1568bff58a_1780063742037.jpg";

export function UsernameGate({
  onComplete,
}: {
  onComplete: (profile: TaotikUserProfile) => void;
}) {
  const [usernameInput, setUsernameInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const companionId = loadCompanionCharacter();
  const branding = resolveEffectiveCompanionBranding(companionId);
  const logoSrc = branding.iconSrc || logoFallback;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateTaotikUsername(usernameInput);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const profile = saveUserProfile(check.normalized);
      void syncUserProfileToServer(profile);
      onComplete(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save username.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="taotik-username-gate"
      className="fixed inset-0 z-[120] flex min-h-[100dvh] items-center justify-center bg-background p-4"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.14),transparent_58%)]" />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-sm space-y-5 rounded-3xl border border-border bg-card/95 p-6 shadow-2xl backdrop-blur-xl"
      >
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="relative h-16 w-16 overflow-hidden rounded-2xl border-2 border-primary/45 shadow-lg">
            <img
              src={logoSrc}
              alt="Taotik"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="space-y-1">
            <h1 className="font-syne text-2xl font-bold tracking-tight text-foreground">
              Welcome to Taotik
            </h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Pick a username to start using Taotik. Your username is required before entering the app.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="taotik-username-input"
            className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
          >
            <UserCheck className="h-3.5 w-3.5 text-primary" />
            <span>Username</span>
          </label>
          <Input
            id="taotik-username-input"
            data-testid="taotik-username-input"
            autoFocus
            autoComplete="username"
            maxLength={24}
            value={usernameInput}
            onChange={(e) => {
              setUsernameInput(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. makisensei"
            className="h-11 rounded-xl border-border bg-background text-sm"
          />
          {error ? (
            <p
              role="alert"
              data-testid="taotik-username-error"
              className="text-xs font-medium text-destructive"
            >
              {error}
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              2–24 characters · letters, numbers, dots, underscores, or hyphens.
            </p>
          )}
        </div>

        <Button
          type="submit"
          data-testid="taotik-username-submit"
          disabled={submitting || !usernameInput.trim()}
          className="h-11 w-full gap-2 rounded-xl bg-primary text-xs font-extrabold text-primary-foreground hover:bg-primary/90 cursor-pointer"
        >
          <span>Continue to Taotik</span>
          <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
