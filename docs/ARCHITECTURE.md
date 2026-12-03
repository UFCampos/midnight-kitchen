# Architecture

```
src/bot.js            the submission: one file, both roles (cat + mouse)
sim/                  local simulator, so versions are compared offline instead of burning Elo
  rng.mjs             seeded PRNG (mulberry32) shared by mapgen / engine / sandboxed Math.random
  params.mjs          hidden house parameters: ranges + sampler
  mapgen.mjs          random house generator (cottage / mansion / ranch / pantry)
  engine.mjs          game rules, one leg (sync runLeg for node:vm bots, async runLegAsync for workers)
  match.mjs           arena houses, seeds and statistics (ArenaTally), shared by CLI and web
  loadBot.js          Node only: loads a bot file in a node:vm sandbox (no require, seeded Math.random, timing)
  arena.js            CLI: plays bot A vs bot B over N houses, both legs, prints stats
  bots/               reference opponents (idle, random, greedy cat/mouse ≈ "Timothy")
web/                  browser simulator (static, no build): match viewer + arena, see below
scripts/check.js      mimics the site's upload check (few turns per role, crash/time check)
scripts/serve.js      `npm run web`: zero-dep static server for web/ + sim/ (nothing else is reachable)
test/                 node:test unit tests
docs/                 rules, strategy notes, simulator assumptions, experiment log
```

## Contracts

### Bot files
Every bot (ours or reference) is a single `.js` file that defines a global `function createBot(setup)`,
exactly like the site expects. `setup`, observations and actions follow `docs/RULES.md` → Types, to the letter.

### One rules engine for Node and the browser
The `.mjs` modules in `sim/` are plain ES modules with no Node APIs. The browser imports them
directly; the CommonJS side (`arena.js`, tests, `scripts/check.js`) loads them with `require()`,
which Node >= 20.19 / 22.12 supports for synchronous ES modules. There is no copy and no build step,
so the web simulator cannot drift from the CLI: same houses, same seeds, same rules.
`test/web.test.js` checks that `runLegAsync` plays exactly the same game as `runLeg` and that the
web arena tally equals the CLI's.

### `sim/loadBot.js`
```js
loadBot(filePath, { seed }) -> createBot   // evaluated in node:vm, Math.random seeded, no require/process
```

### `sim/params.mjs`
```js
sampleParams(rng, houseKind) -> HouseParams
// HouseParams (all hidden from bots), names are ours, values guessed until calibrated from real logs:
// { catViewRange, catNearRange, mouseViewRange, tableSpotChance, scentDecay, smellRange,
//   bellRange, bellNoise, sprintBellBonus, staminaMax, sprintCost, staminaRegen,
//   heavyChance, tunnelTurnsPerTile, cheeseCount, cheeseRespawnDelay }
```

### `sim/mapgen.mjs`
```js
generateHouse(rng, houseKind?) -> { map: GameMap, params: HouseParams, kind }
// GameMap exactly as setup.map in RULES.md (rows, holes with entrance, width, height).
// Guarantees: connected floor, every hole has exactly one floor entrance.
```

### `sim/engine.mjs`
```js
runLeg({ map, params, catCreate, mouseCreate, seed, maxTurns = 400, rules? })
  -> { score: { cat, mouse }, stats: { catches, deliveries, hidingTax, timeouts, errors, catMs, mouseMs },
       turns: TurnRecord[] }   // per turn: positions, actions, events, debug strings
runLegAsync({ map, params, catBot, mouseBot, seed, record?, onTurn? })   // same result shape
// catBot / mouseBot: { init(setup) -> Promise<{ ms, error }>, act(obs, budgetMs) -> Promise<BotReply> }
```

### `sim/match.mjs`
```js
makeHouse(seed, index, kind?) -> { index, kind, map, params, legSeed }   // house i of an arena run
botSeed(house, legNumber, role) -> number                                // a bot's Math.random seed
new ArenaTally().addHouse(house, [leg1, leg2]); tally.summary()          // W/D/L, diff ± CI, per side, per kind
```

### `sim/arena.js` (CLI)
```
node sim/arena.js --a src/bot.js --b sim/bots/greedy.js --houses 200 --seed 1 [--kind pantry] [--json] [--strict]
```
A leg with a timeout is played again (same house, seeds and bots, at most twice) and the first run without one
counts; the output lists those timeouts (`untilNoTimeout`; docs/EXPERIMENTS.md, v12 "Per-turn time").
For each house: leg 1 = A cat vs B mouse, leg 2 = B cat vs A mouse. Match score = cat pts + mouse pts.
Prints: W/D/L, mean score diff ± 95% CI, catches, deliveries, hiding tax, avg ms/turn, errors.

## Web simulator (`web/`)
Static page, vanilla ES modules, no dependencies and no build. `npm run web` serves it locally;
there is no deployment.

```
web/index.html, css/style.css   layout and theme
web/bots/                       built-in bots: index.json lists the site's starter bot (starter.js) and
                                the reference bots in sim/bots/. Our own bot is never bundled.
web/js/app.js                   wiring: tabs, bot pickers, file loading (button / drag-and-drop), URL params
web/js/bots.js                  bot library: built-ins + files loaded this session (memory only)
web/js/worker-bot.js            WorkerBot: an AsyncBot backed by one Web Worker per bot per leg
web/js/bot-worker.js            the worker: evaluates the bot file, seeded Math.random, captured console
web/js/runner.js                playLeg / playReplay / runArena on top of runLegAsync and match.mjs
web/js/replay.js                replay JSON format + LegView: rebuilds every frame (sight, scent, ...)
web/js/turnlog.js               meow.tel turn log (.jsonl) -> replay, so real games open in the viewer
web/js/render.js                canvas drawing of one frame (God / Cat / Mouse view, overlays)
web/js/viewer.js                playback controls and side panels
web/js/arena-ui.js              arena report (same numbers as the CLI)
```

**Bots in workers.** The worker measures each `act` call; the engine turns calls over 50 ms into
STAY and keeps the 5 s game budget, exactly as with node:vm. A call that never returns cannot be
interrupted inside a worker, so a watchdog terminates the worker once the bot's whole remaining game
budget is used up; the engine then marks that bot out of time for the rest of the leg (the CLI
interrupts such a call at 50 ms instead, with the same end result for any bot that loops forever
once). A fresh worker is used for every leg.

**Determinism.** Houses, engine rolls and the bots' `Math.random` use the same seeds as the CLI,
so a seed replays the same game in both, unless a call is slow enough to time out: timing is the
one thing that depends on the machine (and on how many legs the arena plays in parallel).

**Replays.** A replay stores what the engine records per turn (positions at the end of the turn,
actions, debug, logs, events). Frame t of the viewer is the state at the start of turn t, as the bots
saw it; sight and scent are recomputed with the engine's own functions
(`test/web.test.js` checks every frame against the observations the bots really received).
Real games (`.jsonl` turn logs) carry no hidden numbers: sight is approximated from the public
vision ranges in the log, and scent and the bell are not shown.

**Nothing is persisted.** No localStorage, cookies or IndexedDB: loaded bot files live in the tab's
memory and are gone on reload (a test checks the code for storage APIs).

## Unknowns
The real engine's numbers and some edge rules are not public. Everything we assume is written in
`docs/SIM_ASSUMPTIONS.md` and gets corrected from downloaded turn logs of real matches.
