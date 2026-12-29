import { LogOut } from "lucide-react"

import { signOutUser } from "@/server/actions/sign-out"
import { Button } from "@/components/ui/button"

export function SignOutButton({ className }: { className?: string }) {
  return (
    <form action={signOutUser}>
      <Button type="submit" variant="ghost" size="sm" className={className}>
        <LogOut />
        <span className="group-data-[collapsible=icon]:hidden">Sign out</span>
      </Button>
    </form>
  )
}
