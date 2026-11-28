# Decisions

One sentence per decision not covered by CLAUDE.md.

## M0

- TypeScript is pinned to 6.0.x, not 7.x, because typescript-eslint 8 supports only TypeScript below 6.1.
- pnpm is pinned to 10.33.0 (the version installed locally) although 12.x is current; upgrading is a separate step.
- Workspace packages export their TypeScript source directly (no build step); Vite and tsx consume it as is.
- Zod is used for schemas in `packages/shared` so client and server validate the same shapes.
- Tailwind v4 keeps its configuration in CSS, so the color tokens live in `@theme` in `apps/client/src/index.css`.
- Translations are typed TypeScript modules (`apps/client/src/i18n/<locale>.ts`) with a small `t()` helper instead of an i18n library; Czech defines the keys and every other locale must provide all of them.
- The Rubik font is bundled through `@fontsource-variable/rubik` instead of loading it from Google Fonts.
- The server reads `.env` from the repo root with Node's built-in `process.loadEnvFile`, so there is no dotenv dependency.
- Postgres runs as `postgres:19-alpine` in docker compose.
- PixiJS, Jotai and Playwright are added in M1, where the city screen and the first end-to-end flow need them.
- `pnpm assets` only reports missing assets until M6, when generation through the Ludo CLI is wired up.
- ESLint forbids `Date.now()`, `new Date()`, `Math.random()` and I/O imports inside `packages/rules/src` to enforce architecture rule 4.
- Docker Postgres is published on host port 5433, so it does not collide with a locally installed Postgres on 5432.
