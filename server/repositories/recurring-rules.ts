import "server-only";
import { and, asc, eq, gt, gte, isNull, lte, or, lt } from "drizzle-orm"
import { cacheUserData, invalidateUserData } from "@/lib/cache";
import { localEdit, syncedEdit, toWire } from "@/lib/database/edit-stamps";
import { assertOwnsReferences } from "@/server/repositories/ownership";

import { db } from "@/lib/database/connection";
import { recurringRules } from "@/lib/database/schema";

export async function listRecurringRules(userId: string) {
  "use cache";
  cacheUserData(userId, "rules");

  return db
    .select()
    .from(recurringRules)
    .where(and(eq(recurringRules.userId, userId), isNull(recurringRules.deletedAt)))
    .orderBy(asc(recurringRules.nextRunAt));
}

export async function getRecurringRule(userId: string, id: string) {
  "use cache";
  cacheUserData(userId, "rules");

  const [row] = await db
    .select()
    .from(recurringRules)
    .where(
      and(
        eq(recurringRules.id, id),
        eq(recurringRules.userId, userId),
        isNull(recurringRules.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertRecurringRule(
  userId: string,
  values: Omit<
    typeof recurringRules.$inferInsert,
    "userId" | "id" | "createdAt" | "updatedAt" | "editedAt"
  >,
) {
  await assertOwnsReferences(userId, values);

  const [row] = await db
    .insert(recurringRules)
    .values({ userId, ...values })
    .returning();

  invalidateUserData(userId, "rules");
  return row;
}

export async function updateRecurringRule(
  userId: string,
  id: string,
  values: Partial<typeof recurringRules.$inferInsert>,
) {
  await assertOwnsReferences(userId, values);

  const [row] = await db
    .update(recurringRules)
    .set({ ...values, ...localEdit() })
    .where(and(eq(recurringRules.id, id), eq(recurringRules.userId, userId)))
    .returning();

  invalidateUserData(userId, "rules");
  return row ?? null;
}

// Soft-delete — see the deletedAt comment in
// lib/database/schema/recurring.ts. Also flips isActive off so
// getDueRecurringRules (which the cron job uses and doesn't otherwise
// filter on deletedAt, see below) can't generate transactions from it in
// the gap before that query is ever hit again.
export async function deleteRecurringRule(userId: string, id: string) {
  await db
    .update(recurringRules)
    .set({ deletedAt: new Date(), isActive: false, ...localEdit() })
    .where(and(eq(recurringRules.id, id), eq(recurringRules.userId, userId)));
  invalidateUserData(userId, "rules");
}

// Uncached read for mutations that depend on the current row.
export async function findRecurringRule(userId: string, id: string) {
  const [row] = await db
    .select()
    .from(recurringRules)
    .where(
      and(eq(recurringRules.id, id), eq(recurringRules.userId, userId), isNull(recurringRules.deletedAt)),
    )
    .limit(1);
  return row ?? null;
}

// System-level query with NO userId scope, unlike every other repository
// function in this file — intentional. It backs the scheduled-job endpoint
// (app/api/cron/recurring/route.ts), which has no "current user" and must
// process due rules across every account. It must never be called from a
// user-facing request path; that endpoint is protected by CRON_SECRET
// instead of a session.
export async function getDueRecurringRules(asOf: Date) {
  const asOfDate = asOf.toISOString().slice(0, 10); // "YYYY-MM-DD", matches endDate's column type

  return db
    .select()
    .from(recurringRules)
    .where(
      and(
        eq(recurringRules.isActive, true),
        isNull(recurringRules.deletedAt),
        lte(recurringRules.nextRunAt, asOf),
        or(
          isNull(recurringRules.endDate),
          gte(recurringRules.endDate, asOfDate),
        ),
      ),
    );
}

// --- Sync engine support (native-app) ---

export async function listRecurringRulesChangedSince(userId: string, since: Date) {
  const rows = await db
    .select()
    .from(recurringRules)
    .where(
      and(
        eq(recurringRules.userId, userId),
        or(gt(recurringRules.updatedAt, since), gt(recurringRules.deletedAt, since)),
      ),
    )

  return rows.map(toWire)
}

// Additive alongside insertRecurringRule/updateRecurringRule, which stay
// as-is for the existing web Server Action path — see the matching
// function in financial-accounts.ts for the LWW/cross-user-safety
// reasoning.
export async function upsertRecurringRuleFromSync(
  userId: string,
  id: string,
  values: Omit<typeof recurringRules.$inferInsert, "id" | "userId">,
  clientUpdatedAt: Date,
) {
  await assertOwnsReferences(userId, values)
  const stamps = syncedEdit(clientUpdatedAt)
  const [row] = await db
    .insert(recurringRules)
    .values({ id, userId, ...values, ...stamps })
    .onConflictDoUpdate({
      target: recurringRules.id,
      set: { ...values, ...stamps },
      setWhere: and(eq(recurringRules.userId, userId), lt(recurringRules.editedAt, stamps.editedAt)),
    })
    .returning();

  invalidateUserData(userId, "rules");
  return row;
}
