"use server";

import { requireUser } from "@/lib/auth/require-user";
import {
  markNotificationRead,
  markAllNotificationsRead,
} from "@/server/repositories/notifications";

export async function markRead(id: string) {
  const user = await requireUser();
  await markNotificationRead(user.id, id);
}

export async function markAllRead() {
  const user = await requireUser();
  await markAllNotificationsRead(user.id);
}
