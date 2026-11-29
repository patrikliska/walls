# Game design

All numbers are first guesses. Balancing happens in M6 with the simulator.

## City

- A city has room for walls with four gates, a central square and four districts. Inside the walls, plots sit on a grid.
- Every city starts with nothing round it (M8): no walls, no gates. Its council raises them level by level: first a wooden palisade with four wooden gates, then stone walls and gates, each level stronger and dearer, so a city visibly grows from an open settlement into a fortress.
- A city holds up to 50 houses. Each house starts with 3 plots in one district, 2 rural plots outside the walls of the same quarter, one home and a small retinue.
- Space inside the walls is limited. Further plots are granted by the council or bought from other houses.
- City blocks (M9, worlds started from M9 on): the walled area is 20 × 20 plots. Two cross streets run from the gates to the square in the middle, and each of the four quarters between them is cut into 3 × 3 blocks of 3 × 3 plots, separated by narrow paved lanes with lanterns and small trees. The lanes take no plots. That makes 36 blocks and 320 city plots (the square takes one corner of each of the four inner blocks). A new house starts in one row of a block: the block nearest the square with three free plots in its district, so a block holds three houses. Each NPC house stands in the inner block of its district, by the square.
- Worlds started before M9 keep their old plan: 16 × 16 plots in one grid between the streets (192 city plots). A world's cities all share its plan, also those founded later.
- Outside the walls are rural plots for raw resources. During a siege they have no protection.

## House buildings

- Rural: field (grain), sawmill (wood), quarry (stone), mine (ore).
- City: home (residents), mill (grain → flour), bakery (flour → bread), smelter (ore → iron), armory (iron → weapons), warehouse.
- Residents from homes are the workers for workshops and the men for the retinue. They eat bread.
- Building and upgrading take minutes to hours and cost resources.
- One house cannot build everything. Specialization and trade are intended.

## Shared buildings

- Walls and gates (with levels), town hall, granary, market, barracks.
- Paid for from the treasury. The treasury is filled by a tax on production, 15% by default. The tax is taken in kind from every building output.
- Once a day the city's upkeep takes 5% of the treasury above what its granaries keep safe.

## Time

- Game time runs four times faster than real time: a game hour lasts 15 real minutes, a game day 6 real hours, the season of 8 game weeks 14 real days. Every number in these rules is in game time unless it says otherwise.
- Windows people need in real time keep their real length: mustering 30 minutes, the time before an assault 30 minutes, a vote during a siege 15 minutes.

## Market

- Houses post buy and sell orders priced in whole silver per unit. Players set the prices.
- An order locks its goods or silver until it is filled or cancelled. Orders trade at the price of the order already waiting in the book; best price first, then oldest.

## Influence (M7)

- A house's influence in its city is the value of what it owns there (plots, and its buildings valued at what all their levels cost) plus its part of the NPC houses it holds shares in.
- Every city starts with four NPC houses, one per district, owning the plots nearest the square with a mill, a bakery, a warehouse, a smelter, an armory and a home. Their buildings gain a level every 12 game days up to level 5, so they stay worth fighting over. NPC houses do not vote.
- Each NPC house has 100 shares. Players buy them from the NPC house at a price that rises with every share players hold (the last costs twice the first) and sell them back at the price falling back; they can also sell them to each other on the exchange. Shares pay dividends: silver every hour, by the house's value. A house buys at most 10 shares of one NPC house per game day, so a takeover takes days and the others can answer it.
- Shares can only be traded once the city has a market. Every trade pays a fee to the treasury: 10% at market level 1, 2% at level 5.
- A house that holds 51 shares takes the NPC house over: it buys the other holders out at the base price and the NPC house's plots and buildings become its own.

## Debts (M8)

- A house can ask the other houses of its city for a loan in silver. It names the sum, what it will pay back, the term (1 to 14 game days) and the plots it pledges as collateral, with whatever stands on them. A plot can be pledged to one loan at a time.
- Another house of the city lends by paying out the sum; the term runs from then. The borrower can pay back early at any time, and can withdraw a request nobody has taken up.
- When the term ends, the repayment is taken from the borrower's silver if it has enough. If not, the borrower defaults: the pledged plots pass to the lender with their buildings, and the debt is cleared.
- A house can have at most 5 loans as a borrower, asked for or running.

## Estates (M8)

- Everything a house owns in the city is its domain; the city map can be coloured by domains. Neighbouring plots of one house are one estate: one yard and one banner with the house's coat of arms.
- Every house bears its own coat of arms, shown on its banners, beside its name and as its colour on the map of domains.

## Exile (M8)

- The council can vote to exile a house of its city. Exile needs a majority of the influence cast and also a majority of the houses that voted, so no single house can drive the others out; that holds under a lord too, who does not decide exile alone. A house cannot exile itself, a ruling lord cannot be exiled, and an exile waits while the house's men are away on a campaign (it fails if they are not home when the vote closes).
- The exiled house loses what it owned in the city: its plots return to the city, which can grant them again, and its buildings are torn down. Its NPC shares are sold back at the current price, its market orders and share offers are withdrawn and its pledges to a mustering campaign cancelled. Loans it lent are void: the debtors keep the silver and their plots. Loans it owes are forfeited: the lenders take the pledged plots.
- It takes its stores and its men and sets up a camp: in the camp of earlier exiles from the same city while that is still a camp with room, otherwise on the free site of the regional map nearest the city. There it starts over like a new house (city plots, rural plots and a home), with its stores but never less than a new house starts with. With no camp to join and no free site, the exile fails.

## Camps (M8)

- A camp is a settlement like any other: it starts with nothing round it, like every city, and builds its palisade and walls the same way. Its council, treasury and tax work as in any city. New players can choose to join it, but nobody is placed there without choosing it. Camps have no NPC houses.
- A settlement of fewer than 3 houses, a camp or a city, stays out of the war: it can neither be attacked nor lead a campaign.

## Grudge (M8)

- An exiled house bears a grudge against the city that drove it out: its men fight 25 % stronger in every battle against that city, attacking or defending.
- The grudge is avenged, and ends, when that city falls to a campaign the house sent men on, or accepts peace from it.

## Council

- Each house votes with the weight of its influence. The council votes on: spending from the treasury, the tax rate, granting plots, alliances, campaigns, accepting peace, deposing the lord and exiling a house.
- The influence cast decides by majority; a vote lasts 4 hours (1 hour during a siege) and needs a quorum of 20% of the voting houses' influence. Each level of the town hall makes votes 10% shorter, to half at most.
- A vote ends early once every house has voted. A house can change its vote until the end.
- A passed proposal that cannot be carried out (for example the treasury is short) fails and spends nothing.
- The city builds one shared construction at a time.

## The lord of the city (M7)

- A house holding more than half of the whole city's influence (NPC houses included) can declare itself lord, once the city has a town hall. While it rules, it decides alone: only its vote counts.
- Ruling costs: the treasury pays double upkeep and the lord pays half as much again for NPC shares. A lord whose influence falls to half or below rules no more.
- The opposition (every house but the lord) can vote to depose the lord. It passes when the yes side reaches a share of the whole city's influence: 50% when the lord takes power, two points less for every game day of rule (unrest grows), down to 20%. A deposed lord cannot declare itself again for two game days.

## War

- The council approves a campaign against another city and picks the gate in the same vote. Each house decides for itself how many men of its retinue to send. Loot is split by contribution.
- Houses recruit men for their retinue from free residents; each man costs weapons. Men away on a campaign do not work.
- After the vote the army musters for a while, then sets out with the men pledged. The march takes hours, depending on distance. The target city sees the attack from the moment the army sets out.
- A city leads one campaign at a time and faces one army at a time.
- The attacker picks a gate. The siege plays out on the real layout of the city: first the rural plots at that gate, then the gate, then the buildings closest to it.
- The siege lasts an hour from the army's arrival. During it a house decides where its retinue stands (wall, gate, firefighting) and whether it joins a sortie, and the council can vote to accept peace.
- The assault: the sortie fights the besiegers in the field, the besiegers ravage the rural plots at the gate, storm the gate under fire from the wall, then fight inside and set the nearest buildings on fire while firefighters put fires out. A building that burns loses a level; at level 1 it is razed. Once few defenders are left inside, they give up and the city falls; it keeps its survivors.
- Walls strengthen the men on them, the gate's level decides how long it holds, barracks make the city's men stronger, granaries keep part of the treasury safe.
- A defeated city is not destroyed. It becomes a vassal, pays daily tribute from its treasury and can revolt by defeating its overlord. Accepting peace makes the city a vassal without a battle.
- The victors carry off part of the defeated city's treasury.
- A besieged city, whether it fell or held, cannot be besieged again for 3 days. A vassal can still revolt against its overlord at any time, unless the overlord is protected itself.

## World

- Cities stand on sites of a regional map; the march between two cities takes longer the farther apart they are.
- A world starts with two cities. A new player joins a city with room, or founds a new city on a free site and becomes its first house. A newly founded city cannot be attacked for two days; neither can any city in the first two days of a season.
- Two cities become allies when both councils vote for it; allies cannot attack each other. Either council can end the alliance.

## Season

- A season lasts 8 game weeks (14 real days). The city with the most vassals wins; between cities with as many vassals, the higher average score of its houses decides. Inside a city, houses are ranked by what they contributed in production and in battle. Then the world restarts.
- A house's score is everything its buildings produced plus a weight for every man it sent into battle, attacking or defending. Cities with as many vassals are ranked by their houses' average score.
- When the season ends, the final ranking is kept and a new world starts; every player joins it afresh.

## Open questions

Do not settle these yourself. Just avoid building anything that locks them in:

- What a house can do when the council majority keeps outvoting it.
- How to stop inactive houses from blocking a city.
- Monetization. The only fixed point is that gameplay advantage is never sold.
