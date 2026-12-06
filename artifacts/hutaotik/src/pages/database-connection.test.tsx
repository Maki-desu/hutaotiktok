import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DatabaseConnectionPage from "./database-connection";

describe("DatabaseConnectionPage SSR", () => {
  it("renders the permanent TaoUsers announcement, Discord invite link, and expanded database panel", () => {
    const html = renderToStaticMarkup(<DatabaseConnectionPage />);

    expect(html).toContain("Database Connection");
    expect(html).toContain("database-permanent-announcement");
    expect(html).toContain("Important Notice for TaoUsers");
    expect(html).toContain("Pinned Announcement");
    expect(html).toContain("expiration date");
    expect(html).toContain("https://discord.gg/wu6ndP3Qgf");
    expect(html).toContain("Join Discord for New Database Link");
    expect(html).toContain("Do not change if everything works:");
    expect(html).toContain("database-settings-disclosure");
    expect(html).toContain('data-open="true"');
    expect(html).toContain('aria-expanded="true"');
  });
});
