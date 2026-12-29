import "server-only";
import { and, count, desc, eq, gt, ilike, isNull, isNotNull, lt, or } from "drizzle-orm"
import { cacheUserData, invalidateUserData } from "@/lib/cache";
import { localEdit, syncedEdit } from "@/lib/database/edit-stamps";
import { assertOwnsReferences } from "@/server/repositories/ownership";

import { db } from "@/lib/database/connection";
import { vaultItems } from "@/lib/database/schema";
import { encryptVaultItem, decryptVaultItem, type VaultItemPlaintext } from "@/lib/crypto/vault-item-crypto";

export async function countVaultItems(userId: string) {
  "use cache";
  cacheUserData(userId, "vault-items");

  const [row] = await db
    .select({ count: count() })
    .from(vaultItems)
    .where(and(eq(vaultItems.userId, userId), isNull(vaultItems.deletedAt)));
  return row?.count ?? 0;
}

// Item rows are deliberately never cached: a stale read could show an old
// password, or write it back on the next save.
//
// Every query here is scoped by userId — this is the enforcement point for
// "the requested record belongs to the authenticated user" (roadmap 7.3).
// Callers must always pass the userId from requireUser(), never a userId
// read from client input.

export async function listVaultItems(userId: string, opts?: { search?: string; categoryId?: string }) {
  const conditions = [
    eq(vaultItems.userId, userId),
    isNull(vaultItems.deletedAt),
  ];

  if (opts?.categoryId) {
    conditions.push(eq(vaultItems.categoryId, opts.categoryId));
  }

  if (opts?.search) {
    conditions.push(ilike(vaultItems.title, `%${opts.search}%`));
  }

  return db
    .select()
    .from(vaultItems)
    .where(and(...conditions))
    .orderBy(desc(vaultItems.isFavorite), desc(vaultItems.updatedAt));
}

export async function listTrashedVaultItems(userId: string) {
  return db
    .select()
    .from(vaultItems)
    .where(
      and(eq(vaultItems.userId, userId), isNotNull(vaultItems.deletedAt)),
    )
    .orderBy(desc(vaultItems.deletedAt));
}

export async function getVaultItem(userId: string, id: string) {
  const [item] = await db
    .select()
    .from(vaultItems)
    .where(
      and(
        eq(vaultItems.id, id),
        eq(vaultItems.userId, userId),
        isNull(vaultItems.deletedAt),
      ),
    )
    .limit(1);

  return item ?? null;
}

export async function insertVaultItem(
  userId: string,
  values: Omit<
    typeof vaultItems.$inferInsert,
    "userId" | "id" | "createdAt" | "updatedAt" | "editedAt" | "deletedAt"
  >,
) {
  await assertOwnsReferences(userId, { vaultCategoryId: values.categoryId });

  const [item] = await db
    .insert(vaultItems)
    .values({ userId, ...values })
    .returning();

  invalidateUserData(userId, "vault-items");
  return item;
}

export async function updateVaultItemRow(
  userId: string,
  id: string,
  values: Partial<typeof vaultItems.$inferInsert>,
) {
  await assertOwnsReferences(userId, { vaultCategoryId: values.categoryId });

  const [item] = await db
    .update(vaultItems)
    .set({ ...values, ...localEdit() })
    .where(
      and(
        eq(vaultItems.id, id),
        eq(vaultItems.userId, userId),
        isNull(vaultItems.deletedAt),
      ),
    )
    .returning();

  invalidateUserData(userId, "vault-items");
  return item ?? null;
}

export async function softDeleteVaultItem(userId: string, id: string) {
  const [item] = await db
    .update(vaultItems)
    .set({ deletedAt: new Date(), ...localEdit() })
    .where(
      and(
        eq(vaultItems.id, id),
        eq(vaultItems.userId, userId),
        isNull(vaultItems.deletedAt),
      ),
    )
    .returning({ id: vaultItems.id });

  invalidateUserData(userId, "vault-items");
  return item ?? null;
}

export async function restoreVaultItem(userId: string, id: string) {
  const [item] = await db
    .update(vaultItems)
    .set({ deletedAt: null, ...localEdit() })
    .where(
      and(
        eq(vaultItems.id, id),
        eq(vaultItems.userId, userId),
        isNotNull(vaultItems.deletedAt),
      ),
    )
    .returning({ id: vaultItems.id });

  invalidateUserData(userId, "vault-items");
  return item ?? null;
}

export async function getTrashedVaultItem(userId: string, id: string) {
  const [item] = await db
    .select()
    .from(vaultItems)
    .where(
      and(
        eq(vaultItems.id, id),
        eq(vaultItems.userId, userId),
        isNotNull(vaultItems.deletedAt),
      ),
    )
    .limit(1);

  return item ?? null;
}

// --- Sync engine support (native-app, Phase 2) ---

// Unlike the other *ChangedSince functions (financial-accounts.ts etc.),
// this one decrypts before returning — the native app receives plaintext
// over this authenticated HTTPS call and re-encrypts it locally under a
// password-derived key for offline storage (see the plan's Phase 2 design
// and the schema comment on users.vaultUnlockSalt). The server's own
// KEK/DEK envelope model (ADR-001) is what decrypts here; it is
// unchanged by this — this is just a second consumer of decryptVaultItem,
// the same function revealVaultItemSecret already calls.
export async function listVaultItemsChangedSince(userId: string, since: Date) {
  const rows = await db
    .select()
    .from(vaultItems)
    .where(
      and(eq(vaultItems.userId, userId), or(gt(vaultItems.updatedAt, since), gt(vaultItems.deletedAt, since))),
    );

  return rows.map((row) => {
    // A soft-deleted row's ciphertext may already be gone by the time this
    // runs (retention purge) — only decrypt when there's something to
    // decrypt; the client just needs the tombstone either way.
    const plaintext = row.deletedAt ? {} : decryptVaultItem(row, ["username", "password", "website", "notes"]);
    return {
      id: row.id,
      title: row.title,
      categoryId: row.categoryId,
      isFavorite: row.isFavorite,
      passwordChangedAt: row.passwordChangedAt,
      createdAt: row.createdAt,
      updatedAt: row.editedAt,
      deletedAt: row.deletedAt,
      username: plaintext.username ?? null,
      password: plaintext.password ?? null,
      website: plaintext.website ?? null,
      notes: plaintext.notes ?? null,
    };
  });
}

// Additive alongside createVaultItem/updateVaultItem's server actions,
// which stay as-is for the existing web path. Takes plaintext (the native
// app never holds a wrappedDek or the server's KEK) and encrypts it here
// with a fresh DEK, exactly like those actions do — see
// lib/crypto/vault-item-crypto.ts. LWW/cross-user-safety reasoning matches
// the other *FromSync functions in server/repositories/*.ts.
export async function upsertVaultItemFromSync(
  userId: string,
  id: string,
  fields: { title: string; categoryId: string | null; isFavorite: boolean; passwordChangedAt: Date | null },
  plaintext: VaultItemPlaintext,
  clientUpdatedAt: Date,
) {
  await assertOwnsReferences(userId, { vaultCategoryId: fields.categoryId });

  // The sync payload has no custom fields, so keep whatever the row already has.
  const [existing] = await db
    .select()
    .from(vaultItems)
    .where(and(eq(vaultItems.id, id), eq(vaultItems.userId, userId)))
    .limit(1);
  const customFields = existing ? decryptVaultItem(existing, ["customFields"]).customFields : undefined;

  const stamps = syncedEdit(clientUpdatedAt);
  const values = { ...fields, ...encryptVaultItem({ ...plaintext, customFields }), ...stamps };

  const [row] = await db
    .insert(vaultItems)
    .values({ id, userId, ...values })
    .onConflictDoUpdate({
      target: vaultItems.id,
      set: values,
      setWhere: and(eq(vaultItems.userId, userId), lt(vaultItems.editedAt, stamps.editedAt)),
    })
    .returning({ id: vaultItems.id });

  invalidateUserData(userId, "vault-items");
  return row;
}

// System-level, no userId scope — intentional, same exception as
// getDueRecurringRules(). Backs the retention cron job
// (app/api/cron/retention/route.ts), which permanently purges vault items
// that have sat in trash past the retention window, across every account.
export async function purgeOldTrashedVaultItems(olderThan: Date) {
  const deleted = await db
    .delete(vaultItems)
    .where(
      and(isNotNull(vaultItems.deletedAt), lt(vaultItems.deletedAt, olderThan)),
    )
    .returning({ userId: vaultItems.userId });

  for (const userId of new Set(deleted.map((row) => row.userId))) {
    invalidateUserData(userId, "vault-items");
  }
  return deleted.length;
}
