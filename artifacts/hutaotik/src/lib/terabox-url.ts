const TERABOX_HOSTS = new Set([
  "terabox.com",
  "www.terabox.com",
  "1024terabox.com",
  "www.1024terabox.com",
  "teraboxapp.com",
  "www.teraboxapp.com",
  "1024tera.com",
  "www.1024tera.com",
  "teraboxlink.com",
  "www.teraboxlink.com",
  "terasharelink.com",
  "www.terasharelink.com",
  "terabox.app",
  "www.terabox.app",
  "dm.terabox.app",
  "dm.terabox.com",
  "dm.1024tera.com",
  "1024tera.co",
  "www.1024tera.co",
  "terabox.cc",
  "www.terabox.cc",
  "terasharefile.com",
  "www.terasharefile.com",
  "terafileshare.com",
  "www.terafileshare.com",
  "freeterabox.com",
  "www.freeterabox.com",
  "4funbox.com",
  "www.4funbox.com",
  "4funbox.co",
  "www.4funbox.co",
  "mirrobox.com",
  "www.mirrobox.com",
  "nephobox.com",
  "www.nephobox.com",
  "momerybox.com",
  "www.momerybox.com",
  "tibibox.com",
  "www.tibibox.com",
  "terabox.fun",
  "www.terabox.fun",
  "teraboxshare.com",
  "www.teraboxshare.com",
]);

export function extractFirstHttpUrl(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
  return (match?.[0] ?? trimmed).replace(/[),.;!?]+$/, "");
}

export function isTeraboxUrl(input: string): boolean {
  try {
    const url = new URL(extractFirstHttpUrl(input));
    const hostname = url.hostname.toLowerCase();
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !TERABOX_HOSTS.has(hostname)) {
      return false;
    }
    const querySurl = url.searchParams.get("surl");
    if (querySurl && /^[A-Za-z0-9_-]{4,64}$/.test(querySurl)) {
      return true;
    }
    return /\/(?:s|sharing\/link|wap\/share\/filelist)\/[A-Za-z0-9_-]{4,64}/i.test(url.pathname);
  } catch {
    return false;
  }
}
