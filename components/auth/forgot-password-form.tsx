"use client"

import { useActionState } from "react"
import Link from "next/link"

import { requestPasswordReset, type PasswordResetState } from "@/server/actions/password-reset"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field, FieldGroup, FieldLabel, FieldError } from "@/components/ui/field"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

const initialState: PasswordResetState = { status: "idle" }

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState(requestPasswordReset, initialState)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reset your password</CardTitle>
        <CardDescription>
          {state.status === "success" ? state.message : "We'll email you a link to choose a new one."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {state.status !== "success" && (
          <form action={formAction}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input id="email" name="email" type="email" autoComplete="email" required />
              </Field>
              {state.status === "error" && <FieldError errors={[{ message: state.message }]} />}
              <Button type="submit" disabled={pending} className="w-full">
                {pending ? "Sending..." : "Send reset link"}
              </Button>
            </FieldGroup>
          </form>
        )}
        <p className="mt-4 text-center text-sm">
          <Link href="/login" className="text-primary underline-offset-4 hover:underline">
            Back to login
          </Link>
        </p>
      </CardContent>
    </Card>
  )
}
