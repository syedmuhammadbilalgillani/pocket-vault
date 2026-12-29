import "server-only";
import { and, asc, eq, gt, lt } from "drizzle-orm"
import { cacheUserData, invalidateUserData } from "@/lib/cache";
import { syncedEdit, toWire } from "@/lib/database/edit-stamps";

import { db } from "@/lib/database/connection";
import { vaultCategories, users } from "@/lib/database/schema";

export async function listVaultCategories(userId: string) {
  "use cache";
  cacheUserData(userId, "vault-categories");

  return db
    .select()
    .from(vaultCategories)
    .where(eq(vaultCategories.userId, userId))
    .orderBy(asc(vaultCategories.name));
}

export async function getOrCreateVaultCategory(
  userId: string,
  name: string,
  icon?: string,
) {
  const [existing] = await db
    .select()
    .from(vaultCategories)
    .where(
      and(eq(vaultCategories.userId, userId), eq(vaultCategories.name, name)),
    )
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(vaultCategories)
    .values({ userId, name, icon })
    .returning();
  invalidateUserData(userId, "vault-categories");
  return created;
}

// Suggested categories from roadmap 6.2. Seeded lazily per user on first
// vault visit rather than at registration, so a user who never opens the
// vault doesn't get rows they'll never use.
export const SUGGESTED_VAULT_CATEGORIES = [
  "Email",
  "Social media",
  "Work",
  "Banking",
  "Shopping",
  "Entertainment",
  "Education",
  "Utilities",
  "Other",
];

// Seeded exactly once per user, at sign-in (see the same pattern and rationale
// in server/repositories/expense-categories.ts).
export async function seedDefaultVaultCategories(userId: string) {
  const claimed = await db
    .update(users)
    .set({ vaultCategoriesSeeded: true })
    .where(and(eq(users.id, userId), eq(users.vaultCategoriesSeeded, false)))
    .returning({ id: users.id });
  if (claimed.length === 0) return;

  try {
    await db.insert(vaultCategories).values(SUGGESTED_VAULT_CATEGORIES.map((name) => ({ userId, name })));
  } catch (error) {
    await db.update(users).set({ vaultCategoriesSeeded: false }).where(eq(users.id, userId));
    throw error;
  }

  invalidateUserData(userId, "vault-categories");
}

// --- Sync engine support (native-app) ---

// No deletedAt/delete path exists for vault categories today (web or
// native) — they're only ever created, never removed — so this is just a
// plain "created or updated since" query, no tombstone handling needed.
export async function listVaultCategoriesChangedSince(userId: string, since: Date) {
  const rows = await db
    .select()
    .from(vaultCategories)
    .where(and(eq(vaultCategories.userId, userId), gt(vaultCategories.updatedAt, since)))

  return rows.map(toWire)
}

// Additive alongside getOrCreateVaultCategory, which stays as-is for the
// web path. LWW/cross-user-safety reasoning matches the other *FromSync
// functions in server/repositories/*.ts.
export async function upsertVaultCategoryFromSync(
  userId: string,
  id: string,
  values: { name: string; icon: string | null },
  clientUpdatedAt: Date,
) {
  const stamps = syncedEdit(clientUpdatedAt)
  const [row] = await db
    .insert(vaultCategories)
    .values({ id, userId, ...values, ...stamps })
    .onConflictDoUpdate({
      target: vaultCategories.id,
      set: { ...values, ...stamps },
      setWhere: and(eq(vaultCategories.userId, userId), lt(vaultCategories.editedAt, stamps.editedAt)),
    })
    .returning();

  invalidateUserData(userId, "vault-categories");
  return row;
}
