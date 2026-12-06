const REDDIT_HOSTS = new Set([
  "reddit.com",
  "www.reddit.com",
  "old.reddit.com",
  "new.reddit.com",
  "m.reddit.com",
  "np.reddit.com",
  "redd.it",
  "v.redd.it",
  "i.redd.it",
]);

export function extractFirstHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  return (match?.[0] ?? trimmed).replace(/[),.;!?]+$/, "");
}

export function isRedditUrl(input: string): boolean {
  try {
    const url = new URL(extractFirstHttpUrl(input));
    const hostname = url.hostname.toLowerCase();
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      REDDIT_HOSTS.has(hostname) &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}
