import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core"

// Shared by every server instance and kept across restarts - see lib/auth/rate-limit.ts.
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
})
