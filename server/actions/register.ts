"use server"

import { headers } from "next/headers"
import { eq } from "drizzle-orm"
import { after } from "next/server"
import { z } from "zod"

import { db } from "@/lib/database/connection"
import { users } from "@/lib/database/schema"
import { hashPassword } from "@/lib/auth/password"
import { createVerificationToken } from "@/lib/auth/verification-tokens"
import { canSendEmail, sendVerificationEmail } from "@/lib/email/send"
import { env } from "@/lib/env"
import { checkRateLimit, RATE_LIMITS } from "@/lib/auth/rate-limit"
import { maskIpAddress } from "@/lib/auth/request-info"
import { logAuditEvent } from "@/lib/auth/audit"

const registerSchema = z.object({
  email: z.string().email(),
  // Length only here; real strength feedback belongs in the vault's
  // password-strength UI (roadmap 6.2), not gatekeeping account creation.
  password: z.string().min(8, "Password must be at least 8 characters"),
  displayName: z.string().min(1).max(100).optional(),
})

export type RegisterState = {
  status: "idle" | "success" | "error"
  message?: string
}

export async function registerUser(
  _prevState: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const parsed = registerSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    displayName: formData.get("displayName") || undefined,
  })

  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input" }
  }

  const email = parsed.data.email.toLowerCase()
  const ip = maskIpAddress((await headers()).get("x-forwarded-for")?.split(",")[0]?.trim())

  if (!(await checkRateLimit(`register-ip:${ip ?? "unknown"}`, RATE_LIMITS.registrationPerIp)).allowed) {
    return { status: "error", message: "Too many attempts. Try again later." }
  }

  // Checked before creating anything, so no account is left unverifiable.
  if (!canSendEmail()) {
    return { status: "error", message: "Sign-up is unavailable right now." }
  }

  const [existing] = await db
    .select({ id: users.id, emailVerifiedAt: users.emailVerifiedAt })
    .from(users).where(eq(users.email, email)).limit(1)

  // Sent after the response, so timing and send failures don't reveal whether
  // an account exists. Registering again resends the link.
  const sendLink = (userId: string) =>
    after(async () => {
      const limit = await checkRateLimit(`verify-email:${email}`, RATE_LIMITS.verificationEmailPerAccount)
      if (!limit.allowed) return
      const token = await createVerificationToken(userId, "email_verification")
      await sendVerificationEmail(email, `${env.NEXT_PUBLIC_APP_URL}/verify-email?token=${token}`)
    })

  // Always return the same success response whether or not the email is
  // already registered, so this can't be used to enumerate accounts.
  if (!existing) {
    const passwordHash = await hashPassword(parsed.data.password)
    const [user] = await db
      .insert(users)
      .values({ email, passwordHash, displayName: parsed.data.displayName })
      .returning({ id: users.id })

    sendLink(user.id)
    await logAuditEvent({ userId: user.id, eventType: "registration.success", ipAddressMasked: ip })
  } else {
    if (!existing.emailVerifiedAt) sendLink(existing.id)
    await logAuditEvent({ eventType: "registration.duplicate", ipAddressMasked: ip, metadataRedacted: { email } })
  }

  return {
    status: "success",
    message: "Check your email to verify your account before logging in.",
  }
}
