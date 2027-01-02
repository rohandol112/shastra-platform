# SHASTRA Web

React 19 + Vite single-page app for the SHASTRA coding platform. It follows the same stack and module layout as the Pehli Baat society web app, with OB360's ESLint rules.

## Run locally

```sh
npm install
cp .env.example .env.local
npm run dev
```

The app runs on http://localhost:3000.

| Variable            | Used by                    | Purpose                                                                                                          |
| ------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `BACKEND_URL`       | Dev server and Nginx       | API origin that `/backend/*` is forwarded to                                                                     |
| `VITE_API_BASE_URL` | Browser, set at build time | Optional. Calls the API directly instead of through `/backend`; the API must allow this origin in `CORS_ORIGINS` |

## Scripts

| Command               | Action                          |
| --------------------- | ------------------------------- |
| `npm run dev`         | Start the dev server            |
| `npm run build`       | Type-check and build to `dist/` |
| `npm run check-types` | Type-check only                 |
| `npm run lint`        | Run ESLint                      |
| `npm test`            | Run the tests                   |
| `npm run format`      | Format with Prettier            |

## Structure

```text
src/
├── routes/       route table and access guards
├── modules/      one folder per feature: pages, api.ts, queries.ts, types.ts
├── components/   shared components; ui/ holds the shadcn primitives
├── hooks/        shared hooks
└── lib/          API client, query client, formatting
```

## Conventions

- Import from `src` with the `@/` alias.
- Put API calls in the module's `api.ts`, using `request` from `@/lib/api`. Components never call the network directly.
- Read server data through React Query hooks in `queries.ts`. Use Zustand only for client state.
- Put access rules in `src/routes`, not inside pages.

## Live browser tests

Live tests read real data. The suite blocks every write except sign-in. Signed-in pages use two dedicated accounts only, `e2e.student@shastra.test` and `e2e.admin@shastra.test`. Put their passwords in `.env.e2e.local` (ignored by Git):

```sh
E2E_STUDENT_PASSWORD=
E2E_ADMIN_PASSWORD=
```

Set `E2E_LIVE_BACKEND_URL` to test a different backend.

## Deployment

- **Docker / Coolify:** the `Dockerfile` serves the build with Nginx on port `3000`, with a health check at `/health`. Set `BACKEND_URL` as a runtime variable, without a trailing slash.
- **Vercel:** `vercel.json` holds the API address, because Vercel rewrites cannot read environment variables.
