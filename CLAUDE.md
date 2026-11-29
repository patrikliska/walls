# Hradby

A browser-based city-building strategy game with war. A player does not build their own village. They build a district inside a shared city of up to 50 players, and cities fight other cities. "Hradby" (Czech for "city walls") is a working title.

This file is the brief for Claude Code. All development goes through you: code, tests, migrations, asset generation. The project owner (Patrik) decides on game design and on whether he likes the result.

## How to work

- Talk to the owner in Czech, briefly. Write code, identifiers, commits and comments in English.
- In-game text is Czech and lives in translation files, never hard-coded in components. Keep the structure ready for more languages.
- Work through the milestones below in order. One milestone is one branch and one PR. Do not start the next one until the previous one passes its tests.
- Before you call a task done, always run `pnpm typecheck`, `pnpm lint` and `pnpm test`. A task with a failing test is not done.
- Check library versions before installing (current stable). Do not rely on what you remember.
- Record every decision this file does not cover (a new dependency, an architecture change, an interpretation of the rules) as one sentence in `docs/decisions.md`.
- When the game rules leave something open, pick the simplest option, record it in `docs/decisions.md` and carry on. Stop and ask only when the choice would mean rewriting a finished milestone.
- Never commit secrets. They belong in `.env`; the repo holds only `.env.example`.

## Glossary

Use the English term in code and the Czech term in the UI.

| Code | UI (Czech) | Meaning |
| --- | --- | --- |
| house | rod | One player's family. The unit of ownership and voting. |
| retinue | družina | A house's own soldiers. |
| district | čtvrť | One of the four quarters of a city. |
| plot | parcela | A buildable cell. City plots are inside the walls, rural plots outside. |
| council | rada | All houses of a city voting on shared matters. |
| treasury | pokladna | The city's shared funds, filled by tax. |
| campaign | tažení | An attack on another city approved by the council. |
| siege | obléhání | The battle at the target city. |
| sortie | výpad | Defenders attacking out of a besieged city. |
| vassal | vazal | A defeated city that pays tribute. |
| tribute | tribut | Daily payment from a vassal to its overlord. |
| world | svět | One independent game instance, lasting one season. |

## Stack

- Monorepo: pnpm workspaces, TypeScript everywhere, strict mode.
- Client: React + Vite, PixiJS for the city map, Jotai for state, Tailwind for UI.
- Server: Node, Fastify, WebSocket for pushing changes, PostgreSQL, Drizzle ORM with drizzle-kit for migrations.
- Tests: Vitest for rules and server, Playwright for a few end-to-end flows.
- Local development: `docker compose` with Postgres.

### Layout

```
apps/client        React client
apps/server        API, WebSocket, event queue
packages/rules     pure game rules, no I/O
packages/shared    types and schemas shared by client and server
packages/sim       headless simulator with bots
assets/            manifest and generated assets
docs/              game-design.md, decisions.md
```

### Commands (set these up in M0)

```
pnpm dev          client + server + database
pnpm test         all tests
pnpm typecheck
pnpm lint
pnpm db:migrate
pnpm sim          simulate a season with bots
pnpm assets       generate missing assets from the manifest
```

## Architecture rules

Do not break these without an entry in `docs/decisions.md` and the owner's agreement.

1. **The server is the authority.** The client never computes the outcome of an action; it only displays it. Every action is validated on the server.
2. **No tick.** Anything that takes time is an event in a queue (`scheduled_events` with `due_at`): a building finishing, an army arriving, a vote closing. The server does work only when something happens.
3. **Resources are computed lazily.** Store the amount, the production rate and the time of the last change. Compute the current amount on read, or when the rate changes.
4. **Rules are pure functions** in `packages/rules`. No database access, no `Date.now()`, no `Math.random()`. Time and the random seed come in as parameters. The same input always gives the same output.
5. **All game constants live in one place**, `packages/rules/src/balance.ts`. No number that affects gameplay may appear anywhere else.
6. **A siege is a deterministic simulation** with a seed that returns a log of what happened. The client only replays the log.
7. **Every row of game data has a `world_id`.** Worlds are independent, and a new one is created after each season.
8. **Never edit an applied migration.** Always add a new one.

## Game rules

All numbers are first guesses. Balancing happens in M6 with the simulator.

### City

- A city has walls with four gates, a central square and four districts. Inside the walls, plots sit on a grid.
- A city holds up to 50 houses. Each house starts with 3 plots in one district, one home and a small retinue.
- Space inside the walls is limited. Further plots are granted by the council or bought from other houses.
- Outside the walls are rural plots for raw resources. During a siege they have no protection.

### House buildings

- Rural: field (grain), sawmill (wood), quarry (stone), mine (ore).
- City: home (residents), mill (grain → flour), bakery (flour → bread), smelter (ore → iron), armory (iron → weapons), warehouse.
- Residents from homes are the workers for workshops and the men for the retinue. They eat bread.
- Building and upgrading take minutes to hours and cost resources.
- One house cannot build everything. Specialization and trade are intended.

### Shared buildings

- Walls and gates (with levels), town hall, granary, market, barracks.
- Paid for from the treasury. The treasury is filled by a tax on production, 15% by default.

### Market

- Houses post buy and sell orders priced in silver. Players set the prices.

### Council

- Each house has one vote (from M7: votes weighted by influence, see `docs/game-design.md`). The council votes on: spending from the treasury, the tax rate, granting plots, alliances, campaigns, accepting peace.
- Provisional rule: a majority of votes cast decides, a vote lasts 4 hours (15 minutes during a siege), and quorum is 20% of houses.

### War

- The council approves a campaign. Each house decides for itself how many men of its retinue to send. Loot is split by contribution.
- The march takes hours, depending on distance. The target city sees the attack from the moment the army sets out.
- The attacker picks a gate. The siege plays out on the real layout of the city: first the rural plots at that gate, then the gate, then the buildings closest to it.
- During a siege a house decides where its retinue stands (wall, gate, firefighting) and whether it joins a sortie.
- A defeated city is not destroyed. It becomes a vassal, pays daily tribute and can revolt.

### Season

- A season lasts 8 weeks (from M7: 8 weeks of game time, 14 real days). The city with the most vassals wins. Inside a city, houses are ranked by what they contributed in production and in battle. Then the world restarts.

### Open questions

Do not settle these yourself. Just avoid building anything that locks them in:

- What a house can do when the council majority keeps outvoting it.
- How to stop inactive houses from blocking a city.
- Monetization. The only fixed point is that gameplay advantage is never sold.

## Look

The main screen follows the design the owner approved on 2026-11-29 (M10): the interface is made of the map's own materials, dark wood for bars, rails and map buttons, parchment for panels.

- The city plan fills the screen, in isometric view (the owner changed this from a top-down view on 2026-11-28), so a player sees their settlement grow: buildings have height and get bigger with each level. Roofs: your own in red, other houses' in brown and grey, shared ones in blue with a gold ridge line. The map opens on the player's own district; it can be dragged and zoomed.
- Top: a wooden bar with the house's arms, the game name, the city and the house, the resources as icons with amount and hourly change (what runs out in red), the city's state (peace or siege), the council's seal with the votes waiting and a menu.
- On a computer: a parchment panel on the right over the map, with a wooden rail of tab icons (district, market, council, war, influence, loans, city). The district shows its buildings as tiles with their pictures from the map and level pips. Choosing a plot opens its card over the map next to it, with its cost and one main action. During a siege, the siege status goes on top of the panel.
- On a phone: the map fills the height, a bar of five icons at the bottom (district, market, council, war, more) and the panel as a sheet rising over the map; a chosen plot's card goes in the sheet.
- Bottom of the map: a wooden strip with the house's production chain in peace, and the state of the defense during a siege.

Colors (tokens in `apps/client/src/index.css`): parchment `#F5ECD6` with edges `#C9B088`, ink `#2A1E14`, secondary ink `#6E5B45`, wood `#3A2919` to `#6B4A2E`, own buildings and primary actions `#C23B22`, shared buildings and council `#2F4A6B` with gold `#D9A82E`, danger `#8C1D18`. Fonts: Rubik for the interface, Alegreya for titles. Keep the colors as tokens in the Tailwind config.

Controls are at least 44 px tall, and the interface has to work at phone width.

## Assets

- Until M6, use only placeholders drawn in code. Do not generate images earlier.
- Generation goes through an image API paid per image: OpenAI GPT Image by default, Recraft as the alternative (the owner chose this over a Ludo subscription on 2026-11-28). The owner creates the accounts and puts the API keys in `.env`.
- `assets/manifest.json` is the single source of truth: id, type, prompt, size, target path. `pnpm assets` generates only what is missing.
- The shared style description sits in the manifest once and is added to every prompt.
- Before generating the full set, make 10 buildings as a trial (`pnpm assets --trial`) and have the owner confirm they hold one consistent style; then set `trialApproved` in the manifest.

## Milestones

- **M0 Skeleton.** Monorepo, the commands above, docker compose, CI, an empty client and server, one test in each package. Copy the Game rules section into `docs/game-design.md` and maintain it there from then on.
- **M1 One house in one city.** No accounts, a single dev player. Plots, building, production chains, lazy resources, the event queue. The city screen as described under Look.
- **M2 Many houses.** Accounts and login, several players in one city, the market, tax and treasury, live updates over WebSocket.
- **M3 Council.** Proposals, voting, carrying out the result, shared buildings paid from the treasury.
- **M4 War.** Retinues, campaigns, marching, the siege simulation with its log, replay in the client, vassalage and tribute.
- **M5 World.** A regional map with several cities, founding cities, the season and its final ranking.
- **M6 Balance and art.** Bots in `packages/sim`, full-season simulations, tuning `balance.ts`. Asset generation.
- **M7 Influence and tempo** (agreed with the owner on 2026-11-29). A 14-day season (game time runs 4× faster). Each house's influence in its city (property and shares), council votes weighted by influence, NPC houses whose shares are traded on the market (the exchange), takeover of an NPC house, the town hall's effect, and a lord of the city with its costs and the opposition's conspiracy. Rules in `docs/game-design.md`.
- **M8 Less crowded map, debts, territory and exiles.** First (agreed 2026-11-29, the map looked too crowded): building sprites grow with their level (a small cottage at level 1 with a yard around it, the full plot at level 5). Then loans with collateral, the city map coloured by domains with neighbouring plots of one house drawn as one estate (a shared yard and a banner with the house's coat of arms; the owner turned down fences on 2026-11-29), exile from a city, camps of exiles, and the grudge of the exiled against the city that drove them out. Every city, camps included, starts without walls and builds a palisade, stone walls and a moat (the owner's call on 2026-11-29).
- **M9 City blocks.** A new city layout for new worlds: plots in blocks of 3×3 separated by narrow lanes (paved, lanterns, trees), the walled area enlarged from 16×16 to about 20×20 so there are still plots for 50 houses. Show it in the art preview before deciding the numbers.
- **M10 New UI** (asked by the owner on 2026-11-29: the web UI is poor, does not match the map and is hard to find one's way in). Redesign the panels and controls to match the map's cartoon art (materials, colours, the houses' coats of arms) and rework them for clarity: less text, a clear hierarchy, the main actions at hand, still usable at phone width. Show the design in a preview artifact for the owner's verdict before coding it.

Start with M0.
