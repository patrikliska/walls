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

## M2

- Accounts are username and password only (scrypt from Node's crypto, no extra dependency); sessions are random tokens in an httpOnly cookie, stored as SHA-256 hashes in `sessions`.
- Users and sessions are not game data and have no `world_id`; a house links a user to a world, one house per user per world.
- A new player joins the oldest city of the current world that has room; when all are full a new city is created with a placeholder name (founding cities comes in M5).
- Houses without a user (the M1 dev house, later bots) are allowed: `houses.user_id` is nullable.
- Tax is taken from every building output, intermediate goods included, at the city's rate, and goes to the treasury in kind; the cascade through production chains is left for balancing in M6.
- Tax accrues lazily inside `settle()` and moves into `cities.treasury` whenever a house is saved; the treasury shown to players adds every house's unsaved tax on read.
- The treasury has no storage limit for now (the granary arrives with shared buildings in M3).
- Each city has its own market; it does not need a market building until shared buildings exist in M3.
- Market prices are whole silver per unit; silver itself is not traded.
- Placing an order locks its goods (sell) or silver at the order's price (buy); a trade happens at the waiting order's price, and the buyer gets back the silver locked above it.
- Orders of the same house never match each other.
- Goods bought beyond storage capacity are lost, the same as production beyond capacity.
- Every state-changing transaction locks the city row first and its houses after (sorted by id), which serializes a city's actions and rules out deadlocks.
- Live updates are invalidation messages ("market changed", "house changed") over WebSocket and the client fetches what it needs; the hub is in-process, so several server instances would need Postgres LISTEN/NOTIFY.
- The client no longer polls; between updates it moves displayed amounts forward with the server's rates (display only) and refetches when the server says the rates change (`nextChangeAt`) or a construction finishes.
- There is no rate limiting on login yet; it belongs with deployment.

## Isometric map

- At the owner's request the city map is isometric instead of top-down (2:1 diamonds); the change is only in the client, the grid, rules and server stay the same.
- Building shapes and heights are placeholder geometry in `apps/client/src/map/style.ts`; they are visual, not gameplay constants, so they live in the client and not in `balance.ts`.
- The map opens zoomed on the player's own district; drag pans, the wheel and the +/− buttons zoom (no pinch gesture yet), and ⤢ shows the whole city.
- PixiJS drawing and the camera live in a plain `MapView` class outside React; React only creates it and passes new state in.

## M3

- M3 council proposals cover building and upgrading shared buildings, raising walls or a gate, the tax rate, granting a free plot to a house and giving a house goods from the treasury; alliances, campaigns and peace arrive with war, and the proposal model is a tagged union so they can be added.
- Shared buildings (town hall, granary, market, barracks) stand on free city plots chosen in the proposal; walls and the four gates are levels on the city, not plots.
- Shared buildings have no effect yet; their effects arrive with the systems that use them (walls, gates, barracks and granary in the siege of M4; market and town hall are still open).
- A city runs one shared construction at a time (buildings and fortifications together).
- The proposer does not vote automatically.
- A house may change its vote until the vote closes; a vote closes early once every house has voted, because the result can no longer change.
- A passed proposal is carried out at the close in a savepoint; if it cannot be (for example the treasury is short), it is marked failed and nothing is spent.
- The treasury is checked only when a proposal passes, not when it is made; the proposal shows its expected cost.
- Before spending from the treasury or changing the tax, every house of the city is settled up to now so all owed tax is in the treasury and the old rate applies up to that moment.
- Tax rates are whole percents from 0 to 50.
- Fortification costs scale from the start level: raising walls or a gate from level 1 to 2 costs the base price.

## M4

- A world starts with two cities (`BALANCE.world.startingCities`), and the server adds missing ones to an existing world on start, so a city has someone to fight before founding cities arrives in M5.
- A new player may pick a city on the join screen; without a choice they join the oldest city with room, as before.
- Until the regional map of M5, cities stand on a square spiral in the order they were founded, `citySpacing` leagues apart; the position is computed, not stored, and a march takes distance divided by `marchLeaguesPerHour`.
- Recruiting turns a free resident into a man of the retinue for 2 weapons and takes no time; dismissing is free and returns no weapons.
- Men away on a campaign are kept in `houses.retinue_away`; they neither work nor defend.
- A passed campaign musters for 30 minutes while houses pledge men (and may change the pledge); at departure each pledge is capped by the men the house has at home, and a campaign without men is disbanded.
- A city leads one campaign at a time (until its army is home), and a city faces at most one army at a time (mustering, marching or besieging).
- The gate is chosen in the campaign proposal, so the council votes on it.
- A siege lasts 1 hour from the army's arrival; the assault is simulated once at its end with the posts and sortie choices of that moment, and council votes in the besieged city last 15 minutes meanwhile.
- Each house puts its whole retinue on one post (wall, gate or firefighting) and decides whether all of it joins the sortie; the default is the wall without a sortie.
- The simulation runs the sortie first, then ravages every rural building at the attacked gate, then assaults the gate, then fights inside where attackers set the buildings nearest the gate on fire; the attackers withdraw below 25% of their men or after 30 assault rounds.
- Losses of a round are spread over the houses in proportion to their men (largest remainder), so the simulation stays deterministic for a given seed.
- A building the attackers reach loses one level; a level-1 building or one still under construction is razed, and its plot stays with its owner.
- Barracks add 10% strength per level to every man of their city, attacking or defending; walls strengthen men on the wall; a gate's level sets how much battering it takes; granaries keep 200 of each resource per level safe from loot and tribute.
- The victors take 30% of the defeated city's treasury (above what its granaries protect) and split it by the men each house sent; houses' own stores are not plundered.
- A defeated city becomes the attacker's vassal (replacing any earlier overlord) and pays 10% of its treasury every 24 hours from the conquest, through a chain of `tribute_due` events.
- A vassal revolts by winning a campaign against its overlord, which frees it without making the overlord its vassal; a city cannot campaign against its own vassal.
- Accepting peace is a proposal of the besieged city: it becomes a vassal at once, without a battle or loot, and the army marches home whole.
- Accepted peace and tribute touch two cities, so they run as events that lock both cities in id order, like the assault.
- Alliances move to M5, where cities meet on the regional map.
- The siege log is stored on the campaign; the replay shows the besieged city as it is now, with the army, fires and put-out fires drawn from the log.
- During a siege the bottom strip shows the defense instead of the production chain, and the siege status sits on top of the right panel from the moment an army sets out.
- Live updates have a `war` topic, and an event handler may return one change per affected city.

## M5

- The regional map has a fixed set of 25 sites on the square spiral of M4; a city stores its site, and the migration gave existing cities sites in the order they were founded.
- The regional map is an SVG overview in the main area (switch Město / Kraj); the city plan stays in PixiJS.
- A player founds a city instead of joining one: they pick a free site and a name, and their house becomes the city's first; houses never move between cities, so only new players found cities.
- City names are 2 to 30 characters and unique within a world, ignoring case; founding and automatic city creation lock the world row so two cities never race for a site.
- A city founded by a player cannot be attacked for 2 days; the starting cities of a world have no such protection.
- When every city is full and nobody chooses, a new city is still created automatically on the first free site; when no site is left, joining fails with `world_full`.
- An alliance needs both councils: one city's vote makes an offer, the other city's vote accepts it; either city's council can end it at once, and allies cannot campaign against each other (no other effect yet).
- A house's season score is its production (every unit its buildings produced, tax included, intermediate goods too) plus 50 per man it put into a battle, attacking or defending; peace without a battle counts nothing.
- Cities rank by vassals, then by the sum of their houses' scores, then by the older site.
- The season ends by a `season_end` event at the world's `ends_at`: every house is settled, the final ranking is stored on the world, the old world's pending events are cancelled, and a new world with the starting cities begins at once.
- The current world is always the newest one; players have to join the new world (or found a city in it) after a season, and the join screen shows the previous season's winner.
- Worlds created before M5 get their season end scheduled on the next server start.
- Founding and joining lock the world row with FOR NO KEY UPDATE, because FOR UPDATE would block every insert that references the world.

## M6

- Images are generated through per-image APIs instead of a Ludo subscription (owner's decision): OpenAI GPT Image (`gpt-image-2.5-sunburst`, transparent PNG) by default, Recraft (`recraftv4_1`, background removed afterwards) as the alternative; `pnpm assets` calls them with plain `fetch`, no SDK dependency.
- Style consistency: the manifest names an anchor asset that is generated first; every other image gets it as a reference (OpenAI edits endpoint, Recraft custom style).
- The map is isometric, so the manifest style describes an isometric building on its plot, seen from the south-east like the code-drawn map.
- Roof colors cannot be recolored reliably in generated art, so house buildings get three roof variants (own red, brown, grey) and shared buildings one (blue with a gold ridge); fields and quarries have no roof and one variant: 150 images in total.
- Art style: stylized chunky cartoon 3D (owner's choice out of eight style samples on 2026-11-28); every building type has its own silhouette in its prompt and the reference image passes on the style only, because with a shared reference the first trial made workshops look like the same house.
- `pnpm assets --trial` writes the 10 trial buildings to `assets/trial/<provider>/` (not committed); the full set is generated only after `trialApproved` is set in the manifest.
- The owner approved the cartoon 3D trial on 2026-11-28 and asked for the walls, gates and map first; `pnpm assets --type=…` generates one kind of asset at a time, and the approved trial images were copied to their final paths instead of being generated again.
- The ground is drawn as textured areas (meadow, a lawn inside the walls, roads, streets, the square): top-down textures mapped into the isometric view with an affine matrix and repeated mirrored, so the copies meet without a seam. The owner found the first, detailed textures too busy, so ground textures are prompted calm and low in contrast and the plot grid is drawn as soft light lines.
- Walls are seamless tiles, one per level, generated as a painted section with the gate of the same level as reference so they match its wall stubs. The asset pipeline (`align: "wall-tile"`) levels the section's foot, cuts out the stretch between its painted ends that best repeats (whole merlons) and cross-fades its end into its start; the client repeats the tile along each run of wall, sheared to the isometric slope and mirrored along the y axis, one piece per cell for depth sorting, with the ends reaching under the towers and gates. (A masonry texture on code-drawn blocks was tried first, then whole sections laid end to end; the owner found the first ugly and the joints of the second visible.)
- Gates and corner towers are sprites, one per level, gates mirrored for the walls along the other axis.
- After the owner found the separately generated pieces did not fit together (2026-11-28), concept art of the whole city ("living valley", `assets/reference/concept-valley.png`, chosen by the owner) became the style reference for every new asset (`referencePath` in the manifest), so buildings, trees and decor share its look; buildings are generated standing directly on the ground (no soil slab), only with red roofs and blue shared roofs, and the brown and grey variants are recolored copies (`derive` in the manifest, hue-selective so timber keeps its color, grey kept warm so it never reads as shared blue).
- The map surrounds the city with a procedurally placed forest (deterministic hash, clearings and groves), roads running on out of the map, soft meadow patches, a moat with bridges and reeds, contact shadows, trodden-earth yards under buildings, a fountain with stalls and lanterns on the square and a light vignette; the plot grid is shown only for the house's own plots and under the pointer. Building sprites are mirrored by plot hash against repetition and shared buildings stand 15% bigger.
- Wall tiles are generated as long sections with small even merlons, following their gate's painted wall stubs (`referenceNote`), and stand as tall as those stubs; the gate sorts above the wall cells beside it. The stubs still stood out over the wall, so the gates were then redrawn from themselves without them (the stubbed originals are kept in `assets/reference/gates/` as the reference both gates and walls follow): a gatehouse now ends at its towers and the wall runs into them; gates are sized by height, since their widths differ, and set back a little so their tower faces stand in the wall's plane. Gates are no longer placed by numbers tuned by eye: the client measures the bottom corners of the two towers' front faces in each gate image (`measure.ts`) and maps them exactly onto grid points worked out from the layout (towers spanning `GATE_SPRITE.span` cells, centred on the road, in front of the wall's face), and the wall runs end at those points: into the left tower, which hides the wall behind it, and out from the right tower's side, drawn over the gate. `preview.html?scene=gates` shows every gate junction (levels 1 to 5, both wall directions) with the target points marked. Bridges are a painted top-down deck laid flat across the moat like the moat itself (a painted standing bridge never lay along the road, and one built from code-drawn blocks did not match the art). The moat is a painted top-down strip (stone banks and water) laid along each side with mitred corners, a strip of grass away from the wall's foot, with a bridge sprite before each gate. Mills are windmills, since no mill stands by water.
- `apps/client/preview.html` (dev only, not in the build) renders a city filled with every kind of building, to judge the art as a full city; the look was checked there against the concept, including by an independent review.
- Anything without art yet is drawn as its placeholder shape, so the map works while assets are missing.
- `pngjs` (dev dependency) trims the transparent margin of sprites and shrinks every image to the largest size the map shows (`maxSize` in the manifest); the masters stay lossless PNG under `assets/art/` (recoloring and refitting work on them), and `sharp` (dev dependency) exports each as lossy WebP with lossless alpha to `apps/client/public/assets/`, which the client loads: 44 MB of PNG become 7.5 MB.
- `packages/sim` is a pure, in-memory season over the functions of `@hradby/rules`, stepping hour by hour (a tool, not the server, so a tick is fine there); bots follow a build plan per role (farmer, woodcutter, smith), keep 30 % of residents under arms and attack when their army is 1.1 times the target's estimated defense.
- The bots trade through a city stock at fixed prices (sellers are paid when they hand in surplus, buyers take what is there): it stands in for players who set prices so trade clears; without it bot silver piled up in idle houses and the economy stalled, which says nothing about the game's balance.
- Cities in a simulated season have 4 to 12 houses drawn from the seed; with equal cities nobody ever attacks.
- Balance after the first simulations: `levels.costGrowth` 1.6 → 2 and `levels.timeGrowth` 1.5 → 2 (bots maxed every building within a week of an 8-week season, now around week 6); `war.wallBonusPerLevel` 0.25 → 0.15 (walls at level 5 made a city practically unassailable once built); new `war.defenderYieldShare` 0.35 (defenders gave up only when every man was dead, so a fallen city lost its whole retinue).
- The starting cities of a world get the founding protection too (2 days from the start of the season), because simulations conquered a small city on the first day.
- Errors of actions are shown above the panel tabs, not only in the district tab, so a refused campaign or alliance is visible where it was proposed.
- The owner left the open M6 balance questions to me (2026-11-29). Treasury sink: a daily upkeep of `treasury.upkeepShare` (5 %) of the treasury above granary protection, one `treasury_upkeep` event per world scheduled with the season; it bounds the treasury (simulated end of season 200–270k instead of 490–630k, still levelling off) and makes granaries and spending worthwhile. Market and town hall effects stay open.
- Re-conquest loop: a besieged city cannot be besieged again for `world.siegeProtectionMs` (3 days) after the assault or the accepted peace, whatever the outcome; it counts from `campaigns.assault_at`, so no migration (accepted peace now records its time there). Simulated sieges per season fell from 17 to 3.3 on average (worst season 92 → 13).
- The biggest city always winning: the rule "most vassals wins" stays (CLAUDE.md), but ties are broken by the houses' average score instead of their sum, so a tie is not decided by the number of houses; the season ranking shows it as points per house.

## M7

- Game speed is one constant, `BALANCE.time.SPEED` (4): `MINUTE_MS` is a quarter of a real minute, so every duration and rate in the balance is game time and the game plays the same at any speed; the client shows rates per real hour. Mustering, the time before the assault and the siege vote were set in game time so they keep their real length (30, 30 and 15 minutes).
- Influence is never stored: it is computed from what houses own and the shares they hold (`influence.ts`), so it cannot drift. Dividends reach a house as `HouseState.income`, derived from its shares when it is loaded; changes of holdings settle the house first, like every change of rates.
- NPC houses grow by time since the city was founded (a level every 12 game days), computed, not scheduled; without growth they were worth 2 000 points all season while players reached ~17 000, and were all taken in the first days.
- Simulated with bots (8 seasons): with only buying from NPC houses, the shares scattered and nobody took a house over; the exchange between houses and a cap of 10 shares per house, NPC house and game day give takeovers from day 9 (median day 21), 12–16 of 16 NPC houses taken per season.
- The conspiracy's bar falls with the lord's days in power (50% at once, minus 2 points a day, to 20%): with a fixed third, every lord was deposed the next day; now a lord appears in about 3 of 8 seasons and rules for days at a time (up to 21 city-days a season).
- NPC houses have their own table (`npc_houses`); their plots and buildings point to them (`npc_house_id`) instead of to a house, so the many queries over a city's houses (council, war, ranking, tax) stay untouched. A plot is free only without either owner, and a building is shared only without either.
- NPC buildings store the level they started at; their level now is computed from the NPC house's age (`npcLevel`) wherever it is shown or valued, and written into the building when a house takes the NPC house over.
- Dividends follow an NPC house's base value (not its grown value), so a house's income changes only when its holdings change, which settle it first (architecture rule 3).
- Shares on offer leave the seller's holding until sold or withdrawn, like goods locked by a market order; the daily cap counts the shares a house bought of an NPC house in the last game day from the `share_trades` log.
- Existing cities get their NPC houses on the next start of the server, on the plots nearest the square nobody has taken yet.
- The client's new Influence tab holds influence, the lord and the NPC shares; the council shows votes as points of influence.
- The owner found the city map too crowded (buildings glued together, 2026-11-29). Agreed fix, in this order: building sprites grow with level, leaving a yard (start of M8); neighbouring plots of one house drawn as one estate (with M8's domain map); city blocks with lanes in a new layout (M9, for new worlds only, since it moves plots). A see-through building under the pointer was offered as a later help for clicking hidden buildings.

## M8

- Building sprites grow with their level (`buildingWidth` in the client's `map/style.ts`): a cottage half a cell wide at level 1, standing in the middle of its plot with a yard of trodden earth around it and a bush or flowers in the yard's side corners up to level 3, growing evenly to 0.88 of a cell at the top level, the size every building had before; the higher-level images are bigger buildings already, so the plot fills up only as a house invests. A building site is as big as a level-2 building. `preview.html?scene=levels` shows the same corner of the town and the plots before the west gate with every building at level 1 to 5, with plots and footprints outlined.

- The owner approved the growing buildings on 2026-11-29 ("líbí se, pokračuj").
- Loans are between houses of one city only, in silver only, with plots (and whatever stands on them) as the only collateral; the treasury does not lend. The borrower sets every term; the lender only takes it up or not.
- A loan's repayment is taken automatically at the end of its term when the borrower has the silver, so nobody loses an estate by forgetting a deadline; otherwise the pledge passes whole (no partial payment).
- A forfeited building keeps its level and any construction running on it, which finishes for its new owner; construction events look the building's owner up instead of trusting the house in their payload.
- Exile is a council proposal (`exile`) counted by influence and by head (see `exileTally`); even a ruling lord needs both, because the simulations' lords were otherwise free to drive out every rival.
- An exiled house keeps its row (name, season score) and moves to its camp; its buildings are torn down rather than left standing without an owner, since an ownerless building is how the data model marks a shared one.
- Loans lent by an exile are void and loans it owes are forfeited, so an exile never leaves a claim behind in a city it no longer belongs to.
- A camp is an ordinary city row that remembers the city its exiles came from (`camp_of_city_id`), so councils, tax, the market and the season ranking need no special case; new players never land in a camp without choosing it, and camps get no NPC houses.
- Simulated with bots (8 seasons, `pnpm sim`; switches `--no-loans`, `--no-exile`, `--exile-fear`): ambitious bots borrowing from cautious ones made 28 loans a season, a third defaulted and some 25 plots changed hands; takeovers, lords and the top share stayed where they were without loans.
- Simulated exile (the bots ostracise any house above 35 % of its city's influence): 1.3 exiles a season. The first rules let a lone exile wall in its camp within 3 days, after which it was conquered every three days by its neighbours (sieges per season 2.3 → 11.5, a free vassal for everyone). Hence `war.minHouses`: a settlement of fewer than 3 houses, any city and not only a camp, can neither be attacked nor lead a campaign (sieges 5.0 a season with exile, 2.6 without, the rest because a city that drives out its strongest house loses its men).
- An exile arrives with at least a new house's starting stores: in the simulations the exiles had spent everything and, with only a home in the camp, could never build again.
- The grudge (+25 %) decided no simulated siege, even at +50 %: grown camps stayed far weaker than the cities that drove them out, and their sieges were the old city attacking them. It stays a first guess for players, who can ally and grow their camps in ways the bots do not.
- The owner rejected fences and low walls round estates as too busy (2026-11-29: "rád bych to rozdělil trochu jinak - například erby"). An estate is now one yard of trodden earth and one banner with its owner's arms at the front corner of its front plot; lone plots keep their own small yard and no banner.
- Coats of arms are worked out in the client from the house's id (`heraldry.ts`): a field and a charge that keep heraldry's rule (a colour on a metal or a metal on a colour) and one of eleven ordinaries. The viewer's own house always bears a red field like its roofs, the city's blue is kept for shared buildings, and NPC houses bear sable or argent; the map of domains uses each owner's field as its colour. Arms are not stored and the server knows nothing of them, so a house cannot choose its arms yet.
- At the owner's request every city starts with nothing round it and builds up (2026-11-29: "všechny města budou začínat s ničím ... postupně palisády, hradby, příkop"): `fortifications.startLevel` 1 → 0, level 1 is a wooden palisade with four wooden gates (wood only, `fortifications.palisade`), stone from level 2 at the old prices of levels 2 to 5. Gates are raised on their own only once there is a palisade; the moat is drawn from level 3 (visual only).
- Level 1 uses three new generated images (`gate-palisade`, `tower-palisade`, `wall-palisade`, the wall tile following its gate like the stone walls do); levels 2 to 5 keep the stone art of the same number, so the plainest stone art (level 1) is no longer shown. Worlds created before this keep their levels, which now read one step lower.
- With walls from level 0 the simulations changed little (sieges 2.3 → 2.6 a season without exile; every siege is won by the attackers, as before in most seasons).
- The region map draws a city by its walls: houses in the open without walls, a wooden outline for a palisade, the stone square with towers from level 2.

## M9

- The owner approved the blocks layout from the preview on 2026-11-29 (`preview.html?scene=town`, published as an artifact with the old plan beside it): a walled area of 20 × 20, blocks of 3 × 3, lanes half a plot wide (the narrower lane of a third disappeared between built-up blocks).
- The lanes run along the blocks' shared edges and take no plots: 20 = 2 (street) + 2 × 3 blocks of 3, so the plan keeps whole blocks only this way (lanes a cell wide would need 18 or 24). The client draws each block shrunk evenly towards its middle (`blocks.ts`, a frame per block, the same scale for every block) so the lanes have room; buildings in a block are about a sixth smaller than in the classic plan.
- The rules know the blocks (`CityLayout.blocks`, `blockOf`), not the lanes; lanes, their lanterns and trees are display only and change nothing for the siege, which still measures distance in plots.
- The square stays 4 × 4 and takes the inner corner of the four blocks round it, which keep 8 plots each; each NPC house (6 plots) stands in one of them.
- A new house's starting city plots lie in one block (the nearest with three free plots), so a 3 × 3 block takes three houses in rows; estates (M8) never reach across a lane, so plots of one house in two blocks are two estates.
- The plan is stored per world and per city (`worlds.layout`, `cities.layout`, migration 0009): rows that existed keep "classic" and new ones default to "blocks"; a city takes its world's plan when it is founded, so an old world never mixes plans. The layout itself is still generated from the balance, never stored.
- `pnpm sim` runs the blocks layout now; 8 seasons gave the same results as with the classic one (the bots' cities have 4 to 12 houses near the square either way).
- `preview.html?scene=town` settles a city by the real rules (NPC houses, then houses one by one, shared buildings by the square) in either layout, with `?houses`, `?layout`, `?lane`, `?whole`.

## M10

- The owner approved the new interface from a mockup artifact on 2026-11-29 (direction, the panel over the map with an icon rail and the building's card on the map, the phone's bottom bar and sheet). The brief's Look section now describes it.
- The colour tokens keep their names (`bg`, `card`, `text`, `border`, ...) with parchment and ink values, so every panel took the new look without being rewritten; wood, gold and the darker red and blue are new tokens. Titles use Alegreya (`@fontsource-variable/alegreya`, a new dependency), the interface stays in Rubik.
- Resource and interface icons are drawn in code (`components/icons.tsx`) in the map's cartoon style, not generated, so they need no asset run and stay sharp at any size; the district's tiles and the plot's card show the buildings' own sprites from the map.
- The council has its own tab instead of a card under every panel; the top bar's seal opens it and both show how many open votes the house has not voted in.
- The card of the selected plot hangs over the map at the plot (the map reports where through `plotAnchorAtom`, following the block frames of M9); where the map cannot say (tests, the first frame) it docks in the map's corner. On a phone it takes the sheet instead.
- On a phone the panel is a sheet over the map at most 60 % of its height; the map centres the house in what the sheet leaves visible and keeps doing so as sizes settle, until the player moves it.
- One layout is rendered at a time, chosen by a media query in code (`useWide`, 1024 px), not two hidden by CSS, so each control exists once on the page; where the browser cannot tell (tests) the wide layout is used.

## Process

- Context is handed over between sessions with a short note the owner pastes after `/clear`; the full state lives in CLAUDE.md (milestones), `docs/game-design.md` (rules), this file (reasoning) and the assistant's memory.
- `assets/manifest.json` is generated by `scripts/make_manifest.py` (prompts, sizes, references, derived roof colours); edit the script, not the JSON.
