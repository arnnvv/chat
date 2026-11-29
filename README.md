# Chat

End-to-end encrypted chat for the web.

| Path            | What it is                                                       |
| --------------- | ---------------------------------------------------------------- |
| `apps/web`      | Vite + React + TanStack Router. Static files.                    |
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

| Project | Root directory | Domain            | Environment variables |
| ------- | -------------- | ----------------- | --------------------- |
| web     | `apps/web`     | `app.example.com` | the `VITE_*` ones     |
| api     | `apps/api`     | `api.example.com` | all the others        |

- The two must be different subdomains of one domain you own. Never proxy the
  API through the web domain: its responses would run with access to the keys.
- Existing users' keys and passkeys belong to the web origin. Keep its address.
- Set `APP_ORIGIN`, `API_ORIGIN` and `VITE_API_ORIGIN` to the https origins.
- OAuth callbacks: `API_ORIGIN/login/google/callback` and `.../github/callback`.
- Set Node to 24.x. Give previews their own domain and database.

## Database

Back up first. For an existing database apply only
`apps/api/migrations/0001_vite_hono.sql`, before deploying the API. For an empty
one apply `0000_baseline.sql` and then `0001_vite_hono.sql`.
