import { simulateSeason } from "./index.ts";

const seedArg = process.argv.find((arg) => arg.startsWith("--seed="));
const seed = seedArg ? Number(seedArg.slice("--seed=".length)) : 1;

const result = simulateSeason({ seed, startAt: 0 });
console.log(JSON.stringify(result, null, 2));
