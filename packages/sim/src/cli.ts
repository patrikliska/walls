/** `pnpm sim [--seed=N] [--seeds=N] [--no-loans] [--no-exile] [--exile-fear=0.2]`: simulates seasons with bots and prints what balancing needs to see. */
import { simulateSeason, type SeasonResult } from "./index.ts";

const option = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const firstSeed = Number(option("seed") ?? 1);
const seeds = Number(option("seeds") ?? 1);

const pct = (x: number) => `${(x * 100).toFixed(1)} %`;
const results: SeasonResult[] = [];
for (let seed = firstSeed; seed < firstSeed + seeds; seed++) {
  const started = performance.now();
  const r = simulateSeason({ seed, startAt: 0, loans: !process.argv.includes("--no-loans"), exile: !process.argv.includes("--no-exile"), exileFear: option("exile-fear") === undefined ? undefined : Number(option("exile-fear")) });
  results.push(r);
  console.log(`\nSeason, seed ${seed} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
  console.table(
    r.snapshots.map((s) => ({
      day: s.day,
      buildings: s.buildings.toFixed(1),
      levels: s.buildingLevels.toFixed(1),
      residents: s.residents.toFixed(0),
      men: s.retinue.toFixed(1),
      treasury: s.treasury.toFixed(0),
      walls: s.wallsLevel.toFixed(1),
    })),
  );
  console.log(
    `economy: hungry ${pct(r.economy.hungryShare)}, at storage cap ${pct(r.economy.cappedShare)}, ` +
      `first armory day ${r.economy.firstArmoryDay ?? "-"}, traded ${r.economy.traded.toFixed(0)}`,
  );
  console.log(
    `war: ${r.war.campaigns} campaigns, ${r.war.sieges} sieges, ${r.war.attackerWins} won by attackers, ` +
      `first siege day ${r.war.firstSiegeDay ?? "-"}, army ${r.war.avgArmy.toFixed(1)}, ` +
      `defenders lost ${pct(r.war.avgDefenderLossShare)}, vassal changes ${r.war.vassalChanges}`,
  );
  console.log(
    `politics: ${r.politics.sharesBought} shares bought for ${r.politics.shareSilver} silver, ${r.politics.sharesTraded} traded, ` +
      `${r.politics.takeovers} takeovers (first day ${r.politics.firstTakeoverDay ?? "-"}, median ${r.politics.medianTakeoverDay ?? "-"}), ${r.politics.lords} lords, ${r.politics.deposed} deposed, ` +
      `${r.politics.lordDays} city-days under a lord, top share ${pct(r.politics.topShare)}`,
  );
  console.log(
    `debts: ${r.debts.loans} loans (${r.debts.lent} silver), ${r.debts.repaid} repaid, ${r.debts.defaulted} defaulted ` +
      `(${r.debts.forfeitedPlots} plots to lenders), ${r.debts.voided} void`,
  );
  console.log(
    `exile: ${r.exile.exiles} exiled in ${r.exile.votes} votes, ${r.exile.camps} camps, ${r.exile.grown} grew ` +
      `(median ${r.exile.medianGrowDays?.toFixed(1) ?? "-"} days), grudge sieges ${r.exile.grudgeSieges} ` +
      `(${r.exile.grudgeWins} won by the grudge), ${r.exile.avenged} avenged, ` +
      `exiles' rank ${r.exile.exileRank === null ? "-" : pct(r.exile.exileRank)} (0 best)`,
  );
  console.log(
    `ranking: ${r.ranking.map((c) => `${c.rank}. ${c.name} (${c.houseCount} houses, ${c.vassals} vassals, ${c.score})`).join(" · ")}`,
  );
}
if (seeds > 1) {
  const mean = (f: (r: SeasonResult) => number) => results.reduce((a, r) => a + f(r), 0) / results.length;
  console.log(
    `\nMean over ${seeds} seasons: hungry ${pct(mean((r) => r.economy.hungryShare))}, ` +
      `sieges ${mean((r) => r.war.sieges).toFixed(1)}, attacker wins ${mean((r) => r.war.attackerWins).toFixed(1)}, ` +
      `takeovers ${mean((r) => r.politics.takeovers).toFixed(1)}, lords ${mean((r) => r.politics.lords).toFixed(1)}, ` +
      `loans ${mean((r) => r.debts.loans).toFixed(1)} (defaulted ${mean((r) => r.debts.defaulted).toFixed(1)}), ` +
      `exiles ${mean((r) => r.exile.exiles).toFixed(1)}, camps grown ${mean((r) => r.exile.grown).toFixed(1)}, ` +
      `avenged ${mean((r) => r.exile.avenged).toFixed(1)}`,
  );
}
