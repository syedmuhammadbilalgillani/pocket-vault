import assert from "node:assert"

import { safeRedirectPath } from "@/lib/auth/safe-redirect"
import { csvEscape } from "@/lib/csv"
import { syncedEdit, toWire } from "@/lib/database/edit-stamps"
import { computeNextOccurrence } from "@/lib/recurring/next-occurrence"

assert.strictEqual(safeRedirectPath("/vault?q=a"), "/vault?q=a")
for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", null]) {
  assert.strictEqual(safeRedirectPath(bad), "/dashboard", String(bad))
}
console.log("[ok] redirect stays on this site")

assert.strictEqual(csvEscape("=1+1"), "'=1+1")
assert.strictEqual(csvEscape("-500.00"), "-500.00")
assert.strictEqual(csvEscape('a,"b"'), '"a,""b"""')
console.log("[ok] csv formula and quoting")

const future = new Date(Date.now() + 86_400_000)
const stamps = syncedEdit(future)
assert.ok(stamps.editedAt <= stamps.updatedAt, "a fast client clock must be clamped")
const past = new Date("2020-01-01T00:00:00Z")
assert.strictEqual(syncedEdit(past).editedAt.getTime(), past.getTime())
assert.ok(syncedEdit(past).updatedAt > past, "the pull cursor must use server time")
assert.deepStrictEqual(toWire({ id: 1, editedAt: past, updatedAt: future }), { id: 1, updatedAt: past })
console.log("[ok] sync timestamps")

const feb = computeNextOccurrence(new Date("2026-01-31T00:00:00Z"), "monthly", 1, 31)
const mar = computeNextOccurrence(feb, "monthly", 1, 31)
assert.strictEqual(mar.toISOString().slice(0, 10), "2026-03-31")
console.log("[ok] no month-end drift")

console.log("\nAll helper checks passed.")
