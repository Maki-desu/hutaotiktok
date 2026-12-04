import { useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff, ZoomIn } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resolveSuggestionImageUrl } from "@/lib/suggestions";

interface ReportImageGalleryProps {
  imageUrls: string[];
  compact?: boolean;
}

export function ReportImageGallery({ imageUrls, compact = false }: ReportImageGalleryProps) {
  const safeUrls = imageUrls
    .map((url) => resolveSuggestionImageUrl(url))
    .filter((url): url is string => Boolean(url));

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [brokenIndices, setBrokenIndices] = useState<Record<number, boolean>>({});

  if (safeUrls.length === 0) return null;

  const activeUrl = activeIndex !== null ? safeUrls[activeIndex] ?? null : null;

  return (
    <>
      <div
        data-testid="report-image-gallery"
        className={`grid gap-2 ${
          safeUrls.length === 1
            ? "grid-cols-1 max-w-xs"
            : safeUrls.length === 2
              ? "grid-cols-2 max-w-md"
              : "grid-cols-3 max-w-lg"
        }`}
      >
        {safeUrls.map((src, idx) => {
          const isBroken = Boolean(brokenIndices[idx]);
          return (
            <button
              key={`${src}-${idx}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`View attached screenshot ${idx + 1} of ${safeUrls.length}`}
              className={`group relative overflow-hidden rounded-xl border border-border/80 bg-muted/30 text-left transition-transform duration-150 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${
                compact ? "aspect-[16/10]" : "aspect-[4/3]"
              }`}
            >
              {isBroken ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center text-muted-foreground">
                  <ImageOff className="h-4 w-4 opacity-70" />
                  <span className="text-[10px] font-medium">Image unavailable</span>
                </div>
              ) : (
                <>
                  <img
                    src={src}
                    alt={`Attached screenshot ${idx + 1}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setBrokenIndices((prev) => ({ ...prev, [idx]: true }))}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-150 group-hover:bg-black/35">
                    <ZoomIn className="h-4 w-4 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <Dialog open={activeIndex !== null} onOpenChange={(open) => !open && setActiveIndex(null)}>
        <DialogContent className="max-w-3xl border-border/80 bg-card/95 p-3 sm:p-4 backdrop-blur-xl">
          <DialogHeader className="flex flex-row items-center justify-between pr-8">
            <DialogTitle className="text-sm font-semibold text-foreground">
              Screenshot {activeIndex !== null ? activeIndex + 1 : 1} of {safeUrls.length}
            </DialogTitle>
          </DialogHeader>

          {activeUrl && (
            <div className="relative flex min-h-[240px] max-h-[75vh] items-center justify-center overflow-hidden rounded-xl bg-black/50">
              <img
                src={activeUrl}
                alt={`Full screenshot ${(activeIndex ?? 0) + 1}`}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] w-auto max-w-full object-contain"
              />

              {safeUrls.length > 1 && activeIndex !== null && (
                <>
                  <button
                    type="button"
                    aria-label="Previous screenshot"
                    onClick={() =>
                      setActiveIndex((prev) =>
                        prev === null ? 0 : (prev - 1 + safeUrls.length) % safeUrls.length,
                      )
                    }
                    className="absolute left-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white transition-colors hover:bg-black/85"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next screenshot"
                    onClick={() =>
                      setActiveIndex((prev) => (prev === null ? 0 : (prev + 1) % safeUrls.length))
                    }
                    className="absolute right-2.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white transition-colors hover:bg-black/85"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
