import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

export type SettingsIconMotion = "lift" | "tilt" | "spin" | "dial" | "slide" | "nod";

export interface SettingsAccordionProps {
  title: ReactNode;
  icon: ReactNode;
  summary?: ReactNode;
  iconMotion?: SettingsIconMotion;
  defaultOpen?: boolean;
  animationDelay?: string;
  testId?: string;
  children: ReactNode;
}

export function SettingsAccordion({
  title,
  icon,
  summary,
  iconMotion = "tilt",
  defaultOpen = false,
  animationDelay,
  testId,
  children,
}: SettingsAccordionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <div
      data-testid={testId}
      data-open={isOpen ? "true" : "false"}
      data-scroll-reveal=""
      className="settings-disclosure rounded-2xl border border-border bg-card px-4 shadow-sm transition-colors hover:border-primary/35"
      style={animationDelay ? { animationDelay } : undefined}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((prev) => !prev)}
        className="settings-accordion-trigger flex min-h-[54px] w-full cursor-pointer items-center justify-between gap-3 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl"
      >
        <span className="flex items-center gap-3 text-sm font-semibold text-card-foreground">
          <span
            aria-hidden="true"
            data-icon-motion={iconMotion}
            className="settings-accordion-icon inline-flex shrink-0 items-center justify-center text-primary"
          >
            {icon}
          </span>
          {title}
        </span>
        <span className="flex items-center gap-2">
          {summary}
          <ChevronDown
            aria-hidden="true"
            className="settings-accordion-chevron h-4 w-4 shrink-0 text-muted-foreground"
          />
        </span>
      </button>

      <div
        id={panelId}
        aria-hidden={!isOpen}
        className="settings-accordion-panel"
      >
        <div className="settings-accordion-panel-inner">
          <div className="settings-accordion-content">{children}</div>
        </div>
      </div>
    </div>
  );
}
