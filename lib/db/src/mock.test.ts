import test from "node:test";
import assert from "node:assert/strict";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  createInMemoryMockDb,
  adminSettingsTable,
  suggestionsTable,
  suggestionVotesTable,
} from "./index";

test("in-memory mock db supports insert, select, update, delete, and count", async () => {
  const mockDb = createInMemoryMockDb();

  // Insert default settings
  const [settings] = await mockDb
    .insert(adminSettingsTable)
    .values({ siteTitle: "HutaoTik", footerText: "Powered by Makisensei" })
    .returning();
  assert.equal(settings.id, 1);
  assert.equal(settings.siteTitle, "HutaoTik");
  assert.equal(settings.downloadsEnabled, true);

  // Select limit 1
  const fetched = await mockDb.select().from(adminSettingsTable).limit(1);
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].siteTitle, "HutaoTik");

  // Update with eq
  const [updated] = await mockDb
    .update(adminSettingsTable)
    .set({ siteTitle: "HutaoTik Updated" })
    .where(eq(adminSettingsTable.id, settings.id))
    .returning();
  assert.equal(updated.siteTitle, "HutaoTik Updated");

  // Suggestions + ordering + votes count
  const [s1] = await mockDb
    .insert(suggestionsTable)
    .values({ authorName: "Alice", content: "First idea", status: "reviewing", upvotes: 1 })
    .returning();
  const [s2] = await mockDb
    .insert(suggestionsTable)
    .values({ authorName: "Bob", content: "Second idea", status: "reviewing", upvotes: 5 })
    .returning();

  const ordered = await mockDb
    .select()
    .from(suggestionsTable)
    .orderBy(desc(suggestionsTable.upvotes));
  assert.equal(ordered[0].id, s2.id);
  assert.equal(ordered[1].id, s1.id);

  await mockDb
    .insert(suggestionVotesTable)
    .values({ suggestionId: s1.id, voterId: "voter_12345678" })
    .onConflictDoNothing();

  const [countRow] = await mockDb
    .select({ count: sql<number>`count(*)::int` })
    .from(suggestionVotesTable)
    .where(eq(suggestionVotesTable.suggestionId, s1.id));
  assert.equal(countRow.count, 1);

  const deletedVotes = await mockDb
    .delete(suggestionVotesTable)
    .where(
      and(
        eq(suggestionVotesTable.suggestionId, s1.id),
        eq(suggestionVotesTable.voterId, "voter_12345678"),
      ),
    )
    .returning({ id: suggestionVotesTable.id });
  assert.equal(deletedVotes.length, 1);
});
