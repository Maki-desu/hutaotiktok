const THREADS_HOSTS = new Set([
  "threads.net",
  "www.threads.net",
  "threads.com",
  "www.threads.com",
]);

export function extractFirstHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  return (match?.[0] ?? trimmed).replace(/[),.;!?]+$/, "");
}

export function isThreadsUrl(input: string): boolean {
  try {
    const url = new URL(extractFirstHttpUrl(input));
    const hostname = url.hostname.toLowerCase();
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      THREADS_HOSTS.has(hostname) &&
      /\/(?:@[^/]+\/post\/|t\/|post\/)[A-Za-z0-9_-]+/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}
