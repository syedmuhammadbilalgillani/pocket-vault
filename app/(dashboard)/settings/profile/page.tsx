import { Suspense } from "react"
import Link from "next/link"

import { requireUser } from "@/lib/auth/require-user"
import { SignOutButton } from "@/components/auth/sign-out-button"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

export default function ProfileSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-48 w-full max-w-lg" />}>
      <ProfileSettingsContent />
    </Suspense>
  )
}

async function ProfileSettingsContent() {
  const user = await requireUser()

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <h1 className="font-heading text-xl font-semibold">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>{user.name || "Your account"}</CardTitle>
          <CardDescription>{user.email}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/accounts">Accounts</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/data">Data and export</Link>
          </Button>
          <SignOutButton />
        </CardContent>
      </Card>
    </div>
  )
}
