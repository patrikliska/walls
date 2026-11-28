# Game design

All numbers are first guesses. Balancing happens in M6 with the simulator.

## City

- A city has walls with four gates, a central square and four districts. Inside the walls, plots sit on a grid.
- A city holds up to 50 houses. Each house starts with 3 plots in one district, 2 rural plots outside the walls of the same quarter, one home and a small retinue.
- Space inside the walls is limited. Further plots are granted by the council or bought from other houses.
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

## Market

- Houses post buy and sell orders priced in whole silver per unit. Players set the prices.
- An order locks its goods or silver until it is filled or cancelled. Orders trade at the price of the order already waiting in the book; best price first, then oldest.

## Council

- Each house has one vote. The council votes on: spending from the treasury, the tax rate, granting plots, alliances, campaigns, accepting peace.
- Provisional rule: a majority of votes cast decides, a vote lasts 4 hours (15 minutes during a siege), and quorum is 20% of houses.
- A vote ends early once every house has voted. A house can change its vote until the end.
- A passed proposal that cannot be carried out (for example the treasury is short) fails and spends nothing.
- The city builds one shared construction at a time.

## War

- The council approves a campaign. Each house decides for itself how many men of its retinue to send. Loot is split by contribution.
- The march takes hours, depending on distance. The target city sees the attack from the moment the army sets out.
- The attacker picks a gate. The siege plays out on the real layout of the city: first the rural plots at that gate, then the gate, then the buildings closest to it.
- During a siege a house decides where its retinue stands (wall, gate, firefighting) and whether it joins a sortie.
- A defeated city is not destroyed. It becomes a vassal, pays daily tribute and can revolt.

## Season

- A season lasts 8 weeks. The city with the most vassals wins. Inside a city, houses are ranked by what they contributed in production and in battle. Then the world restarts.

## Open questions

Do not settle these yourself. Just avoid building anything that locks them in:

- What a house can do when the council majority keeps outvoting it.
- How to stop inactive houses from blocking a city.
- Monetization. The only fixed point is that gameplay advantage is never sold.
