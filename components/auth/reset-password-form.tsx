"use client"

import { useActionState } from "react"
import Link from "next/link"

import { resetPassword, type PasswordResetState } from "@/server/actions/password-reset"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

const initialState: PasswordResetState = { status: "idle" }

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(resetPassword, initialState)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Choose a new password</CardTitle>
        <CardDescription>
          {state.status === "success" ? state.message : "This signs you out on every device."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {state.status === "success" ? (
          <Button asChild className="w-full">
            <Link href="/login">Go to login</Link>
          </Button>
        ) : (
          <form action={formAction}>
            <input type="hidden" name="token" value={token} />
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="password">New password</FieldLabel>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </Field>
              {state.status === "error" && <FieldError errors={[{ message: state.message }]} />}
              <Button type="submit" disabled={pending} className="w-full">
                {pending ? "Saving..." : "Change password"}
              </Button>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
