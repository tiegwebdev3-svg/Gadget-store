import { db, storesTable } from "@workspace/db";

// Every page needs a store row, and a new database has none.
export async function ensureDefaultStore(): Promise<void> {
  const slug = process.env.DEFAULT_STORE_SLUG || "gadget-store";
  await db
    .insert(storesTable)
    .values({ slug, name: "Gadget Store", ownerEmail: process.env.ADMIN_EMAIL?.trim() || null })
    .onConflictDoNothing({ target: storesTable.slug });
}
