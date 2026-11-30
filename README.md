# Chat

End-to-end encrypted chat for the web.

| Path            | What it is                                                       |
| --------------- | ---------------------------------------------------------------- |
| `apps/web`      | Vite + Solid 2 + Solid Router. Static files.                     |
| `apps/api`      | Hono + Drizzle + Postgres. Accounts, ciphertext and public keys. |
| `packages/core` | Crypto, trust, sync and outbox. No framework.                    |

## Develop

Needs Node 24.7+ and Bun 1.4.5. Copy `.env.example` to `.env` and fill it in.

    bun install
    bun d            # web on :5173, API on the port in API_ORIGIN
    bun b            # build both apps
    bun run test
    bun run typecheck
    bun l            # oxlint, type-aware
    bun f            # oxfmt: format, sort imports and Tailwind classes

Import with `@/` inside `apps/web` and `apps/api`, and with `@chat/core/` for
anything in `packages/core`. Relative imports fail the lint.

For Google or GitHub sign-in, the callback registered with the provider must be
`API_ORIGIN/login/<provider>/callback`.

## Deploy to Vercel

Two projects from this repository, with these root directories and domains:

Deploy the repository root as one Vercel project using Node.js 24.x. The
root build serves the Solid app and routes `/api` to the Hono function. Keep
the existing production hostname to preserve browser keys and passkeys.
Enable Vercel system environment variables so the API can resolve its origin.

Set the server variables from `.env.example` in Vercel. The build uses the
public Pusher key and cluster from those settings and accepts the legacy
`NEXT_PUBLIC_PUSHER_APP_KEY` and `NEXT_PUBLIC_PUSHER_APP_CLUSTER` names.
Give previews their own database. Register the preview callback URLs if
testing OAuth there. Production keeps `/login/google/callback` and
`/login/github/callback` on the production hostname.

## Database

Back up first. For an existing database apply only
`apps/api/migrations/0001_vite_hono.sql`, before deploying the API. For an empty
one apply `0000_baseline.sql` and then `0001_vite_hono.sql`.
