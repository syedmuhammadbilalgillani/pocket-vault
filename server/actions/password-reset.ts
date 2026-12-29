"use server"

import { eq } from "drizzle-orm"
import { headers } from "next/headers"
import { after } from "next/server"
import { z } from "zod"

import { db } from "@/lib/database/connection"
import { sessions, users } from "@/lib/database/schema"
import { hashPassword } from "@/lib/auth/password"
import { consumeVerificationToken, createVerificationToken } from "@/lib/auth/verification-tokens"
import { checkRateLimit, RATE_LIMITS } from "@/lib/auth/rate-limit"
import { maskIpAddress } from "@/lib/auth/request-info"
import { logAuditEvent } from "@/lib/auth/audit"
import { canSendEmail, sendPasswordResetEmail } from "@/lib/email/send"
import { env } from "@/lib/env"

export type PasswordResetState = { status: "idle" | "success" | "error"; message?: string }

export async function requestPasswordReset(
  _prevState: PasswordResetState,
  formData: FormData,
): Promise<PasswordResetState> {
  const parsed = z.string().email().safeParse(formData.get("email"))
  if (!parsed.success) return { status: "error", message: "Enter a valid email address" }
  if (!canSendEmail()) return { status: "error", message: "Password reset is unavailable right now." }

  const email = parsed.data.toLowerCase()
  const ip = maskIpAddress((await headers()).get("x-forwarded-for")?.split(",")[0]?.trim())

  const allowed =
    (await checkRateLimit(`reset-ip:${ip ?? "unknown"}`, RATE_LIMITS.passwordResetPerIp)).allowed &&
    (await checkRateLimit(`reset:${email}`, RATE_LIMITS.passwordResetPerAccount)).allowed
  if (!allowed) return { status: "error", message: "Too many attempts. Try again later." }

  // Done after the response so timing doesn't reveal whether the account exists.
  after(async () => {
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1)
    if (!user) return
    const token = await createVerificationToken(user.id, "password_reset")
    await sendPasswordResetEmail(email, `${env.NEXT_PUBLIC_APP_URL}/reset-password?token=${token}`)
    await logAuditEvent({ userId: user.id, eventType: "password_reset.requested", ipAddressMasked: ip })
  })

  return { status: "success", message: "If that account exists, a reset link is on its way." }
}

export async function resetPassword(
  _prevState: PasswordResetState,
  formData: FormData,
): Promise<PasswordResetState> {
  const password = z.string().min(8).safeParse(formData.get("password"))
  if (!password.success) return { status: "error", message: "Password must be at least 8 characters" }

  const userId = await consumeVerificationToken(String(formData.get("token") ?? ""), "password_reset")
  if (!userId) return { status: "error", message: "This link is invalid or has expired." }

  const now = new Date()
  const passwordHash = await hashPassword(password.data)
  const [user] = await db.select({ verifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, userId))

  // Following the emailed link also proves the address. Every session is ended.
  await db.batch([
    db
      .update(users)
      .set({ passwordHash, emailVerifiedAt: user?.verifiedAt ?? now, updatedAt: now })
      .where(eq(users.id, userId)),
    db.update(sessions).set({ revokedAt: now }).where(eq(sessions.userId, userId)),
  ])
  await logAuditEvent({ userId, eventType: "password_reset.completed" })

  return { status: "success", message: "Password changed. You can log in with it now." }
}
