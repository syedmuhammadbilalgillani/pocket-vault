import { addDays, addWeeks } from "date-fns"

export type RecurrenceFrequency = "daily" | "weekly" | "monthly" | "quarterly" | "yearly" | "custom"

// Month arithmetic in UTC, clamped to the target month's length. `anchorDay` is
// the day the rule was set for, so Jan 31 -> Feb 28 -> Mar 31 doesn't drift.
function addMonthsUtc(from: Date, months: number, anchorDay: number): Date {
  const next = new Date(from)
  next.setUTCDate(1)
  next.setUTCMonth(next.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
  next.setUTCDate(Math.min(anchorDay, lastDay))
  return next
}

// Occurrence math runs in UTC calendar terms, not per-user local time; the
// `users.timezone` column is not wired into generation yet.
//
// "custom" has no separate unit column in the schema, so it's treated as
// "every `interval` days".
export function computeNextOccurrence(
  from: Date,
  frequency: RecurrenceFrequency,
  interval: number,
  anchorDay: number = from.getUTCDate(),
): Date {
  const n = Math.max(1, interval)

  switch (frequency) {
    case "daily":
    case "custom":
      return addDays(from, n)
    case "weekly":
      return addWeeks(from, n)
    case "monthly":
      return addMonthsUtc(from, n, anchorDay)
    case "quarterly":
      return addMonthsUtc(from, n * 3, anchorDay)
    case "yearly":
      return addMonthsUtc(from, n * 12, anchorDay)
  }
}
