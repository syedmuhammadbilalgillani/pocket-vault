// Only same-site paths may be used as a post-login destination.
export function safeRedirectPath(value: string | null | undefined, fallback = "/dashboard"): string {
  if (!value) return fallback
  const base = "https://app.invalid"
  try {
    const url = new URL(value, base)
    if (!value.startsWith("/") || url.origin !== base) return fallback
    return url.pathname + url.search + url.hash
  } catch {
    return fallback
  }
}
