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
Calibrated 2026-11-25 against 4 real meow.tel turn logs (`replays/`, `docs/REPLAY_ANALYSIS.md`): stamina, sprint cost, regen, cheese count, view ranges, `kitchen` kind. The other ranges are still guesses. Per-kind overrides in `KIND_RANGES`; layout knobs in `LAYOUT_RANGES`.

| Param | Range | How the engine uses it |
|---|---|---|
| catViewRange | 5-8 (cottage 5-8, kitchen 5-7, mansion 6-10); real 7 cottage, 6 kitchen | forward reach of the vision cone |
| catNearRange | 1.5-2.5 | Euclidean radius seen all around the cat |
| mouseViewRange | 3-5 (integer); real 4 in both houses | Euclidean radius seen all around the mouse |
| tableSpotChance | 0.1-0.35 (pantry 0.1-0.25) | per-turn chance to spot a visible mouse on a table |
| scentDecay | 0.04-0.12 | strength lost per turn, linear |
| smellRange | 2-4 | Euclidean radius of reported scent |
| bellRange | 6-11 | max Euclidean distance the bell is heard |
| bellNoise | 0.5-1.5 | uniform noise added to the bell distance |
| sprintBellBonus | 3-6 | extra bell range the turn after a sprint |
| staminaMax | 20-32; real 23, 30 | starting and max stamina |
| sprintCost | round(staminaMax / 5); real 5 (max 23), 6 (max 30) | stamina per sprint |
| staminaRegen | 1; real exactly 1 | stamina per turn without a sprint |
| heavyChance | 0.2-0.5 | per-turn chance a carrying mouse can't move |
| tunnelTurnsPerTile | 0.15-0.4 (ranch 0.1-0.3) | trip = ceil(Euclidean hole distance x this), min 1 |
| cheeseCount | 5-6 for every kind; real 5 (cottage), 6 (kitchen) | constant cheeses in play |
| cheeseRespawnDelay | 3-10 | turns from delivery/loss to the new cheese |

## Houses (`sim/mapgen.js`)
- Layout is recursive division (rooms + 1-tile doorways) plus random extra doorways for loops. Real
  houses may look different (open plans, pillars, irregular rooms). **guess**
- Sizes: cottage 15-21 x 11-15 (real 19x13), kitchen 23-27 x 15-19 (real 25x17), pantry 19-31 x 13-21, ranch 25-37 x 15-23, mansion 29-41 x 21-31. **guess**
- Holes: cottage 3-5 (real 4), kitchen 4 (real 4), mansion 3-5, pantry 4-7, ranch 8-14; at least 2. Holes never touch each other
  and are spread out. **guess**
- Tables: 2-7% of floor, pantry 15-25%, in clusters of 1-4; never on a hole entrance. **guess**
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
- Vision: cone = tiles with forward distance 1..catViewRange and sideways offset <= forward
  distance (90 degrees); plus a disc of radius catNearRange. **guess**
- Line of sight: Bresenham line; walls and holes between the two ends block it. The blocking tile
  itself is listed in `visible`. Floor and tables don't block. **rules** (walls/holes block) / **guess** (algorithm)
- `visible` includes wall tiles in view. **guess**
- A mouse on a table tile in view is spotted with probability tableSpotChance, rolled each turn,
  also when adjacent. **guess**
- Scent: the mouse marks the tile it ends each turn on. Strength = `1 - age * scentDecay`, age 0
  for last turn's tile; tiles at 0 or less are dropped; 2 decimals. Reported for tiles within
  smellRange (Euclidean) of the cat; **walls do not block smell**. **guess**

## Mouse
- Vision: disc of radius mouseViewRange with the same line of sight. From inside a hole it sees out
  through the entrance. Empty while tunneling. **rules** (tunnel) / **guess** (rest)
- Bell: `round1(max(0, euclidean distance + uniform(-bellNoise, bellNoise)))` if the distance is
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
  `ceil(distance * tunnelTurnsPerTile)` turns. The next observation shows `turnsLeft` = that number;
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
