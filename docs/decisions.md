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

## M1

- Rates are not stored; they are derived from the house's buildings, and `settle()` advances resources piecewise, splitting time at every moment a resource runs out, so lazy computation stays exact across production chains.
- A consumer of an empty resource runs only as fast as that resource is produced, and all its consumers share the shortfall proportionally.
- Workers are assigned to buildings in construction order; the last one may be partially staffed and produces proportionally.
- Running out of bread is shown as hunger but has no other effect yet; the penalty is left for balancing in M6.
- Besides its 3 city plots, a house starts with 2 rural plots in the same quarter, because rural plots are the only source of raw resources.
- A new house joins the district with the fewest houses and gets the free plots closest to the square.
- A house can run one construction or upgrade at a time, and a building keeps producing at its old level while it is upgraded.
- Silver has no storage limit; every other resource is capped by the house's storage.
- The city layout is fixed and generated from `balance.ts` (16×16 inside the walls, cross streets, a central square, a 3-plot rural band).
- The client imports `@hradby/rules` only to show static costs and build times; the server validates every action.
- Until live updates arrive in M2, the client polls every 5 s and refreshes right after a construction is due.
- M1 has a single dev house created on first server start ("Rod Vydrů" in the city "Vranov"); the names are seed data, not UI text.
- The event queue processes due events in a timer set to the next `due_at` (no periodic tick), and each request first catches up on due events.
- Server tests run against a separate `<db>_test` database, one world per test, with test files run one after another because they share the event queue.
- End-to-end tests (`pnpm test:e2e`, Playwright) run against a freshly recreated `<db>_e2e` database and are kept out of `pnpm test` so the unit run stays fast; CI runs both.
