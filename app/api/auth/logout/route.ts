import { NextRequest, NextResponse } from "next/server"

import { revokeSessionByToken } from "@/lib/auth/session-store"
import { corsPreflight, withCors } from "@/lib/cors"

export function OPTIONS() {
  return corsPreflight()
}

// Native-app sign-out: revokes the bearer token sent with the request.
export async function POST(request: NextRequest) {
  const header = request.headers.get("authorization")
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null
  if (!token) return withCors(NextResponse.json({ error: "Missing bearer token" }, { status: 401 }))

  await revokeSessionByToken(token)
  return withCors(NextResponse.json({ success: true }))
}
