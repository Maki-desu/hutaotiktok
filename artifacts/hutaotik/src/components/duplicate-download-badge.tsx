import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { onLocalHistoryChanged, type LocalHistoryRecord } from "@/lib/local-history";
import { findDuplicateDownloadInHistory } from "@/lib/downloader-enhancements";

function formatAgo(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "earlier";
  return formatDistanceToNow(parsed, { addSuffix: true });
}

export function DuplicateDownloadBadge({ url }: { url: string }) {
  const [match, setMatch] = useState<LocalHistoryRecord | null>(() =>
    findDuplicateDownloadInHistory(url),
  );

  useEffect(() => {
    setMatch(findDuplicateDownloadInHistory(url));
    const unsub = onLocalHistoryChanged(() => {
      setMatch(findDuplicateDownloadInHistory(url));
    });
    return unsub;
  }, [url]);

  if (!match) return null;

  return (
    <div
      data-testid="duplicate-download-warning"
      role="status"
      className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
    >
      <History className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <p className="leading-snug min-w-0 truncate">
        <span className="font-semibold text-amber-300">Already downloaded</span>{" "}
        <span className="text-amber-100/85">
          ({match.quality} · {formatAgo(match.downloadedAt)}) — you can still download again.
        </span>
      </p>
    </div>
  );
}
