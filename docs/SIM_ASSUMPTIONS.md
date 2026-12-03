# Simulator assumptions

`docs/RULES.md` says what the game is, not every number or edge case. This file lists every
detail the simulator (`sim/`) had to **guess**, so each one can be checked against downloaded
turn logs of real matches and corrected. When a guess is confirmed or fixed, update this file
and the code together (the code comments say `ASSUMPTION` at the same spots).

Status legend: **guess** = no evidence yet, **rules** = directly from RULES.md.

## Public rules (`setup.rules`)
| Field | Sim value | Status |
|---|---|---|
| maxTurns, catchPoints, cheesePoints, hidingTaxEvery | 400, 3, 3, 15 | rules |
| botTimeMs, gameTimeMs, initTimeMs | 50, 5000, 500 | rules |
| debugMaxChars, debugMaxTiles | 200, 400 | measured (replay headers) |
| width, height, catVisionRange, mouseVisionRange, catStaminaMax | per house (= map size, catViewRange, mouseViewRange, staminaMax) | measured (replay headers) |

## Hidden house parameters (`sim/params.mjs`)
Status **measured** = fitted on live logs with `scripts/replay-stats.js` (see `docs/SIM_FIDELITY.md`, 2026-11-26).
Calibrated 2026-11-25 against 4 real meow.tel turn logs (`replays/`), then again against 64 live logs
(`replays/live/`, "Live round 2" in `docs/REPLAY_ANALYSIS.md`): stamina, sprint cost, regen, cheese count,
view ranges, bell range, house sizes, holes and tables. The other ranges are still guesses. Per-kind overrides in `KIND_RANGES`; layout knobs in `LAYOUT_RANGES`.

| Param | Range | How the engine uses it |
|---|---|---|
| catViewRange | 5-9 for every kind; live 5-9 | Euclidean reach of what the cat sees in front and to its sides |
| catNearRange | 1.5 (**measured**: the 8 neighbours, nothing farther behind) | Euclidean radius seen all around the cat |
| mouseViewRange | 4-6 (integer); live 4-6 | Euclidean radius seen all around the mouse |
| tableSpotChance | 0.25-0.45 (**measured** 0.35: 83 of 240 turns) | per-turn chance to spot a visible mouse on a table |
| scentKeep | 0.83-0.89 (**measured**: replaying our cat fits 0.85-0.88) | share of strength a mark keeps per turn (multiplicative) |
| smellRange | 2 (**measured**) | Euclidean radius of reported scent |
| bellRange | 9-15 (**measured**, v13: live v12 mouse legs, 37k turns with the cat out of sight, heard on 100% of turns up to 8 tiles, 96% at 8-10, 64% at 10-12, 31% at 12-14, 10% at 14-16, never beyond 16; the sim gives 100/94/71/29/3%). The old 20-30 came from the loudest readings, which are noise on a cat 11-13 away | max Euclidean distance the bell is heard |
| bellNoise | 2.5-3 (**measured** sd 2.75, unbiased, same at every distance) | sd of the Gaussian noise added to the bell distance |
| sprintBellBonus | 0-2 (live, the turn after a sprint: heard on 69/42/15% of turns at 10-12/12-14/14-16, about one tile more) | extra bell range the turn after a sprint |
| staminaMax | 22-40; live 22-40 | starting and max stamina |
| sprintCost | round(staminaMax / 5); real 5 (max 23), 6 (max 30) | stamina per sprint |
| staminaRegen | 1; real exactly 1 | stamina per turn without a sprint |
| heavyChance | 0.15-0.35 (**measured** 0.18-0.33 per house) | per-turn chance a carrying mouse can't move |
| tunnelTurnsPerTile | 0.17-0.33 (**measured**) | trip = ceil(Manhattan hole distance x this), min 1 (Manhattan fits 54/56 live houses, Euclidean 8) |
| cheeseCount | 3-6 for every kind; live 3-6 at the start | constant cheeses in play |
| cheeseRespawnDelay | 5-12 (**measured**: one value per house) | turns from delivery/loss to the new cheese |

## Houses (`sim/mapgen.js`)
- Layout is recursive division (rooms + 1-tile doorways) plus random extra doorways for loops. Real
  houses may look different (open plans, pillars, irregular rooms). **guess**
- Sizes (**measured**: 57 live houses, every one a different layout, always this size per kind): cottage 19x13,
  kitchen 25x17, pantry 25x17, mansion 29x19, ranch 31x15.
  Live (32 houses) had one size per kind: cottage 19x13, kitchen 25x17, pantry 25x17, mansion 29x19, ranch 31x15.
- Holes: cottage 4, kitchen 4, mansion 3, pantry 4, ranch 8 (as live); at least 2. Holes never touch each other
  and are spread out. **guess**
- Tables (share of floor): cottage 5-7%, kitchen 4-6%, pantry 8-11%, mansion 4-6%, ranch 2-4% (live: 6, 4.7, 9.5, 5.1, 2.9%),
  in clusters of 1-4; never on a hole entrance. **guess** (clusters)
- Border is wall (or hole). Every floor tile is reachable; every hole has exactly one floor/table
  neighbour, its entrance. **rules** (entrance), **guess** (the rest)

## Start of a leg
- The mouse starts inside a random hole. **guess**
- The cat starts on a random floor/table tile from the farthest quarter (walking distance) from
  that hole's entrance, facing N with full stamina. **rules** (facing, stamina) / **guess** (place)
- Initial cheese: `cheeseCount` pieces placed like respawned cheese (below). **guess**

## Turn order
1. If the mouse carries cheese, roll `heavy` for this turn (shown in `you.heavy`).
2. Both observations are built from the same state; both bots act.
3. Cat moves, then mouse moves (both decided simultaneously; order only matters for bookkeeping).
4. Mouse leaves scent on its tile (not inside holes/tunnels).
5. Catch check; if no catch: delivery (walked into a hole while carrying) or pickup.
6. Hiding tax, then due cheese respawns.
7. Events from steps 3-6 are delivered to **both** bots next turn. **rules**

## Cat
- Facing becomes the direction of any non-STAY move, **even if the move hits a wall**. **guess**
- `look` is applied after the move, so `{ move: 'E', look: 'N' }` ends facing N. **guess**
- Sprint needs `stamina >= sprintCost`; otherwise it is a plain 1-tile move. **rules** (fallback) / **guess** (threshold)
- Sprint cost is charged once the first step succeeds; if the second tile is a wall the cat stops
  after one tile and still pays. A sprint into a wall straight away costs nothing. **guess**
- Stamina regenerates `staminaRegen` on every turn without a sprint (including failed sprints),
  capped at `staminaMax`; reported with 2 decimals. **guess**
- Vision: every tile in front of the cat or to its sides (forward offset >= 0) within Euclidean
  catViewRange, plus a disc of radius catNearRange. **measured** (explains all 22,800 live turns of our cat;
  the old 90-degree cone missed 987 sightings).
- Line of sight: Bresenham line; walls and holes between the two ends block it. The blocking tile
  itself is listed in `visible`. Floor and tables don't block. **rules** (walls/holes block) / **guess** (algorithm)
- `visible` includes wall tiles in view. **guess**
- A mouse on a table tile in view is spotted with probability tableSpotChance, rolled each turn,
  also when adjacent. **measured** (0.35)
- Scent: the mouse marks the tile it ends each turn on. Strength = `scentKeep ^ age` (**measured**), age 0
  for last turn's tile; tiles at 0 or less are dropped; 2 decimals. Reported for tiles within
  smellRange (Euclidean) of the cat; **walls do not block smell**. **guess**

## Mouse
- Vision: disc of radius mouseViewRange with the same line of sight. From inside a hole it sees out
  through the entrance. Empty while tunneling. **rules** (tunnel) / **measured** (rest: the model agrees with
  what our mouse saw on all 20,685 live turns)
- Bell: `round1(max(0, euclidean distance + normal(0, bellNoise)))` (**measured**: sd 2.75) if the distance is
  within bellRange (+ sprintBellBonus when the cat sprinted on the previous turn), else null.
  Heard inside holes; null while tunneling. `bellLoud` = cat sprinted last turn and bell != null.
  **rules** (null cases, loud) / **guess** (formula)
- Moving into a wall does nothing. The mouse can walk into any hole from its entrance; holes are the
  only way to deliver.
- `heavy`: while carrying, each turn independently has heavyChance of making the move do nothing.
  Drop and tunnel are unaffected. **guess**
- Drop: valid only when carrying, not in a hole, and no cheese already on the tile. A valid drop uses
  the whole turn (the `move` is ignored). An invalid drop is ignored and the move happens. The cheese
  can't be picked up again until the mouse steps off the tile; any successful move clears that. **rules** / **guess** (invalid-drop handling, stacking)
- Pickup happens on the turn the mouse steps on the cheese, unless it is caught that same turn.
- Delivery happens on the turn the mouse walks into a hole while carrying. **rules**
- Tunnel: from inside a hole, `tunnel: k` (k a different, existing hole) starts a trip of
  `ceil(Manhattan distance * tunnelTurnsPerTile)` turns (**measured**). The next observation shows `turnsLeft` = that number;
  it counts down one per turn; when it would reach 0 the mouse is in hole k. During the trip
  `inHole` is null, `x,y` stay at the departure hole, `visible` is empty, `bell` is null and the cat
  can't see or catch it. Invalid tunnel targets are ignored (the `move` still happens). **guess**

## Catching
- Caught if, after both moves, the mouse is on any tile the cat entered this turn (both sprint tiles),
  or on the cat's tile if it stayed, or they swapped (mouse went B->A while the cat went A->B,
  including either half of a sprint). A mouse in a hole or tunnel is never caught. **rules**
- On a catch: cat +catchPoints, carried cheese is lost (respawn scheduled), the mouse respawns in a
  **uniformly random hole** immediately. Event `caught` x,y = the tile where the mouse was caught. **guess** (hole choice, x,y)

## Hiding tax
- Counts every turn that ENDS with the mouse in a hole or tunnel, including the starting turns, but
  not the turn it is caught (it spent that turn outside). Every `hidingTaxEvery` counted turns
  (cumulative, not consecutive): cat +1 and a `hidingTax` event. **rules** (every 15, total) / **guess** (exact counting)

## Cheese
- The number of cheeses (floor + carried + waiting to respawn) is constant. **rules**
- A new cheese appears `cheeseRespawnDelay` turns after a delivery or a catch while carrying (event
  on that turn: `cheeseSpawned`). Dropped cheese stays on the floor and is not respawned. **guess**
- Spawn tile: uniformly random floor/table tile that is not a hole entrance, not under the cat or
  the mouse, and without cheese. **guess**

## Bots and time
- `createBot` per leg in a fresh `node:vm` context; Math.random seeded per leg and role.
- Over 50 ms in one act → STAY (counted as timeout). Exception → STAY (error). Invalid move → STAY
  (invalid); optional fields of the wrong type are ignored instead. createBot failing or taking
  > 500 ms → the bot STAYs all game. Once the 5 s game total is exceeded the bot STAYs for the rest
  of the leg (the call that crosses the line is STAY too). **rules** / **guess** (counting details)
- Arena runs without a hard interrupt by default (slow calls are still measured and turned into
  STAY, but an infinite loop would hang); `--strict` adds node:vm interrupts at ~0.1 ms per call.
- console.log: up to 20 lines per turn kept in the turn record. **rules**

## Arena
- Both legs of a house use the same engine seed, so the cheese spawns and random rolls start the
  same in both legs (a deterministic bot against itself scores exactly 0 diff).
