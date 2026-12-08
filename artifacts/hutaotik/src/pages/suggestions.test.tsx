import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Layout, USER_NAV_ITEMS } from "@/components/layout";
import type { SuggestionItem } from "@/lib/suggestions";
import Suggestions, { isBugReportContent } from "./suggestions";

function makeItem(overrides: Partial<SuggestionItem> = {}): SuggestionItem {
  return {
    id: 1,
    authorName: "Tester",
    content: "[Bug] Download button freezes on 404",
    imageUrls: [],
    status: "reviewing",
    upvotes: 3,
    hasUpvoted: false,
    adminNote: null,
    reviewedAt: null,
    archivedAt: null,
    autoArchiveAt: null,
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
    ...overrides,
  };
}

describe("Bug Report & Suggestions SSR and Layout navigation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("detects bug report and bug-fix entries cleanly", () => {
    expect(isBugReportContent("[Bug] App crashes on start")).toBe(true);
    expect(isBugReportContent("Bug fix for progress bar")).toBe(true);
    expect(isBugReportContent("Add playlist batch download")).toBe(false);
  });

  it("renders Bug Report & Suggestions copy and attached images cleanly", () => {
    const html = renderToStaticMarkup(
      <Suggestions
        initialState={{
          loading: false,
          entryType: "bug",
          suggestions: [
            makeItem({
              id: 1,
              content: "[Bug] Download button freezes on 404",
              imageUrls: ["/api/uploads/suggestions/0123456789abcdef0123456789abcdef.png"],
            }),
            makeItem({ id: 2, content: "Add dark OLED theme preset" }),
          ],
          counts: { total: 2, reviewing: 2, approved: 0, rejected: 0, archived: 0 },
        }}
      />,
    );

    expect(html).toContain("Bug Report &amp; Suggestions");
    expect(html).toContain("Bug Report");
    expect(html).not.toContain("carbon-bug-surface");
    expect(html).not.toContain("carbon-bug-badge");
    expect(html).not.toContain("Carbon");
    expect(html).toContain("Send Bug Report");
    expect(html).toContain("Attach Image");
    expect(html).toContain("0123456789abcdef0123456789abcdef.png");
    expect(html).not.toContain("Suggestion Box");
  });

  it("exports USER_NAV_ITEMS with Bug Report & Suggestions and renders it as active pill in Layout", () => {
    const navEntry = USER_NAV_ITEMS.find((item) => item.path === "/suggestions");
    expect(navEntry?.label).toBe("Bug Report & Suggestions");
    expect(navEntry?.description).toBe("Report bugs & upvote ideas");

    vi.stubGlobal("window", { location: { hash: "#/suggestions" } });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <Layout>
          <div>Child content</div>
        </Layout>
      </QueryClientProvider>,
    );

    expect(html).toContain("Bug Report &amp; Suggestions");
    expect(html).not.toContain("Suggestion Box");
  });

  it("renders Reply to Admin action, threaded user replies, and community comments", () => {
    const html = renderToStaticMarkup(
      <Suggestions
        initialState={{
          loading: false,
          suggestions: [
            makeItem({
              id: 7,
              content: "Add animated preview cards",
              adminNote: "Scheduled for next release!",
              commentCount: 2,
              comments: [
                {
                  id: 101,
                  suggestionId: 7,
                  authorName: "Rover",
                  content: "Thanks admin, can we also toggle sound on hover?",
                  isAdmin: false,
                  replyTo: "admin",
                  createdAt: "2026-11-28T01:00:00.000Z",
                },
                {
                  id: 102,
                  suggestionId: 7,
                  authorName: "Admin",
                  content: "Yep, mute toggle will be on by default.",
                  isAdmin: true,
                  replyTo: null,
                  createdAt: "2026-11-28T02:00:00.000Z",
                },
              ],
            }),
          ],
          counts: { total: 1, reviewing: 1, approved: 0, rejected: 0, archived: 0 },
        }}
      />,
    );

    expect(html).toContain("Admin reply");
    expect(html).toContain("Reply to Admin");
    expect(html.match(/Reply to Admin/g)?.length).toBe(1);
    expect(html).toContain("2 Comments");
    expect(html).toContain("Replied to Admin");
    expect(html).toContain("Thanks admin, can we also toggle sound on hover?");
    expect(html).toContain("Yep, mute toggle will be on by default.");
    expect(html).toContain("Write a comment…");
    expect(html).toContain("Search reports or ideas…");
    expect(html).toContain("Posting as");
    expect(html).toContain("Follow");
    expect(html).toContain('id="suggestion-thread-7"');
    expect(html).toContain('id="suggestion-comment-101"');
  });

  it("renders the Reply Notifications bell trigger in the Layout header", () => {
    vi.stubGlobal("window", { location: { hash: "#/" } });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <Layout>
          <div>Home</div>
        </Layout>
      </QueryClientProvider>,
    );

    expect(html).toContain('data-testid="reply-notifications-trigger"');
  });
});
