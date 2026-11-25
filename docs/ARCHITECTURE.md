# Architecture

```
src/bot.js            the submission: one file, both roles (cat + mouse)
sim/                  local simulator, so versions are compared offline instead of burning Elo
  rng.js              seeded PRNG (mulberry32) shared by mapgen / engine / sandboxed Math.random
  params.js           hidden house parameters: ranges + sampler
  mapgen.js           random house generator (cottage / mansion / ranch / pantry)
  engine.js           game rules, one leg
  loadBot.js          loads a bot file in a node:vm sandbox (no require, seeded Math.random, timing)
  arena.js            CLI: plays bot A vs bot B over N houses, both legs, prints stats
  bots/               reference opponents (idle, random, greedy cat/mouse ≈ "Timothy")
scripts/check.js      mimics the site's upload check (few turns per role, crash/time check)
test/                 node:test unit tests
docs/                 rules, strategy notes, simulator assumptions, experiment log
```

## Contracts

### Bot files
Every bot (ours or reference) is a single `.js` file that defines a global `function createBot(setup)`,
exactly like the site expects. `setup`, observations and actions follow `docs/RULES.md` → Types, to the letter.

### `sim/loadBot.js`
```js
loadBot(filePath, { seed }) -> createBot   // evaluated in node:vm, Math.random seeded, no require/process
```

### `sim/params.js`
```js
sampleParams(rng, houseKind) -> HouseParams
// HouseParams (all hidden from bots), names are ours, values guessed until calibrated from real logs:
// { catViewRange, catNearRange, mouseViewRange, tableSpotChance, scentDecay, smellRange,
//   bellRange, bellNoise, sprintBellBonus, staminaMax, sprintCost, staminaRegen,
//   heavyChance, tunnelTurnsPerTile, cheeseCount, cheeseRespawnDelay }
```

### `sim/mapgen.js`
```js
generateHouse(rng, houseKind?) -> { map: GameMap, params: HouseParams, kind }
// GameMap exactly as setup.map in RULES.md (rows, holes with entrance, width, height).
// Guarantees: connected floor, every hole has exactly one floor entrance.
```

### `sim/engine.js`
```js
runLeg({ map, params, catCreate, mouseCreate, seed, maxTurns = 400, rules? })
  -> { score: { cat, mouse }, stats: { catches, deliveries, hidingTax, timeouts, errors, catMs, mouseMs },
       turns: TurnRecord[] }   // per turn: positions, actions, events, debug strings
```

### `sim/arena.js` (CLI)
```
node sim/arena.js --a src/bot.js --b sim/bots/greedy.js --houses 200 --seed 1 [--kind pantry] [--json]
```
For each house: leg 1 = A cat vs B mouse, leg 2 = B cat vs A mouse. Match score = cat pts + mouse pts.
Prints: W/D/L, mean score diff ± 95% CI, catches, deliveries, hiding tax, avg ms/turn, errors.

## Unknowns
The real engine's numbers and some edge rules are not public. Everything we assume is written in
`docs/SIM_ASSUMPTIONS.md` and gets corrected from downloaded turn logs of real matches.
