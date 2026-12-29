import "server-only"
import { and, eq } from "drizzle-orm"

import { db } from "@/lib/database/connection"
import { expenseCategories, financialAccounts, recurringRules, vaultCategories } from "@/lib/database/schema"

export class NotOwnedError extends Error {
  constructor() {
    super("A referenced record was not found")
  }
}

const REFERENCES = {
  categoryId: expenseCategories,
  accountId: financialAccounts,
  recurringRuleId: recurringRules,
  vaultCategoryId: vaultCategories,
} as const

// Foreign keys only prove a row exists, not that it belongs to this user.
export async function assertOwnsReferences(
  userId: string,
  refs: Partial<Record<keyof typeof REFERENCES, string | null | undefined>>,
) {
  // Callers may pass a whole row of values, so only look at the reference keys.
  for (const key of Object.keys(REFERENCES) as (keyof typeof REFERENCES)[]) {
    const id = refs[key]
    if (!id) continue
    const table = REFERENCES[key]
    const [row] = await db
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.id, id), eq(table.userId, userId)))
      .limit(1)
    if (!row) throw new NotOwnedError()
  }
}
