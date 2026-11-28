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
- Once a day the city's upkeep takes 5% of the treasury above what its granaries keep safe.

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

- A season lasts 8 weeks. The city with the most vassals wins; between cities with as many vassals, the higher average score of its houses decides. Inside a city, houses are ranked by what they contributed in production and in battle. Then the world restarts.
- A house's score is everything its buildings produced plus a weight for every man it sent into battle, attacking or defending. Cities with as many vassals are ranked by the sum of their houses' scores.
- When the season ends, the final ranking is kept and a new world starts; every player joins it afresh.

## Open questions

Do not settle these yourself. Just avoid building anything that locks them in:

- What a house can do when the council majority keeps outvoting it.
- How to stop inactive houses from blocking a city.
- Monetization. The only fixed point is that gameplay advantage is never sold.
