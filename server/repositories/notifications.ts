import "server-only";
import { and, desc, eq, gt, gte, isNull, or } from "drizzle-orm";
import { cacheUserData, invalidateUserData } from "@/lib/cache";

import { db } from "@/lib/database/connection";
import { notifications } from "@/lib/database/schema";

export async function listNotifications(userId: string) {
  "use cache";
  cacheUserData(userId, "notifications");

  return db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt));
}

export async function countUnreadNotifications(userId: string) {
  "use cache";
  cacheUserData(userId, "notifications");

  const rows = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(eq(notifications.userId, userId), isNull(notifications.readAt)),
    );
  return rows.length;
}

export async function markNotificationRead(userId: string, id: string) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));

  invalidateUserData(userId, "notifications");
}

export async function markAllNotificationsRead(userId: string) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

  invalidateUserData(userId, "notifications");
}

export async function insertNotification(
  userId: string,
  values: Pick<typeof notifications.$inferInsert, "type" | "title" | "message">,
) {
  const [row] = await db
    .insert(notifications)
    .values({ userId, ...values })
    .returning();

  invalidateUserData(userId, "notifications");
  return row;
}

// Dedup check for reminder notifications, which have no natural foreign key
// back to the recurring rule that triggered them (the notifications schema
// is generic — see roadmap 8.12). Matching on title + a recent time window
// is a heuristic, not a hard guarantee, but keeps the cron job idempotent
// enough that retries won't spam a user with the same reminder.
export async function hasRecentNotification(
  userId: string,
  title: string,
  sinceHoursAgo: number,
) {
  const since = new Date(Date.now() - sinceHoursAgo * 60 * 60 * 1000);
  const [row] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.title, title),
        gte(notifications.createdAt, since),
      ),
    )
    .limit(1);
  return !!row;
}

// --- Sync engine support (native-app) ---

// Notifications are server-authored (cron jobs, budget alerts) — the
// native app only ever pulls them and pushes back "mark read" (see
// app/api/sync/push's dedicated "markRead" op), never an upsert of
// title/message/type. No updatedAt column exists (see the schema), so
// "changed" means either newly created or newly read since the cursor.
export async function listNotificationsChangedSince(userId: string, since: Date) {
  return db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        or(gt(notifications.createdAt, since), gt(notifications.readAt, since)),
      ),
    );
}
