import "server-only";
import { and, asc, eq, gt, ilike, isNull, or, lt } from "drizzle-orm"
import { cacheUserData, invalidateUserData } from "@/lib/cache";
import { localEdit, syncedEdit, toWire } from "@/lib/database/edit-stamps";

import { db } from "@/lib/database/connection";
import { budgets, expenseCategories, users } from "@/lib/database/schema";

export async function listExpenseCategories(userId: string) {
  "use cache";
  cacheUserData(userId, "categories");

  return db
    .select()
    .from(expenseCategories)
    .where(and(eq(expenseCategories.userId, userId), isNull(expenseCategories.deletedAt)))
    .orderBy(asc(expenseCategories.name));
}

// Suggested categories from roadmap 6.3, seeded lazily on first visit.
export const SUGGESTED_EXPENSE_CATEGORIES = [
  "Housing",
  "Food and groceries",
  "Transport",
  "Utilities",
  "Healthcare",
  "Education",
  "Entertainment",
  "Shopping",
  "Subscriptions",
  "Personal care",
  "Family",
  "Travel",
  "Debt payments",
  "Savings",
  "Charity",
  "Other",
];

// Seeds the suggested categories exactly once per user, tracked via
// users.expenseCategoriesSeeded rather than "has zero categories", so someone
// who deletes them all stays at zero. Called at sign-in, never during a render.
export async function seedDefaultExpenseCategories(userId: string) {
  // Claiming the flag first keeps two simultaneous sign-ins from seeding twice.
  const claimed = await db
    .update(users)
    .set({ expenseCategoriesSeeded: true })
    .where(and(eq(users.id, userId), eq(users.expenseCategoriesSeeded, false)))
    .returning({ id: users.id });
  if (claimed.length === 0) return;

  try {
    await db
      .insert(expenseCategories)
      .values(SUGGESTED_EXPENSE_CATEGORIES.map((name) => ({ userId, name, isSystem: true })));
  } catch (error) {
    await db.update(users).set({ expenseCategoriesSeeded: false }).where(eq(users.id, userId));
    throw error;
  }

  invalidateUserData(userId, "categories");
}

// Case-insensitive dedup so "Groceries" and "groceries" don't produce two
// rows — user-created categories, unlike the seeded ones (isSystem: false).
export async function getOrCreateExpenseCategory(userId: string, name: string) {
  const trimmed = name.trim();

  const [existing] = await db
    .select()
    .from(expenseCategories)
    .where(
      and(
        eq(expenseCategories.userId, userId),
        ilike(expenseCategories.name, trimmed),
        isNull(expenseCategories.deletedAt),
      ),
    )
    .limit(1);

  if (existing) return existing;

  const [created] = await db
    .insert(expenseCategories)
    .values({ userId, name: trimmed, isSystem: false })
    .returning();

  invalidateUserData(userId, "categories");
  return created;
}

// Soft-deletes the category (see the deletedAt comment in
// lib/database/schema/expenses.ts — a hard DELETE leaves no tombstone for
// the native-app sync engine to pull). Soft-deleting doesn't trigger the
// schema's ON DELETE cascade/set-null FK actions (those only fire on a real
// DELETE), so the two consequences they used to give us for free are
// replicated explicitly here: budgets for this category are soft-deleted
// too (matching the old cascade), while transactions keep their categoryId
// as-is and just render against a deleted category (see listExpenseCategories'
// isNull(deletedAt) filter) rather than snapping to "Uncategorized" — a
// small, intentional behavior improvement, not a bug: historical
// transactions keep their category context instead of losing it.
export async function deleteExpenseCategory(userId: string, id: string) {
  await db
    .update(budgets)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(and(eq(budgets.categoryId, id), eq(budgets.userId, userId)));

  await db
    .update(expenseCategories)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(and(eq(expenseCategories.id, id), eq(expenseCategories.userId, userId)));

  invalidateUserData(userId, "categories", "budgets");
}

// Same consequences as deleteExpenseCategory, applied to every category the
// user has (seeded and custom alike). The server action requires typed
// confirmation before calling this.
export async function deleteAllExpenseCategories(userId: string) {
  await db
    .update(budgets)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(and(eq(budgets.userId, userId), isNull(budgets.deletedAt)));

  const deleted = await db
    .update(expenseCategories)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(and(eq(expenseCategories.userId, userId), isNull(expenseCategories.deletedAt)))
    .returning({ id: expenseCategories.id });

  invalidateUserData(userId, "categories", "budgets");
  return deleted.length;
}

// --- Sync engine support (native-app) ---

export async function listExpenseCategoriesChangedSince(userId: string, since: Date) {
  const rows = await db
    .select()
    .from(expenseCategories)
    .where(
      and(
        eq(expenseCategories.userId, userId),
        or(gt(expenseCategories.updatedAt, since), gt(expenseCategories.deletedAt, since)),
      ),
    )

  return rows.map(toWire)
}

// Additive alongside getOrCreateExpenseCategory, which stays as-is for the
// existing web Server Action path — see the matching function in
// financial-accounts.ts for the LWW/cross-user-safety reasoning.
export async function upsertExpenseCategoryFromSync(
  userId: string,
  id: string,
  values: Omit<typeof expenseCategories.$inferInsert, "id" | "userId">,
  clientUpdatedAt: Date,
) {
  const stamps = syncedEdit(clientUpdatedAt)
  const [row] = await db
    .insert(expenseCategories)
    .values({ id, userId, ...values, ...stamps })
    .onConflictDoUpdate({
      target: expenseCategories.id,
      set: { ...values, ...stamps },
      setWhere: and(eq(expenseCategories.userId, userId), lt(expenseCategories.editedAt, stamps.editedAt)),
    })
    .returning();

  invalidateUserData(userId, "categories");
  return row;
}
