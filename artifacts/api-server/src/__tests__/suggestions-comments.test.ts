import assert from "node:assert/strict";
import http from "node:http";
import { after, before, beforeEach, describe, it } from "node:test";
import { mockStore, setupTestEnv, TEST_ADMIN_KEY } from "./mock-env";

type Sut = Awaited<ReturnType<typeof setupTestEnv>>;

let sut: Sut;
let server: http.Server;
let baseUrl = "";

async function startServer(): Promise<void> {
  server = http.createServer(sut.app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  baseUrl = `http://127.0.0.1:${addr.port}`;
}

async function stopServer(): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("Suggestions comments & reply-to-admin API", () => {
  before(async () => {
    sut = await setupTestEnv();
    await startServer();
  });

  after(async () => {
    await stopServer();
  });

  beforeEach(() => {
    mockStore.reset();
  });

  it("supports public comments, replying to an admin reply without spoofing isAdmin, and admin moderation", async () => {
    // 1. Create a suggestion
    const createRes = await fetch(`${baseUrl}/api/suggestions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "SigrikaFan",
        content: "[Bug] Preview drawer flickers on mobile",
      }),
    });
    assert.equal(createRes.status, 201);
    const createdPayload = (await createRes.json()) as { suggestion: { id: number } };
    const suggestionId = createdPayload.suggestion.id;

    // 2. Reject replyTo: "admin" before any admin reply exists
    const prematureReply = await fetch(`${baseUrl}/api/suggestions/${suggestionId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "User1",
        content: "Replying to admin early",
        replyTo: "admin",
      }),
    });
    assert.equal(prematureReply.status, 400);

    // 3. Post a normal public comment (and try spoofing isAdmin: true — must stay false)
    const publicCommentRes = await fetch(`${baseUrl}/api/suggestions/${suggestionId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "Rover",
        content: "Happens on Android Chrome too!",
        isAdmin: true,
      }),
    });
    assert.equal(publicCommentRes.status, 201);
    const publicCommentData = (await publicCommentRes.json()) as {
      comment: { id: number; isAdmin: boolean; replyTo: string | null; content: string };
      commentCount: number;
    };
    assert.equal(publicCommentData.comment.isAdmin, false);
    assert.equal(publicCommentData.comment.replyTo, null);
    assert.equal(publicCommentData.commentCount, 1);

    // 4. Admin adds an adminNote reply
    const patchRes = await fetch(`${baseUrl}/api/admin/suggestions/${suggestionId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-admin-key": TEST_ADMIN_KEY,
      },
      body: JSON.stringify({
        status: "approved",
        adminNote: "Fixed in the upcoming build — can you confirm your OS version?",
      }),
    });
    assert.equal(patchRes.status, 200);

    // 5. User replies directly to the admin's reply
    const replyToAdminRes = await fetch(`${baseUrl}/api/suggestions/${suggestionId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "SigrikaFan",
        content: "Android 15 on Pixel 9 — thank you!",
        replyTo: "admin",
      }),
    });
    assert.equal(replyToAdminRes.status, 201);
    const replyToAdminData = (await replyToAdminRes.json()) as {
      comment: { id: number; isAdmin: boolean; replyTo: string | null };
      commentCount: number;
    };
    assert.equal(replyToAdminData.comment.isAdmin, false);
    assert.equal(replyToAdminData.comment.replyTo, "admin");
    assert.equal(replyToAdminData.commentCount, 2);

    // 6. Unauthenticated attempt to post as admin fails with 401
    const unauthAdminComment = await fetch(
      `${baseUrl}/api/admin/suggestions/${suggestionId}/comments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Fake admin comment" }),
      },
    );
    assert.equal(unauthAdminComment.status, 401);

    // 7. Authenticated admin posts a follow-up reply in comments
    const adminCommentRes = await fetch(
      `${baseUrl}/api/admin/suggestions/${suggestionId}/comments`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": TEST_ADMIN_KEY,
        },
        body: JSON.stringify({ content: "Confirmed and verified on Android 15!" }),
      },
    );
    assert.equal(adminCommentRes.status, 201);
    const adminCommentData = (await adminCommentRes.json()) as {
      comment: { id: number; isAdmin: boolean; authorName: string };
      commentCount: number;
    };
    assert.equal(adminCommentData.comment.isAdmin, true);
    assert.equal(adminCommentData.comment.authorName, "Admin");
    assert.equal(adminCommentData.commentCount, 3);

    // 8. GET /api/suggestions returns all 3 comments in chronological order
    const listRes = await fetch(`${baseUrl}/api/suggestions`);
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as {
      suggestions: Array<{
        id: number;
        commentCount: number;
        comments: Array<{ id: number; isAdmin: boolean; replyTo: string | null }>;
      }>;
    };
    assert.equal(listData.suggestions.length, 1);
    assert.equal(listData.suggestions[0].commentCount, 3);
    assert.equal(listData.suggestions[0].comments.length, 3);
    assert.equal(listData.suggestions[0].comments[1].replyTo, "admin");
    assert.equal(listData.suggestions[0].comments[2].isAdmin, true);

    // 9. Admin deletes one comment
    const deleteRes = await fetch(
      `${baseUrl}/api/admin/suggestions/${suggestionId}/comments/${publicCommentData.comment.id}`,
      {
        method: "DELETE",
        headers: { "x-admin-key": TEST_ADMIN_KEY },
      },
    );
    assert.equal(deleteRes.status, 200);

    const listAfterDelete = (await (await fetch(`${baseUrl}/api/suggestions`)).json()) as {
      suggestions: Array<{ commentCount: number; comments: Array<{ id: number }> }>;
    };
    assert.equal(listAfterDelete.suggestions[0].commentCount, 2);
  });
});
