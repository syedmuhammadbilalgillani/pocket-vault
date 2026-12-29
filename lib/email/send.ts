import "server-only"

// Sends through Resend (https://resend.com) when RESEND_API_KEY and EMAIL_FROM
// are set. Without them, development logs the message and production refuses.
export function canSendEmail(): boolean {
  if (process.env.NODE_ENV !== "production") return true
  return !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM)
}

export async function sendEmail({ to, subject, text }: { to: string; subject: string; text: string }) {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.EMAIL_FROM

  if (apiKey && from) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, text }),
    })
    if (!response.ok) throw new Error(`Email provider returned ${response.status}`)
    return
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Email is not configured: set RESEND_API_KEY and EMAIL_FROM")
  }
  console.log(`[email:dev] to=${to} subject="${subject}"\n${text}`)
}

export function sendVerificationEmail(to: string, verifyUrl: string) {
  return sendEmail({
    to,
    subject: "Verify your Pocket Vault email",
    text: `Confirm your email address: ${verifyUrl}\n\nThis link expires in 24 hours.`,
  })
}

export function sendPasswordResetEmail(to: string, resetUrl: string) {
  return sendEmail({
    to,
    subject: "Reset your Pocket Vault password",
    text: `Reset your password: ${resetUrl}\n\nThis link expires in 1 hour. If you didn't request this, you can ignore this email.`,
  })
}
