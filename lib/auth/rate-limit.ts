import "server-only"
import { lt, sql } from "drizzle-orm"

import { db } from "@/lib/database/connection"
import { rateLimits } from "@/lib/database/schema"

// Counted in Postgres so limits survive restarts and apply across instances.
// One atomic upsert: concurrent attempts can't slip past the limit.
export async function checkRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number },
): Promise<{ allowed: boolean }> {
  const [row] = await db
    .insert(rateLimits)
    .values({ key, count: 1, resetAt: new Date(Date.now() + windowMs) })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} < now() then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} < now() then excluded.reset_at else ${rateLimits.resetAt} end`,
      },
    })
    .returning({ count: rateLimits.count })

  return { allowed: row.count <= limit }
}

export async function purgeExpiredRateLimits() {
  await db.delete(rateLimits).where(lt(rateLimits.resetAt, new Date()))
}

// Thresholds from roadmap ADR-004.
export const RATE_LIMITS = {
  loginPerAccount: { limit: 5, windowMs: 15 * 60 * 1000 },
  loginPerIp: { limit: 20, windowMs: 15 * 60 * 1000 },
  passwordResetPerAccount: { limit: 3, windowMs: 60 * 60 * 1000 },
  passwordResetPerIp: { limit: 10, windowMs: 60 * 60 * 1000 },
  verificationEmailPerAccount: { limit: 3, windowMs: 60 * 60 * 1000 },
  registrationPerIp: { limit: 5, windowMs: 60 * 60 * 1000 },
  reauthPerAccount: { limit: 5, windowMs: 15 * 60 * 1000 },
} as const
