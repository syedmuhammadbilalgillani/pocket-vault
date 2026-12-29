# Pocket Vault

Password vault and expense tracker. Next.js 16.5 (Cache Components), Postgres on Neon, Drizzle.

## Setup

```bash
pnpm install
cp .env.example .env   # then fill it in
pnpm db:migrate
pnpm dev
```

Production also needs `RESEND_API_KEY` and `EMAIL_FROM` for sign-up and password-reset email.

## Checks

```bash
pnpm test
pnpm lint
pnpm build
```

## Caching

Database reads are cached per user with `use cache` (see `lib/cache.ts`), and writes expire the
matching tags. Vault items are never cached. Never invalidate during a render.

The cache is in memory on each server instance. With several instances, and a host that doesn't
share tag invalidations between them, another instance can show older data until its entry
refreshes (it revalidates after 60 seconds and expires after an hour).
