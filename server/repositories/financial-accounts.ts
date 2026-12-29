import "server-only"
import { and, eq, gt, isNull, or, sql, lt } from "drizzle-orm"
import { cacheUserData, invalidateUserData } from "@/lib/cache"
import { localEdit, syncedEdit, toWire } from "@/lib/database/edit-stamps"

import { db } from "@/lib/database/connection"
import { financialAccounts, transactions } from "@/lib/database/schema"

export async function listFinancialAccounts(userId: string, includeArchived = false) {
  "use cache"
  cacheUserData(userId, "accounts")

  const conditions = [eq(financialAccounts.userId, userId), isNull(financialAccounts.deletedAt)]
  if (!includeArchived) conditions.push(eq(financialAccounts.isArchived, false))

  return db
    .select()
    .from(financialAccounts)
    .where(and(...conditions))
    .orderBy(financialAccounts.name)
}

export async function getFinancialAccount(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(financialAccounts)
    .where(
      and(
        eq(financialAccounts.id, id),
        eq(financialAccounts.userId, userId),
        isNull(financialAccounts.deletedAt),
      ),
    )
    .limit(1)
  return row ?? null
}

export async function insertFinancialAccount(
  userId: string,
  values: Omit<typeof financialAccounts.$inferInsert, "userId" | "id" | "createdAt" | "updatedAt">,
) {
  const [row] = await db
    .insert(financialAccounts)
    .values({ userId, ...values })
    .returning()

  invalidateUserData(userId, "accounts");
  return row
}

export async function updateFinancialAccountRow(
  userId: string,
  id: string,
  values: Partial<typeof financialAccounts.$inferInsert>,
) {
  const [row] = await db
    .update(financialAccounts)
    .set({ ...values, ...localEdit() })
    .where(and(eq(financialAccounts.id, id), eq(financialAccounts.userId, userId)))
    .returning()

  invalidateUserData(userId, "accounts");
  return row ?? null
}

// Archive rather than delete by default — an account with transaction
// history shouldn't disappear (transactions.accountId is ON DELETE SET
// NULL, so a hard delete wouldn't lose the transactions, but it would
// orphan them from the account they actually belong to).
export async function archiveFinancialAccount(userId: string, id: string) {
  return updateFinancialAccountRow(userId, id, { isArchived: true })
}

// Soft-delete rather than a hard DELETE: past transactions reference this
// account (ON DELETE SET NULL), and other devices need a tombstone to sync
// against — see the deletedAt comment in lib/database/schema/expenses.ts.
export async function deleteFinancialAccount(userId: string, id: string) {
  await db
    .update(financialAccounts)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(and(eq(financialAccounts.id, id), eq(financialAccounts.userId, userId)))

  invalidateUserData(userId, "accounts");
}

// Running balance, not just this month's — openingBalanceMinor plus every
// income/refund (credit), minus every expense (debit), plus/minus signed
// transfer amounts (see server/actions/financial-accounts.ts: a transfer
// is two linked rows — a negative amountMinor on the source account and a
// positive one on the destination account, both type "transfer").
export async function getAccountBalance(userId: string, accountId: string) {
  "use cache"
  cacheUserData(userId, "accounts", "transactions")

  const [row] = await db
    .select({
      credits: sql<string>`coalesce(sum(case when ${transactions.type} in ('income', 'refund') then ${transactions.amountMinor} else 0 end), 0)`,
      debits: sql<string>`coalesce(sum(case when ${transactions.type} = 'expense' then ${transactions.amountMinor} else 0 end), 0)`,
      transfers: sql<string>`coalesce(sum(case when ${transactions.type} = 'transfer' then ${transactions.amountMinor} else 0 end), 0)`,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, userId),
        eq(transactions.accountId, accountId),
        isNull(transactions.deletedAt),
      ),
    )

  const [account] = await db
    .select({ openingBalanceMinor: financialAccounts.openingBalanceMinor })
    .from(financialAccounts)
    .where(
      and(
        eq(financialAccounts.id, accountId),
        eq(financialAccounts.userId, userId),
        isNull(financialAccounts.deletedAt),
      ),
    )
    .limit(1)

  const opening = account?.openingBalanceMinor ?? 0
  return opening + Number(row.credits) - Number(row.debits) + Number(row.transfers)
}

// --- Sync engine support (native-app) ---

// Rows changed since the client's last pull cursor, soft-deletes included
// so the client can tombstone them locally instead of them just vanishing
// server-side with no trace.
export async function listFinancialAccountsChangedSince(userId: string, since: Date) {
  const rows = await db
    .select()
    .from(financialAccounts)
    .where(
      and(
        eq(financialAccounts.userId, userId),
        or(gt(financialAccounts.updatedAt, since), gt(financialAccounts.deletedAt, since)),
      ),
    )

  return rows.map(toWire)
}

// Applies a client-originated mutation keyed by the client-generated UUID.
// Additive alongside insertFinancialAccount/updateFinancialAccountRow, which
// stay exactly as they are for the existing web Server Action path — this
// is only for /api/sync/push. Last-write-wins: a push older than what the
// server already has is a no-op rather than clobbering newer data.
export async function upsertFinancialAccountFromSync(
  userId: string,
  id: string,
  values: Omit<typeof financialAccounts.$inferInsert, "id" | "userId">,
  clientUpdatedAt: Date,
) {
  const stamps = syncedEdit(clientUpdatedAt)
  const [row] = await db
    .insert(financialAccounts)
    .values({ id, userId, ...values, ...stamps })
    .onConflictDoUpdate({
      target: financialAccounts.id,
      set: { ...values, ...stamps },
      setWhere: and(eq(financialAccounts.userId, userId), lt(financialAccounts.editedAt, stamps.editedAt)),
    })
    .returning()

  invalidateUserData(userId, "accounts");
  return row
}
