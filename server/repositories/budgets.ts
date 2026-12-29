import "server-only";
import { and, eq, gt, gte, isNull, lte, or, sum, lt } from "drizzle-orm"
import { cacheUserData, invalidateUserData } from "@/lib/cache";
import { localEdit, syncedEdit, toWire } from "@/lib/database/edit-stamps";
import { assertOwnsReferences } from "@/server/repositories/ownership";

import { db } from "@/lib/database/connection";
import { budgets, transactions } from "@/lib/database/schema";

function selectBudgets(userId: string, month: number, year: number) {
  return db
    .select()
    .from(budgets)
    .where(
      and(
        eq(budgets.userId, userId),
        eq(budgets.month, month),
        eq(budgets.year, year),
        isNull(budgets.deletedAt),
      ),
    );
}

export async function listBudgets(userId: string, month: number, year: number) {
  "use cache";
  cacheUserData(userId, "budgets");

  return selectBudgets(userId, month, year);
}

export async function getTotalBudget(userId: string, month: number, year: number) {
  "use cache";
  cacheUserData(userId, "budgets");

  const [row] = await db
    .select()
    .from(budgets)
    .where(
      and(
        eq(budgets.userId, userId),
        eq(budgets.month, month),
        eq(budgets.year, year),
        isNull(budgets.categoryId),
        isNull(budgets.deletedAt),
      ),
    )
    .limit(1);

  return row ?? null;
}

// Explicit check-then-write rather than ON CONFLICT: the unique index on
// (userId, categoryId, month, year) doesn't enforce uniqueness for the
// total-budget row (categoryId null — Postgres treats NULL as distinct in
// unique indexes, see the schema comment in lib/database/schema/budgets.ts),
// so ON CONFLICT can't be trusted for that case anyway. This keeps both
// paths (total and per-category) correct with one code path.
export async function upsertBudget(
  userId: string,
  input: {
    categoryId: string | null;
    month: number;
    year: number;
    limitMinor: number;
    alertThresholdPercent?: number;
  },
) {
  await assertOwnsReferences(userId, { categoryId: input.categoryId });

  const categoryCondition = input.categoryId
    ? eq(budgets.categoryId, input.categoryId)
    : isNull(budgets.categoryId);

  const [existing] = await db
    .select({ id: budgets.id })
    .from(budgets)
    .where(
      and(
        eq(budgets.userId, userId),
        categoryCondition,
        eq(budgets.month, input.month),
        eq(budgets.year, input.year),
        isNull(budgets.deletedAt),
      ),
    )
    .limit(1);

  let result;
  if (existing) {
    const [updated] = await db
      .update(budgets)
      .set({
        limitMinor: input.limitMinor,
        alertThresholdPercent: input.alertThresholdPercent ?? 80,
        ...localEdit(),
      })
      .where(eq(budgets.id, existing.id))
      .returning();
    result = updated;
  } else {
    const [created] = await db
      .insert(budgets)
      .values({
        userId,
        categoryId: input.categoryId,
        month: input.month,
        year: input.year,
        limitMinor: input.limitMinor,
        alertThresholdPercent: input.alertThresholdPercent ?? 80,
      })
      .returning();
    result = created;
  }

  invalidateUserData(userId, "budgets");
  return result;
}

// Soft-delete — see the deletedAt comment in lib/database/schema/budgets.ts.
export async function deleteBudget(userId: string, id: string) {
  await db
    .update(budgets)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(and(eq(budgets.id, id), eq(budgets.userId, userId)));
  invalidateUserData(userId, "budgets");
}

// Copies last month's budgets forward if the target month/year has none yet.
// Returns the copied rows, or [] if the target period already has budgets.
export async function copyBudgetsForward(
  userId: string,
  from: { month: number; year: number },
  to: { month: number; year: number },
) {
  // Uncached reads: this decides what to write.
  const existing = await selectBudgets(userId, to.month, to.year);
  if (existing.length > 0) return [];

  const source = await selectBudgets(userId, from.month, from.year);
  if (source.length === 0) return [];

  const inserted = await db
    .insert(budgets)
    .values(
      source.map((b) => ({
        userId,
        categoryId: b.categoryId,
        month: to.month,
        year: to.year,
        limitMinor: b.limitMinor,
        currency: b.currency,
        alertThresholdPercent: b.alertThresholdPercent,
        rolloverEnabled: b.rolloverEnabled,
      })),
    )
    .returning();

  invalidateUserData(userId, "budgets");
  return inserted;
}

// Amount spent per category for a month, expenses only (income/refund/
// transfer don't count against a spending budget).
export async function getCategorySpending(userId: string, monthStart: string, monthEnd: string) {
  "use cache";
  cacheUserData(userId, "transactions");

  const rows = await db
    .select({
      categoryId: transactions.categoryId,
      total: sum(transactions.amountMinor),
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.type, "expense"),
        isNull(transactions.deletedAt),
        gte(transactions.transactionDate, monthStart),
        lte(transactions.transactionDate, monthEnd),
      ),
    )
    .groupBy(transactions.categoryId);

  return rows;
}

// --- Sync engine support (native-app) ---

export async function listBudgetsChangedSince(userId: string, since: Date) {
  const rows = await db
    .select()
    .from(budgets)
    .where(
      and(eq(budgets.userId, userId), or(gt(budgets.updatedAt, since), gt(budgets.deletedAt, since))),
    )

  return rows.map(toWire)
}

// Additive alongside upsertBudget, which stays as-is for the existing web
// Server Action path (it has its own check-then-write for the categoryId-
// null-distinctness case — see that function's comment). This path is
// simpler because the client always supplies its own row id, so conflicts
// resolve unambiguously on the primary key regardless of categoryId nulls.
export async function upsertBudgetFromSync(
  userId: string,
  id: string,
  values: Omit<typeof budgets.$inferInsert, "id" | "userId">,
  clientUpdatedAt: Date,
) {
  await assertOwnsReferences(userId, values)
  const stamps = syncedEdit(clientUpdatedAt)
  const [row] = await db
    .insert(budgets)
    .values({ id, userId, ...values, ...stamps })
    .onConflictDoUpdate({
      target: budgets.id,
      set: { ...values, ...stamps },
      setWhere: and(eq(budgets.userId, userId), lt(budgets.editedAt, stamps.editedAt)),
    })
    .returning();

  invalidateUserData(userId, "budgets");
  return row;
}
