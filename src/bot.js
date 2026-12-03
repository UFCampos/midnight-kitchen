// Midnight Kitchen bot v1: one file, both roles (cat and mouse).
//
// How to read this file, top to bottom:
//   0. types        JSDoc shapes from the official starter (editor autocomplete)
//   1. constants    every tuning number, named, with the reason behind it
//   2. grid utils   tiles, neighbours, BFS distance maps (cached), Dijkstra
//   3. estimation   numbers the house hides from us, learned while playing
//   4. cat          belief map of the mouse, chase / pounce / intercept, scent, guard
//   5. mouse        where can the cat be, safe routes to cheese and holes, tunnels
//   6. createBot    wiring, try/catch safety net, debug output limits
//
// Plain JavaScript, no imports. The site defines nothing for us: everything
// below is computed from `setup` and the observations.

// ============================================================================
// 0. Types (JSDoc, same shapes as docs/RULES.md -> Types)
// ============================================================================

/** x is the column, y is the row. (0, 0) is the top-left corner. N is y - 1, S is y + 1, E is x + 1, W is x - 1. */
/** @typedef {'N' | 'S' | 'E' | 'W'} Dir */
/** @typedef {[x: number, y: number]} Tile */

/**
 * A mouse hole. Its position in map.holes is the hole number used by `tunnel` and `inHole`.
 * @typedef {Object} Hole
 * @property {number} x
 * @property {number} y
 * @property {{ x: number, y: number }} entrance   the one floor tile next to the hole, the only way in or out
 */

/**
 * @typedef {Object} GameMap
 * @property {number} width
 * @property {number} height
 * @property {string[]} rows    '#' wall, '.' floor, 'T' table, 'H' mouse hole. The tile at (x, y) is rows[y][x].
 * @property {Hole[]} holes
 */

/**
 * The only numbers your bot is told.
 * @typedef {Object} PublicRules
 * @property {number} maxTurns         turns in a game
 * @property {number} catchPoints      points for a catch
 * @property {number} cheesePoints     points for a delivery
 * @property {number} hidingTaxEvery   turns in holes or tunnels per point for the cat
 * @property {number} botTimeMs        per act call
 * @property {number} gameTimeMs       all act calls of one game together
 * @property {number} initTimeMs       for createBot
 * @property {number} debugMaxChars
 * @property {number} debugMaxTiles
 */

/**
 * @typedef {Object} Setup
 * @property {'cat' | 'mouse'} role
 * @property {GameMap} map
 * @property {PublicRules} rules
 */

/**
 * Every event has a `type`. Both bots get the same events.
 * @typedef {{ type: 'caught', x: number, y: number, respawnHole: number }
 *         | { type: 'pickup', x: number, y: number }
 *         | { type: 'dropped', x: number, y: number }
 *         | { type: 'delivered', hole: number }
 *         | { type: 'cheeseSpawned' }
 *         | { type: 'hidingTax' }} GameEvent
 */

/** @typedef {[x: number, y: number, strength: number]} ScentTile   strength 0..1, 1 = the mouse was just here */

/**
 * @typedef {Object} CatObservation
 * @property {number} turn                  1 on the first turn, maxTurns on the last
 * @property {number} maxTurns
 * @property {'cat'} role
 * @property {{ cat: number, mouse: number }} score
 * @property {{ x: number, y: number, facing: Dir, stamina: number }} you   you start facing N with full stamina
 * @property {{ x: number, y: number, carrying: boolean } | null} mouse      null unless you can see it
 * @property {Tile[]} visible               every tile you can see this turn
 * @property {ScentTile[]} scent            nearby tiles that smell of mouse
 * @property {Tile[]} cheese                every cheese on the floor, seen or not
 * @property {GameEvent[]} events
 */

/**
 * @typedef {Object} MouseSelf
 * @property {number} x
 * @property {number} y
 * @property {boolean} carrying
 * @property {number | null} inHole                          hole number, or null when you are not in a hole
 * @property {{ to: number, turnsLeft: number } | null} tunneling
 * @property {boolean} heavy                                 true = a move this turn does nothing (only when carrying)
 */

/**
 * @typedef {Object} MouseObservation
 * @property {number} turn
 * @property {number} maxTurns
 * @property {'mouse'} role
 * @property {{ cat: number, mouse: number }} score
 * @property {MouseSelf} you
 * @property {{ x: number, y: number, facing: Dir, stamina: number } | null} cat   null unless you can see it
 * @property {number | null} bell           rough straight-line distance to the cat in tiles, one decimal; null when it is too far to hear or you are in a tunnel
 * @property {boolean} bellLoud             true when the cat sprinted last turn and you heard it
 * @property {Tile[]} visible               empty while you are in a tunnel
 * @property {Tile[]} cheese                every cheese on the floor, seen or not
 * @property {GameEvent[]} events
 */

/**
 * The object form of an action. Every field except `move` is optional.
 * @typedef {Object} ActionObject
 * @property {Dir | 'STAY'} move
 * @property {boolean} [sprint]      cat: move 2 tiles; without enough stamina you move 1
 * @property {Dir} [look]            cat: face this way (works with any move)
 * @property {number} [tunnel]       mouse, inside a hole: travel to this hole number
 * @property {boolean} [drop]        mouse, carrying, not in a hole: put the cheese down (uses your turn)
 * @property {string} [debug]        shown in your replay next to this turn (up to debugMaxChars)
 * @property {Array<[x: number, y: number, weight: number]>} [debugTiles]   drawn on the board (up to debugMaxTiles)
 */

/**
 * A plain string ('N', 'S', 'E', 'W' or 'STAY') or an ActionObject. Anything else counts as STAY.
 * @typedef {Dir | 'STAY' | ActionObject} Action
 */

// ============================================================================
// 1. Constants
// ============================================================================

const DIRS = ['N', 'E', 'S', 'W'];
const STEP = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const CLOCKWISE = { N: 'E', E: 'S', S: 'W', W: 'N' };

// Tile kinds, stored in a Uint8Array so lookups are cheap.
const WALL = 0;
const FLOOR = 1;
const TABLE = 2;
const HOLE = 3;

// "Unreachable" in distance maps. Fits in an Int16Array and is far above any real path.
const FAR = 30000;
// Game time budget (rules.gameTimeMs, 5 s): running out means standing still for the rest of
// the game. Real game: our mouse ran out on a mansion against a cat it heard from far away
// every turn. Past this share of the budget the mouse switches to a cheap mode (see buildMouseView).
const CHEAP_MODE_SHARE = 0.7;
// Per turn (rules.botTimeMs, 50 ms): a turn that used this share of it is a warning (slow machine,
// huge belief set): think cheaply on the next turn too.
const SLOW_TURN_SHARE = 0.4;

// Used only if the site ever omits a rule; the real values come from setup.rules.
const FALLBACK_RULES = {
  maxTurns: 400, catchPoints: 3, cheesePoints: 3, hidingTaxEvery: 15,
  botTimeMs: 50, gameTimeMs: 5000, initTimeMs: 500, debugMaxChars: 200, debugMaxTiles: 50,
};

// ---- cat tuning
// After this many turns without news, stop hunting the belief and guard the cheese. v7 hunted for 12 and, on
// its worst live legs, was hunting 31% of the turns and on its guard tile at 10% of the pickups.
const BELIEF_FRESH_TURNS = 6;
const TABLE_KEEP = 0.35;         // a table tile we see keeps this share of belief: the mouse may be hidden under it
const TUNNEL_LEAK = 0.03;        // share of the belief in each hole that spreads to all holes per turn (tunnels)
const SCENT_DECAY_GUESS = 0.05;  // scent strength lost per turn, until we measure the real value
// Weaker scent is too old to use (to follow or to move the belief): it leads where the mouse was, away from
// our guard tile. v7 used 0.15; 0.4 together with 6 hunting turns kept the cat on station (docs/EXPERIMENTS.md, v8).
const SCENT_MIN = 0.4;
const SCENT_TRUST = 0.5;         // how far a fresh scent pulls the belief toward it (0 = ignore, 1 = replace)
const SCENT_MAX_RADIUS = 8;      // cap on how far the mouse may have walked since leaving the scent
const HUNT_DIST_WEIGHT = 0.1;    // prefer nearby belief peaks: score = mass / (1 + w * distance)
const TARGET_COMMIT_TURNS = 8;   // keep a hunt target this long unless a much better one shows up (no zigzag)
const COMMIT_RATIO = 0.6;        // ...where "much better" means the old target scores under 60% of the best
const GUARD_SWITCH_RATIO = 0.8;  // switch guarded cheese only if the new one is 20% closer to the mouse (expected)
const GUARD_SLACK = 2;           // turns to spare we want when cutting off a carrier from our waiting tile
const CHASE_SPRINT_DIST = 3;     // sprint after a visible mouse we cannot intercept only when this close
// A carrier moves 0.64 tiles a turn (live): sprinting, we close in 1.4 tiles a turn, so chase it hard.
// Not from farther: a mouse that drops its cheese when chased (v4's does) leaves us without the stamina
// for the final pounce (8 steps: better against the live models, worse against v4 in the arena).
const CHASE_SPRINT_CARRIER = 5;  // ...or a visible carrier this close (cat steps)
const BELIEF_DEBUG_TILES = 10;   // how many top belief tiles to draw in the replay
// A mouse carrying cheese walks to a hole, slowly (heavy turns). We know where it picked
// the cheese up (event), so we can cut its way home instead of chasing a blurry belief.
const CARRIER_SPEED_GUESS = 0.65; // tiles per turn of a carrying mouse (live: 0.64 over 1,809 carries)
const CARRIER_GRACE_TURNS = 6;    // keep cutting this many turns past when it should have got home
// Cutting off a carrier we cannot reach in time: still sprint to its hole if we are at most this many turns
// late (its heavy turns may hold it up). Later than that the carrier is gone: we go back to guarding instead
// (v5-v7 walked on to its hole; always sprinting there lost to a mouse that reads our stamina).
const LATE_SPRINT_TURNS = 2;

// ---- mouse tuning
const DEFAULT_CAT_SPRINTS = 3;   // assume a fresh cat can sprint this many times until we learn the cost
// The bell is noisy: measured live, reading - true distance has sd 2.75 at every distance
// (docs/SIM_FIDELITY.md). A ring of +-4.5 tiles holds the cat about 9 times out of 10.
const BELL_TOLERANCE = 4.5;      // accept cat tiles this far off the heard distance
const TRACKED_MAX_TILES = 80;    // a cat-position set this small is real information worth avoiding...
const TRACKED_MAX_SHARE = 0.25;  // ...if it is also under a quarter of the house ("anywhere" is no information)
const HEAVY_PRIOR_RATE = 0.3;    // guessed share of heavy turns before we have carried any cheese...
const HEAVY_PRIOR_WEIGHT = 4;    // ...counted as if we had seen this many turns of it
const MAX_HEAVY_RATE = 0.8;      // never assume we are slower than 1 move in 5 turns
const TUNNEL_TURNS_PER_TILE_GUESS = 0.3; // tunnel trip turns per tile of distance between holes, until measured
const TUNNEL_MIN_GAIN = 6;       // tunnel only if it saves at least this many turns (avoids hole ping-pong)
const MAX_BOLD_SLACK = 2;        // patience cap: never accept more than 2 turns of worst-case risk (see riskTolerance)
const CAT_VIEW_GUESS = 6;        // how far a cat sees, when rules.catVisionRange is missing
const CONE_PENALTY = 2;          // extra cost for walking where a seen cat is looking
// Extra cost of a tile by "slack" = turns the cat needs to get there minus turns we need.
// slack <= 0 means the cat can be there first: almost a wall. Then it fades quickly.
const SLACK_PENALTIES = [30, 8, 3, 1]; // for slack <= 0, <= 1, <= 2, <= 3; 0 beyond
// An unseen cat is somewhere in a set of tiles. We reason about a few spread-out
// tiles of that set ("hypotheses") instead of only its worst tile: a route is
// safe when few hypotheses could beat us on it. Measured in v1 games: the mouse
// almost never got caught by a cat it had only heard, yet it hid from it a lot.
const CAT_HYPOTHESES = 12;       // how many sample tiles summarise the cat-position set
const RISK_SHARE_OK = 0.25;      // a route is safe if at most this share of the hypotheses can beat us on it
// Hiding forever loses too (real game: 0 deliveries, 24 tax points against a cat that never moved).
// Waiting on a hole's door tile instead of inside: allowed while the cat needs at least this many turns to get
// there (worst case over where it may be). One step takes us back in, so 3 leaves a turn to spare.
const DOOR_SAFE_TURNS = 3;
// After the cat chased us off a door into its hole, stepping back out onto that door needs one more turn of
// margin for this many turns. Live v9 vs BSantiagoBurke (0-10, 162 hidden turns), a cat pacing at the edge of
// the safe distance had us going in and out every turn, taxed half the time (apaggi-like reproduces it).
const CHASED_IN_TURNS = 10;
const MAX_HIDE_TURNS = 15;       // after this many turns waiting in a row, go for cheese anyway (tunnelling counts as hiding too)
// Patience (turns waited) survives a quick in-and-out: it starts over after a pickup or this many turns out of the
// holes on a trip (waiting on a door does not count). Live v10 vs cubo1991 (0-23, 346 hidden turns): 33 of our 34
// exits turned straight back at the door, and resetting the count on each exit kept us from ever being fed up.
const TRIP_RESET_TURNS = 10;
// After leaving a hole because a cat is parked by its door, keep away from that hole until we see the cat
// elsewhere, for at most this many turns (out of earshot, the tunnel costs would send us straight back to it).
const CAMPED_HOLE_TURNS = 100;
// A cat seen on the same tile this many times in a row is parked (a camper), not passing by.
const PARKED_SIGHTINGS = 5;
// Out of earshot, the cat-position set is "anywhere" and used to carry no danger at all, so from a far hole
// the hole next to a guarded cheese looked free again. Live v12: 20 of 113 mouse legs tunnelled back and
// forth 5+ times (benser22 6-16 and Mikecostello407 6-20 with 254 and 313 hidden turns), against cats that
// guard a spot and rush the door when we show up. So, while we cannot hear it, the cat is assumed to be still
// where we last saw it (the "ghost"), with a weight that fades to 0 over this many turns. The ghost only
// changes costs (which hole, cheese or route), never the risk that decides whether to leave at all.
const GHOST_TURNS = 40;
// A stand-off: we head for a hole with the cat in sight and get no closer to its door, dodging beside the cat
// (it holds the door, or the way to it). Live v13: 13 of 113 mouse legs had one of 20+ turns, 6 ended 0-0 after
// 350+ turns of it (Agustin, Imanol, Timothy...). After this many turns in a row we give that hole up for
// BLOCKED_HOLE_TURNS and hide elsewhere. Not at once: a cat that leaves the door to pounce often lets us slip in.
const STANDOFF_TURNS = 15;
const BLOCKED_HOLE_TURNS = 60;
// Real game: caught twice carrying cheese toward a cat seen 2-3 tiles away (heavy turns pin us).
// Live: 31 drops in one game. We dropped because the cat was coming, stepped off, and picked the
// same cheese up again next turn (it is the closest), with the same cat still coming.
// Live (Imanol, Bruno): picked up a cheese 2-3 tiles from a cat in sight, dropped it at once (cat close),
// picked it up again, dropped it... until caught. With the cat that close a pickup only leads to a drop.
const PICKUP_CAT_STEPS = 5;      // leave alone a cheese a seen cat can reach in this many steps
const DROP_COOLDOWN_TURNS = 5;   // after dropping a cheese, leave that one alone for this many turns (live: back on it 2 turns later)
const DROP_NEAR_CAT = 3;         // carrying on an unsafe route: drop if a seen cat is this many steps away (sprint 2 + 1)

// ============================================================================
// 2. Grid and pathfinding utils
// ============================================================================
// A tile (x, y) is stored as one number, its index y * width + x. Typed arrays
// indexed by tile keep every per-turn computation linear in the map size.

/** Build the static map: tile kinds, holes and the two movement graphs. */
function makeGrid(map) {
  const W = map.width;
  const H = map.height;
  const size = W * H;
  const kind = new Uint8Array(size);
  for (let y = 0; y < H; y++) {
    const row = map.rows[y] || '';
    for (let x = 0; x < W; x++) {
      const ch = row[x];
      kind[y * W + x] = ch === '.' ? FLOOR : ch === 'T' ? TABLE : ch === 'H' ? HOLE : WALL;
    }
  }

  const holes = (map.holes || []).map((h) => ({
    tile: h.y * W + h.x,
    entrance: h.entrance.y * W + h.entrance.x,
  }));
  for (const h of holes) kind[h.tile] = HOLE;

  // catAdj: floor and tables only (the cat cannot enter holes).
  // mouseAdj: the same, plus each hole linked to its entrance. A hole has no
  // other neighbour, so paths never "pass through" holes.
  const catAdj = new Array(size);
  const mouseAdj = new Array(size);
  const grid = { W, H, size, kind, holes, catAdj, mouseAdj, walkable: [], walkableCount: 0, cache: { cat: new Map(), mouse: new Map() } };
  for (let i = 0; i < size; i++) {
    catAdj[i] = [];
    mouseAdj[i] = [];
    if (!isWalkable(grid, i)) continue;
    grid.walkable.push(i);
    grid.walkableCount++;
    for (const d of DIRS) {
      const n = neighbor(grid, i, d);
      if (isWalkable(grid, n)) {
        catAdj[i].push(n);
        mouseAdj[i].push(n);
      }
    }
  }
  for (const h of holes) {
    mouseAdj[h.tile].push(h.entrance);
    mouseAdj[h.entrance].push(h.tile);
  }
  return grid;
}

function tileIndex(g, x, y) {
  if (!(x >= 0 && y >= 0 && x < g.W && y < g.H)) return -1;
  return y * g.W + x;
}
function tileX(g, i) { return i % g.W; }
function tileY(g, i) { return (i / g.W) | 0; }

/** Floor or table: where the cat can stand, and the mouse outside holes. */
function isWalkable(g, i) {
  return i >= 0 && (g.kind[i] === FLOOR || g.kind[i] === TABLE);
}

/** Index of the tile one step in `dir`, or -1 if it is off the map. */
function neighbor(g, i, dir) {
  const x = tileX(g, i) + STEP[dir][0];
  const y = tileY(g, i) + STEP[dir][1];
  return tileIndex(g, x, y);
}

/** The direction that goes from tile a to the adjacent tile b ('STAY' if not adjacent). */
function dirBetween(g, a, b) {
  for (const d of DIRS) if (neighbor(g, a, d) === b) return d;
  return 'STAY';
}

function manhattan(g, a, b) {
  return Math.abs(tileX(g, a) - tileX(g, b)) + Math.abs(tileY(g, a) - tileY(g, b));
}
function euclid(g, a, b) {
  return Math.hypot(tileX(g, a) - tileX(g, b), tileY(g, a) - tileY(g, b));
}

/** A [x, y] pair from an observation as a tile index (-1 if malformed). */
function tileOf(g, pair) {
  return Array.isArray(pair) ? tileIndex(g, pair[0], pair[1]) : -1;
}

/** Uint8Array with 1 on every tile listed in obs.visible. */
function visibleMask(g, tiles) {
  const mask = new Uint8Array(g.size);
  for (const t of tiles || []) {
    const i = tileOf(g, t);
    if (i >= 0) mask[i] = 1;
  }
  return mask;
}

/** Breadth-first search from several sources at once. Returns steps to every tile (FAR if unreachable). */
function bfs(g, adj, sources, maxDepth = FAR) {
  const dist = new Int16Array(g.size).fill(FAR);
  const queue = new Int32Array(g.size);
  let head = 0;
  let tail = 0;
  for (const s of sources) {
    if (s >= 0 && dist[s] !== 0) {
      dist[s] = 0;
      queue[tail++] = s;
    }
  }
  while (head < tail) {
    const cur = queue[head++];
    const next = dist[cur] + 1;
    if (next > maxDepth) continue;
    for (const n of adj[cur]) {
      if (dist[n] === FAR) {
        dist[n] = next;
        queue[tail++] = n;
      }
    }
  }
  return dist;
}

/**
 * Distance map from one tile, cached: the map never changes, so each source is
 * searched once per leg. ~1300 tiles x 2 bytes per map; a leg touches at most a
 * few hundred sources, so memory stays small.
 * @param {'cat' | 'mouse'} graph
 */
function distanceFrom(g, graph, source) {
  const cache = g.cache[graph];
  let dist = cache.get(source);
  if (!dist) {
    dist = bfs(g, graph === 'cat' ? g.catAdj : g.mouseAdj, [source]);
    cache.set(source, dist);
  }
  return dist;
}

/** Follow a distance map downhill from `start`: the shortest path toward its sources (start excluded). */
function walkDownhill(g, adj, dist, start, maxLen) {
  const path = [];
  let cur = start;
  while (path.length < maxLen && dist[cur] > 0 && dist[cur] < FAR) {
    let next = -1;
    for (const n of adj[cur]) if (dist[n] === dist[cur] - 1) { next = n; break; }
    if (next < 0) break;
    path.push(next);
    cur = next;
  }
  return path;
}

/** Minimal binary heap keyed by a number, for Dijkstra. */
class MinHeap {
  constructor() { this.keys = []; this.vals = []; }
  get size() { return this.keys.length; }
  push(key, val) {
    const k = this.keys;
    const v = this.vals;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p];
      i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.keys;
    const v = this.vals;
    const top = v[0];
    const lastKey = k.pop();
    const lastVal = v.pop();
    if (k.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= k.length) break;
        const c = l + 1 < k.length && k[l + 1] < k[l] ? l + 1 : l;
        if (k[c] >= lastKey) break;
        k[i] = k[c]; v[i] = v[c];
        i = c;
      }
      k[i] = lastKey; v[i] = lastVal;
    }
    return top;
  }
}

/** Dijkstra from `start` where entering tile n costs stepCost[n]. Returns costs and back-pointers. */
function cheapestPaths(g, adj, start, stepCost) {
  const cost = new Float64Array(g.size).fill(Infinity);
  const prev = new Int32Array(g.size).fill(-1);
  const heap = new MinHeap();
  cost[start] = 0;
  heap.push(0, start);
  while (heap.size > 0) {
    const cur = heap.pop();
    for (const n of adj[cur]) {
      const c = cost[cur] + stepCost[n];
      if (c < cost[n]) {
        cost[n] = c;
        prev[n] = cur;
        heap.push(c, n);
      }
    }
  }
  return { cost, prev };
}

/** Rebuild the path start -> goal from Dijkstra back-pointers (start excluded, goal included). */
function pathTo(prev, start, goal) {
  const path = [];
  for (let cur = goal; cur !== start && cur >= 0; cur = prev[cur]) path.push(cur);
  return path.reverse();
}

/**
 * Turns a cat needs to cover `steps` tiles if it can still sprint `sprints` times.
 * Sprints go first (2 tiles per turn), then 1 tile per turn. Regen is ignored: it is slow.
 */
function turnsToCover(steps, sprints) {
  if (steps >= FAR) return FAR;
  if (steps <= 2 * sprints) return Math.ceil(steps / 2);
  return sprints + (steps - 2 * sprints);
}

// ============================================================================
// 3. Online parameter estimation
// ============================================================================
// The house hides its numbers. Each estimate starts from a cautious guess and
// is replaced by what we measure. Only estimates that change a decision are kept.

// ---- cat side

function newCatEstimates() {
  return {
    sprintCost: null,                // stamina lost by one sprint (null = not measured yet)
    regen: null,                     // stamina gained per non-sprint turn (shown in debug, for tuning)
    viewRange: 0,                    // farthest tile we have seen (used to aim `look`)
    scentDecay: SCENT_DECAY_GUESS,   // strength lost per turn
    scentSamples: 0,
  };
}

/** Learn from the difference between last turn and this one. `prev` is null on turn 1. */
function updateCatEstimates(g, est, prev, obs, here) {
  const stamina = obs.you.stamina;
  for (const t of obs.visible || []) {
    const i = tileOf(g, t);
    if (i >= 0) est.viewRange = Math.max(est.viewRange, euclid(g, here, i));
  }
  if (!prev) return;

  // Stamina: a sprint that really moved 2 tiles costs exactly the drop (no regen on sprint turns);
  // a rise on a normal turn is the regen.
  const delta = stamina - prev.stamina;
  if (prev.sprinted && manhattan(g, prev.here, here) === 2 && delta < 0) est.sprintCost = -delta;
  else if (!prev.sprinted && delta > 0) est.regen = delta;

  // Scent: a tile that got weaker since last turn tells us the per-turn decay.
  // A moving average smooths out tiles that the mouse refreshed.
  for (const s of obs.scent || []) {
    const before = prev.scent.get(tileOf(g, s));
    if (before === undefined || !(s[2] < before)) continue;
    const sample = before - s[2];
    est.scentDecay = est.scentSamples === 0 ? sample : 0.8 * est.scentDecay + 0.2 * sample;
    est.scentSamples++;
  }
}

function catCanSprint(est, stamina) {
  return est.sprintCost === null ? stamina > 0 : stamina >= est.sprintCost;
}

/** Sprints we can afford right now. Unknown cost: assume just one, to plan conservatively. */
function catSprintsLeft(est, stamina) {
  if (est.sprintCost === null) return stamina > 0 ? 1 : 0;
  return Math.floor(stamina / est.sprintCost);
}

/** Compact summary for the replay, so we can read off what this house is like. */
function describeCatEstimates(est) {
  const n = (v, digits) => (v === null ? '?' : +v.toFixed(digits));
  return `[sprint ${n(est.sprintCost, 1)} regen ${n(est.regen, 2)} view ${n(est.viewRange, 1)} decay ${n(est.scentDecay, 3)}]`;
}

/** Turns since the mouse left a scent of this strength. */
function scentAge(est, strength) {
  return (1 - strength) / Math.max(est.scentDecay, 0.001);
}

// ---- mouse side

function newMouseEstimates() {
  return {
    bellRange: 0,                    // farthest bell heard: if we hear nothing, the cat is at least this far
    carryTurns: 0,                   // turns spent carrying outside a hole...
    heavyTurns: 0,                   // ...and how many of them were heavy
    tunnelPerTile: TUNNEL_TURNS_PER_TILE_GUESS,
    catSprintCost: null,             // stamina a sprint costs the cat, seen on its stamina bar
    viewRange: 0,                    // how far we see (shown in debug, for tuning)
  };
}

function updateMouseEstimates(g, est, mem, obs) {
  const you = obs.you;
  if (typeof obs.bell === 'number') est.bellRange = Math.max(est.bellRange, obs.bell);
  if (you.carrying && you.inHole === null && !you.tunneling) {
    est.carryTurns++;
    if (you.heavy) est.heavyTurns++;
  }
  const here = tileIndex(g, you.x, you.y);
  if (here >= 0) {
    for (const t of obs.visible || []) {
      const i = tileOf(g, t);
      if (i >= 0) est.viewRange = Math.max(est.viewRange, euclid(g, here, i));
    }
  }

  // Tunnel speed: the first turnsLeft we see after asking for a tunnel, per tile of distance.
  if (mem.pendingTunnel) {
    const { from, to } = mem.pendingTunnel;
    const tiles = manhattan(g, g.holes[from].tile, g.holes[to].tile);
    if (you.tunneling && tiles > 0) est.tunnelPerTile = you.tunneling.turnsLeft / tiles;
    mem.pendingTunnel = null;
  }

  // Cat sprint cost: the cat moved 2 tiles between two consecutive sightings and lost stamina.
  const cat = obs.cat;
  const last = mem.lastSeenCat;
  if (cat && last && last.turn === obs.turn - 1) {
    const moved = Math.abs(cat.x - last.x) + Math.abs(cat.y - last.y);
    const drop = last.stamina - cat.stamina;
    if (moved === 2 && drop > 0) est.catSprintCost = drop;
  }
}

function describeMouseEstimates(est) {
  return `[bell ${est.bellRange} heavy ${heavyRate(est).toFixed(2)} tunnel ${est.tunnelPerTile.toFixed(2)}/tile `
    + `catSprint ${est.catSprintCost === null ? '?' : est.catSprintCost} view ${est.viewRange.toFixed(1)}]`;
}

/** Share of carrying turns that are heavy, pulled toward a prior until we have data. */
function heavyRate(est) {
  const rate = (est.heavyTurns + HEAVY_PRIOR_RATE * HEAVY_PRIOR_WEIGHT) / (est.carryTurns + HEAVY_PRIOR_WEIGHT);
  return Math.min(rate, MAX_HEAVY_RATE);
}

/** Expected turns per step: 1 when light, more when carrying (some turns we cannot move). */
function slowFactor(est, carrying) {
  return carrying ? 1 / (1 - heavyRate(est)) : 1;
}

function estimateCatSprints(est, stamina) {
  if (!(stamina > 0)) return 0;
  if (est.catSprintCost === null) return DEFAULT_CAT_SPRINTS;
  return Math.floor(stamina / est.catSprintCost);
}

/** Tunnel trip length. The real distance metric is unknown; Manhattan between holes is our model. */
function tunnelTurns(g, est, from, to) {
  return Math.round(est.tunnelPerTile * manhattan(g, g.holes[from].tile, g.holes[to].tile)) + 1;
}

// ============================================================================
// 4. Cat
// ============================================================================
// Priorities each turn:
//   1. mouse visible   -> pounce if some move can catch it this turn, else intercept / chase
//   2. fresh scent     -> walk up the trail toward stronger scent
//   3. recent news     -> go to the peak of the belief map (where the mouse probably is)
//   4. no news         -> guard the cheese the mouse is most likely to go for, scanning with `look`
//
// The belief map is a probability per tile (holes included) that the mouse is
// there. Each turn it spreads one step (the mouse moves at most 1), tiles we
// see empty are cleared, and events / sightings collapse it to one tile.

function createCatBrain(ctx) {
  const g = ctx.grid;
  const mem = {
    belief: initialBelief(g),
    est: null,
    prev: null,             // { here, stamina, sprinted, scent } from last turn
    lastInfoTurn: -Infinity,
    target: -1,             // committed search target (avoids oscillating between two peaks)
    targetMode: '',
    targetSince: 0,
    carrier: null,          // { from, turn }: where and when the mouse was last known to carry cheese
    guardCheese: -1,        // the cheese we think the mouse goes for next
    guard: null,            // the waiting tile picked for the current cheese (see pickGuardTarget)
  };

  /** @param {CatObservation} obs @returns {ActionObject} */
  return function think(obs) {
    const here = tileIndex(g, obs.you.x, obs.you.y);
    if (!mem.est) mem.est = newCatEstimates();
    updateCatEstimates(g, mem.est, mem.prev, obs, here);
    updateBelief(ctx, mem, obs, here);

    const action = obs.mouse ? catChase(ctx, mem, obs, here) : catSearch(ctx, mem, obs, here);

    const scent = new Map();
    for (const s of obs.scent || []) scent.set(tileOf(g, s), s[2]);
    mem.prev = { here, stamina: obs.you.stamina, sprinted: !!action.sprint, scent };
    action.debug = `${action.debug} ${describeCatEstimates(mem.est)}`;
    return action;
  };
}

// ---- belief map

/** Before any news the mouse is most likely in a hole (that is where it respawns). */
function initialBelief(g) {
  const b = new Float64Array(g.size);
  if (g.holes.length > 0) {
    for (const h of g.holes) b[h.tile] = 1 / g.holes.length;
    return b;
  }
  return uniformBelief(g, null);
}

/** Equal probability on every tile the mouse could be on and we cannot see. */
function uniformBelief(g, visible) {
  const b = new Float64Array(g.size);
  let n = 0;
  for (let i = 0; i < g.size; i++) {
    if (g.kind[i] !== WALL && !(visible && visible[i] && g.kind[i] === FLOOR)) { b[i] = 1; n++; }
  }
  for (let i = 0; i < g.size; i++) b[i] /= Math.max(n, 1);
  return b;
}

function pointBelief(g, tile) {
  const b = new Float64Array(g.size);
  b[tile] = 1;
  return b;
}

/** One turn passes: each tile shares its mass equally with itself and its neighbours. */
function diffuseBelief(g, b) {
  const next = new Float64Array(g.size);
  for (let i = 0; i < g.size; i++) {
    const p = b[i];
    if (p === 0) continue;
    const adj = g.mouseAdj[i];
    const share = p / (adj.length + 1);
    next[i] += share;
    for (const n of adj) next[n] += share;
  }
  // Tunnels: a little of each hole's mass may now be in any other hole.
  if (g.holes.length > 1) {
    let pool = 0;
    for (const h of g.holes) {
      const out = next[h.tile] * TUNNEL_LEAK;
      next[h.tile] -= out;
      pool += out;
    }
    for (const h of g.holes) next[h.tile] += pool / g.holes.length;
  }
  return next;
}

/** Scale to sum 1. Returns false if everything is zero (our belief was wrong). */
function normalize(b) {
  let sum = 0;
  for (let i = 0; i < b.length; i++) sum += b[i];
  if (!(sum > 1e-12)) return false;
  for (let i = 0; i < b.length; i++) b[i] /= sum;
  return true;
}

/** Where an event tells us the mouse is (-1 if it says nothing about position). */
function eventTile(g, ev) {
  if (!ev) return -1;
  if (ev.type === 'caught' && g.holes[ev.respawnHole]) return g.holes[ev.respawnHole].tile;
  if (ev.type === 'delivered' && g.holes[ev.hole]) return g.holes[ev.hole].tile;
  if (ev.type === 'pickup' || ev.type === 'dropped') return tileIndex(g, ev.x, ev.y);
  return -1;
}

function freshestScent(g, scent) {
  let best = null;
  for (const s of scent || []) {
    const i = tileOf(g, s);
    if (i >= 0 && (!best || s[2] > best.strength)) best = { tile: i, strength: s[2] };
  }
  return best;
}

function updateBelief(ctx, mem, obs, here) {
  const g = ctx.grid;
  let b = diffuseBelief(g, mem.belief);

  // Events describe the previous turn, so we collapse to that tile and spread one step.
  for (const ev of obs.events || []) {
    const at = eventTile(g, ev);
    if (at < 0) continue;
    b = diffuseBelief(g, pointBelief(g, at));
    mem.lastInfoTurn = obs.turn;
    if (ev.type === 'caught') mem.target = -1;
    // Events describe the previous turn.
    mem.carrier = ev.type === 'pickup' ? { from: at, turn: obs.turn - 1 } : null;
  }

  if (obs.mouse) {
    const at = tileIndex(g, obs.mouse.x, obs.mouse.y);
    if (at >= 0) {
      mem.carrier = obs.mouse.carrying ? { from: at, turn: obs.turn } : null;
      mem.belief = pointBelief(g, at);
      mem.lastInfoTurn = obs.turn;
      return;
    }
  }

  // We see these tiles and no mouse: it is not there (except maybe hidden under a table).
  const visible = visibleMask(g, obs.visible);
  for (let i = 0; i < g.size; i++) {
    if (visible[i] && g.kind[i] !== HOLE) b[i] *= g.kind[i] === TABLE ? TABLE_KEEP : 0;
  }
  if (here >= 0) b[here] = 0;

  // A fresh scent: the mouse was there `age` turns ago, so it is within `age` steps of it.
  const fresh = freshestScent(g, obs.scent);
  if (fresh && fresh.strength >= SCENT_MIN) {
    const age = scentAge(mem.est, fresh.strength);
    const radius = Math.min(Math.round(age), SCENT_MAX_RADIUS);
    const ball = bfs(g, g.mouseAdj, [fresh.tile], radius);
    let count = 0;
    for (let i = 0; i < g.size; i++) if (ball[i] <= radius && !(visible[i] && g.kind[i] === FLOOR)) count++;
    if (count > 0) {
      for (let i = 0; i < g.size; i++) {
        b[i] *= 1 - SCENT_TRUST;
        if (ball[i] <= radius && !(visible[i] && g.kind[i] === FLOOR)) b[i] += SCENT_TRUST / count;
      }
      if (age <= BELIEF_FRESH_TURNS) mem.lastInfoTurn = Math.max(mem.lastInfoTurn, obs.turn - Math.round(age));
    }
  }

  if (!normalize(b)) b = uniformBelief(g, visible);
  mem.belief = b;
}

/** Belief as the cat can use it: the mass inside a hole is moved to the hole's entrance. */
function beliefOnCatTiles(g, b) {
  const mass = Float64Array.from(b);
  for (const h of g.holes) {
    mass[h.entrance] += mass[h.tile];
    mass[h.tile] = 0;
  }
  return mass;
}

// ---- chase: the mouse is in sight

/**
 * Would this cat move catch a mouse going from m0 to m1?
 * Rules: same tile at the end, a sprint checks both tiles it crosses, or a swap.
 * @param {number[]} catPath  [start, tile1, (tile2 if sprint)]
 */
function catchesMouse(catPath, m0, m1) {
  if (catPath.length === 1) return catPath[0] === m1;                  // we stay, it walks into us
  for (let k = 1; k < catPath.length; k++) if (catPath[k] === m1) return true;
  for (let k = 0; k + 1 < catPath.length; k++) {
    if (catPath[k] === m1 && catPath[k + 1] === m0) return true;        // we cross on the same edge
  }
  return false;
}

/**
 * Try every cat move (stay, 4 steps, 4 sprints) against every mouse reply
 * (stay or step, holes are a safe escape). Both move at the same time, so we
 * count how many replies get caught and pick the move that catches most.
 * Ties: no sprint (save stamina), then end closer to the mouse.
 */
function bestPounce(g, here, mouseTile, canSprint) {
  const replies = [mouseTile, ...g.mouseAdj[mouseTile]];
  const moves = [{ dir: 'STAY', sprint: false, path: [here] }];
  for (const d of DIRS) {
    const one = neighbor(g, here, d);
    if (!isWalkable(g, one)) continue;
    moves.push({ dir: d, sprint: false, path: [here, one] });
    const two = neighbor(g, one, d);
    if (canSprint && isWalkable(g, two)) moves.push({ dir: d, sprint: true, path: [here, one, two] });
  }

  // Compare moves by (catches desc, no-sprint first, distance after asc).
  const isBetter = (a, b) => {
    if (a.catches !== b.catches) return a.catches > b.catches;
    if (a.sprint !== b.sprint) return !a.sprint;
    return a.after < b.after;
  };
  let best = null;
  for (const m of moves) {
    let catches = 0;
    for (const r of replies) if (g.kind[r] !== HOLE && catchesMouse(m.path, mouseTile, r)) catches++;
    const candidate = { ...m, catches, after: manhattan(g, m.path[m.path.length - 1], mouseTile), replies: replies.length };
    if (!best || isBetter(candidate, best)) best = candidate;
  }
  return best;
}

/**
 * Where to meet a visible mouse. We guess its goal (a hole if it carries cheese,
 * else the nearest cheese), walk its shortest path, and take the first tile we
 * can reach no later than it does. If we only make it by sprinting, say so.
 */
function interceptPlan(ctx, mem, obs, here, mouseTile) {
  const g = ctx.grid;
  const holeTiles = g.holes.map((h) => h.tile);
  const cheese = (obs.cheese || []).map((c) => tileOf(g, c)).filter((i) => isWalkable(g, i));
  const goals = obs.mouse.carrying || cheese.length === 0 ? holeTiles : cheese;
  const goalDist = bfs(g, g.mouseAdj, goals);
  const mousePath = walkDownhill(g, g.mouseAdj, goalDist, mouseTile, 60);

  const catDist = distanceFrom(g, 'cat', here);
  const sprints = catSprintsLeft(mem.est, obs.you.stamina);
  for (let i = 0; i < mousePath.length; i++) {
    const tile = mousePath[i];
    if (g.kind[tile] === HOLE) break;            // we cannot follow it in
    const mouseTurns = obs.mouse.carrying ? (i + 1) / CARRIER_SPEED_GUESS : i + 1;
    if (catDist[tile] <= mouseTurns) return { target: tile, sprint: false, why: 'intercept' };
    if (turnsToCover(catDist[tile], sprints) <= mouseTurns) return { target: tile, sprint: true, why: 'intercept (sprint)' };
  }
  // Too late to cut it off: follow it, and sprint when close (a carrying mouse stalls on heavy turns).
  const sprintWithin = obs.mouse.carrying ? CHASE_SPRINT_CARRIER : CHASE_SPRINT_DIST;
  return { target: mouseTile, sprint: catDist[mouseTile] <= sprintWithin, why: 'chase', mousePath };
}

function catChase(ctx, mem, obs, here) {
  const g = ctx.grid;
  const mouseTile = tileIndex(g, obs.mouse.x, obs.mouse.y);
  const canSprint = catCanSprint(mem.est, obs.you.stamina);

  const pounce = bestPounce(g, here, mouseTile, canSprint);
  if (pounce && pounce.catches > 0) {
    const action = {
      move: pounce.dir,
      debug: `pounce ${pounce.dir}${pounce.sprint ? ' sprint' : ''}: catches ${pounce.catches}/${pounce.replies} mouse moves`,
      debugTiles: [[obs.mouse.x, obs.mouse.y, 1]],
    };
    if (pounce.sprint) action.sprint = true;
    // Standing still: at least face the mouse so we keep it in sight.
    if (pounce.dir === 'STAY') action.look = facingToward(g, here, mouseTile, obs.you.facing);
    return action;
  }

  mem.target = -1; // a chase invalidates any search target
  const plan = interceptPlan(ctx, mem, obs, here, mouseTile);
  const why = `${plan.why} mouse at ${obs.mouse.x},${obs.mouse.y}${obs.mouse.carrying ? ' (carrying)' : ''}`
    + ` -> ${tileX(g, plan.target)},${tileY(g, plan.target)}`;
  return moveToward(ctx, mem, obs, here, plan.target, why, plan.sprint && canSprint);
}

// ---- search: the mouse is out of sight

/** The scent tile to walk to: the strongest one that is stronger than where we stand (walk up the trail). */
function scentTrail(g, scent, here) {
  let hereStrength = 0;
  for (const s of scent || []) if (tileOf(g, s) === here) hereStrength = s[2];
  let best = -1;
  let bestStrength = Math.max(hereStrength, SCENT_MIN);
  for (const s of scent || []) {
    const i = tileOf(g, s);
    if (i !== here && isWalkable(g, i) && s[2] > bestStrength) { best = i; bestStrength = s[2]; }
  }
  return best;
}

/**
 * The mouse picked up cheese out of our sight: it is now heading slowly to a hole.
 * Guess it takes the shortest way to the nearest hole (live: 97% of the deliveries)
 * and go to the first tile of that way we can reach before it does: walking if that
 * is in time, sprinting if only that is. Too late for all of them: sprint to the hole
 * entrance if we are only a little late (heavy turns may still hold it up), else the
 * plan is `hopeless` and the caller goes back to guarding. Live, v5 always walked here
 * and was in time for 2% of the carries; sprinting would have made 13%. Returns null
 * when the guess is stale.
 */
function cutCarrierPlan(ctx, mem, obs, here) {
  const g = ctx.grid;
  const elapsed = obs.turn - mem.carrier.turn;
  const way = walkDownhill(g, g.mouseAdj, ctx.holeDist, mem.carrier.from, 60).filter((t) => g.kind[t] !== HOLE);
  if (way.length === 0 || elapsed > way.length / CARRIER_SPEED_GUESS + CARRIER_GRACE_TURNS) {
    mem.carrier = null;
    return null;
  }
  const catDist = distanceFrom(g, 'cat', here);
  const sprints = catSprintsLeft(mem.est, obs.you.stamina);
  for (let i = 0; i < way.length; i++) {
    const mouseTurnsLeft = (i + 1) / CARRIER_SPEED_GUESS - elapsed;
    if (catDist[way[i]] <= mouseTurnsLeft) return { target: way[i], way, sprint: false };
    if (turnsToCover(catDist[way[i]], sprints) <= mouseTurnsLeft) return { target: way[i], way, sprint: true };
  }
  const entrance = way.length - 1;
  const lateBy = turnsToCover(catDist[way[entrance]], sprints) - ((entrance + 1) / CARRIER_SPEED_GUESS - elapsed);
  const hopeless = lateBy > LATE_SPRINT_TURNS;
  return { target: way[entrance], way, sprint: !hopeless, hopeless };
}

function catSearch(ctx, mem, obs, here) {
  const g = ctx.grid;
  // A carrier we cannot reach in time is gone: be back on the guard tile for the next pickup rather than
  // walk to its hole, follow its scent or hunt it there. Live (v7, worst legs) our cat was on its guard
  // tile at 10% of the pickups, which it would have covered 71% of the time from there.
  let backToGuard = false;
  if (mem.carrier) {
    const plan = cutCarrierPlan(ctx, mem, obs, here);
    if (plan && plan.hopeless) backToGuard = true;
    else if (plan) {
      mem.target = -1;
      const why = `cutting off carrier at ${tileX(g, plan.target)},${tileY(g, plan.target)}`;
      if (plan.target !== here) return moveToward(ctx, mem, obs, here, plan.target, why, plan.sprint && catCanSprint(mem.est, obs.you.stamina));
      // On the spot: face the way the mouse comes from.
      const idx = plan.way.indexOf(here);
      const from = idx > 0 ? plan.way[idx - 1] : mem.carrier.from;
      return { move: 'STAY', look: facingToward(g, here, from, obs.you.facing), debug: `${why}: waiting` };
    }
  }
  const trail = backToGuard ? -1 : scentTrail(g, obs.scent, here);
  if (trail >= 0) {
    mem.target = -1;
    return moveToward(ctx, mem, obs, here, trail, `following scent to ${tileX(g, trail)},${tileY(g, trail)}`, false);
  }

  const cheese = (obs.cheese || []).map((c) => tileOf(g, c)).filter((i) => isWalkable(g, i));
  const fresh = obs.turn - mem.lastInfoTurn <= BELIEF_FRESH_TURNS;
  const goal = (fresh && !backToGuard) || cheese.length === 0
    ? pickHuntTarget(ctx, mem, obs, here)
    : pickGuardTarget(ctx, mem, obs, here, cheese);

  if (goal.tile < 0 || goal.tile === here) {
    return {
      move: 'STAY',
      look: bestLook(ctx, mem, here, obs.you.facing),
      debug: `${goal.why}: waiting here and scanning`,
      debugTiles: beliefDebugTiles(g, mem.belief),
    };
  }
  return moveToward(ctx, mem, obs, here, goal.tile, goal.why, false);
}

function remember(mem, mode, tile, turn) {
  if (mem.targetMode !== mode || mem.target !== tile) mem.targetSince = turn;
  mem.targetMode = mode;
  mem.target = tile;
}

/** The most probable mouse tile, discounted by how far it is, with commitment to avoid zigzag. */
function pickHuntTarget(ctx, mem, obs, here) {
  const g = ctx.grid;
  const mass = beliefOnCatTiles(g, mem.belief);
  const dist = distanceFrom(g, 'cat', here);
  const score = (t) => (dist[t] < FAR ? mass[t] / (1 + HUNT_DIST_WEIGHT * dist[t]) : 0);

  let best = -1;
  let bestScore = 0;
  for (let t = 0; t < g.size; t++) {
    if (mass[t] > 0 && isWalkable(g, t)) {
      const s = score(t);
      if (s > bestScore) { best = t; bestScore = s; }
    }
  }

  const keep = mem.targetMode === 'hunt' && mem.target >= 0 && mem.target !== here
    && obs.turn - mem.targetSince < TARGET_COMMIT_TURNS && score(mem.target) >= COMMIT_RATIO * bestScore;
  if (!keep) remember(mem, 'hunt', best, obs.turn);
  const t = mem.target;
  return { tile: t, why: t >= 0 ? `hunting belief peak ${tileX(g, t)},${tileY(g, t)} (p=${mass[t].toFixed(2)})` : 'no belief' };
}

/**
 * The cheese the mouse is most likely to reach first: the smallest expected
 * distance from the mouse (under our belief) to it. Sticky: we only switch to
 * another cheese if it is clearly closer to the mouse.
 */
function likeliestCheese(ctx, mem, cheese) {
  const g = ctx.grid;
  const b = mem.belief;
  const expectedDist = (c) => {
    const d = distanceFrom(g, 'mouse', c);
    let sum = 0;
    for (let i = 0; i < g.size; i++) if (b[i] > 0) sum += b[i] * Math.min(d[i], 100);
    return sum;
  };
  let best = cheese[0];
  let bestValue = Infinity;
  for (const c of cheese) {
    const v = expectedDist(c);
    if (v < bestValue) { best = c; bestValue = v; }
  }
  const current = cheese.includes(mem.guardCheese) ? mem.guardCheese : -1;
  if (current < 0 || bestValue < GUARD_SWITCH_RATIO * expectedDist(current)) mem.guardCheese = best;
  return mem.guardCheese;
}

/**
 * The carry route of a cheese: the tiles a carrier walks from it to the nearest
 * hole (the guess cutCarrierPlan makes), each with the turns it needs to get
 * there counted from when we hear of the pickup (one turn after it).
 */
function carryRoute(ctx, cheeseTile) {
  const g = ctx.grid;
  const way = walkDownhill(g, g.mouseAdj, ctx.holeDist, cheeseTile, 60).filter((t) => g.kind[t] !== HOLE);
  return way.map((tile, i) => ({ tile, turns: (i + 1) / CARRIER_SPEED_GUESS - 1 }));
}

/**
 * For every tile: the turns to spare if we wait there and then cut off the carrier
 * of this cheese (negative: too late). Standing on the cheese covers it for good.
 */
function cutOffSlackMap(ctx, cheeseTile, sprints, coverTurns) {
  const g = ctx.grid;
  const slack = new Float64Array(g.size).fill(-FAR);
  for (const r of carryRoute(ctx, cheeseTile)) {
    const d = distanceFrom(g, 'cat', r.tile); // the cat graph is undirected: d[x] is also the way from x
    for (const x of g.walkable) {
      if (d[x] < FAR && r.turns - coverTurns[d[x]] > slack[x]) slack[x] = r.turns - coverTurns[d[x]];
    }
  }
  slack[cheeseTile] = FAR;
  return slack;
}

/**
 * Where to wait for the next pickup when we have no fresh news of the mouse: the
 * tile from which we can cut off the carriers of the most cheeses, with GUARD_SLACK
 * turns to spare if possible; among those, the closest to the cheese the mouse
 * most likely goes for. Live (v5 stood on that cheese, 703 pickups): the cheese
 * taken could be cut off from the cat's tile 34% of the time, from the best tile
 * 89%, and one tile covered every cheese in 74% of the pickups.
 */
function pickGuardTarget(ctx, mem, obs, here, cheese) {
  const g = ctx.grid;
  const likely = likeliestCheese(ctx, mem, cheese);
  // Plan with the stamina we will have back while waiting (unknown sprint cost: one sprint).
  const sprints = catSprintsLeft(mem.est, ctx.rules.catStaminaMax || obs.you.stamina);
  // The slack maps only change with the cheese on the floor (and our sprints), the choice also with the
  // likeliest cheese: keep them meanwhile (a mansion has ~1,300 tiles to try).
  const key = `${cheese.join(',')}|${sprints}`;
  if (!mem.guard || mem.guard.key !== key) {
    const coverTurns = [];
    for (let d = 0; d <= g.walkableCount; d++) coverTurns.push(turnsToCover(d, sprints));
    mem.guard = { key, slacks: cheese.map((c) => cutOffSlackMap(ctx, c, sprints, coverTurns)), likely: -1, best: null };
  }
  if (mem.guard.likely !== likely) {
    mem.guard.likely = likely;
    mem.guard.best = bestGuardTile(ctx, mem.guard.slacks, likely);
  }
  const best = mem.guard.best;
  remember(mem, 'guard', best.tile, obs.turn);
  return { tile: best.tile, why: `guarding ${best.covered}/${cheese.length} cheese routes from ${tileX(g, best.tile)},${tileY(g, best.tile)}` };
}

/** The guard tile: most cheeses covered, then the most turns to spare (up to GUARD_SLACK), then closest to the likeliest one. */
function bestGuardTile(ctx, slacks, likely) {
  const g = ctx.grid;
  const toLikely = distanceFrom(g, 'cat', likely);
  let best = null;
  for (const x of g.walkable) {
    if (toLikely[x] >= FAR) continue;
    let covered = 0;
    let margin = GUARD_SLACK;
    for (const s of slacks) {
      if (s[x] >= 0) { covered++; margin = Math.min(margin, s[x]); }
    }
    if (!best || covered > best.covered || (covered === best.covered
      && (margin > best.margin || (margin === best.margin && toLikely[x] < best.toLikely)))) {
      best = { tile: x, covered, margin, toLikely: toLikely[x] };
    }
  }
  return best;
}

/**
 * Which way to face while standing: the side holding the most belief within
 * sight range. Seen tiles get cleared, so the next turn naturally turns
 * elsewhere. No belief nearby: rotate clockwise to sweep the room.
 */
function bestLook(ctx, mem, here, facing) {
  const g = ctx.grid;
  const range = Math.max(mem.est.viewRange, 3) + 1;
  const sums = { N: 0, E: 0, S: 0, W: 0 };
  const hx = tileX(g, here);
  const hy = tileY(g, here);
  for (let i = 0; i < g.size; i++) {
    const p = mem.belief[i];
    if (p === 0 || g.kind[i] === HOLE) continue;
    const dx = tileX(g, i) - hx;
    const dy = tileY(g, i) - hy;
    if ((dx === 0 && dy === 0) || Math.hypot(dx, dy) > range) continue;
    const dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : (dy > 0 ? 'S' : 'N');
    sums[dir] += p;
  }
  let best = CLOCKWISE[facing] || 'N';
  for (const d of DIRS) if (sums[d] > sums[best]) best = d;
  return best;
}

/** The direction that best points from a to b (for `look`). */
function facingToward(g, a, b, fallback) {
  const dx = tileX(g, b) - tileX(g, a);
  const dy = tileY(g, b) - tileY(g, a);
  if (dx === 0 && dy === 0) return fallback || 'N';
  return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : (dy > 0 ? 'S' : 'N');
}

/**
 * One step along a shortest path to `target`. Among equally short steps we keep
 * our current facing (steadier vision, no zigzag). With `sprint`, we sprint when
 * the second tile in the same direction is also on a shortest path.
 */
function moveToward(ctx, mem, obs, here, target, why, sprint) {
  const g = ctx.grid;
  const dist = distanceFrom(g, 'cat', target);
  let step = null;
  for (const d of DIRS) {
    const n = neighbor(g, here, d);
    if (!isWalkable(g, n) || dist[n] !== dist[here] - 1) continue;
    if (!step || d === obs.you.facing) step = { dir: d, tile: n };
  }
  if (!step) {
    return { move: 'STAY', look: bestLook(ctx, mem, here, obs.you.facing), debug: `${why} (no path)` };
  }

  const action = { move: step.dir, debug: why };
  const second = neighbor(g, step.tile, step.dir);
  if (sprint && isWalkable(g, second) && dist[second] === dist[here] - 2) {
    action.sprint = true;
    action.debug += ' [sprint]';
  }
  const path = walkDownhill(g, g.catAdj, dist, here, 12);
  action.debugTiles = [
    [tileX(g, target), tileY(g, target), 1],
    ...path.map((t) => [tileX(g, t), tileY(g, t), 0.5]),
    ...beliefDebugTiles(g, mem.belief),
  ];
  return action;
}

/** The most probable tiles, weighted 0..0.4 relative to the top one. */
function beliefDebugTiles(g, b) {
  const tiles = [];
  for (let i = 0; i < g.size; i++) if (b[i] > 0.005) tiles.push(i);
  tiles.sort((a, c) => b[c] - b[a]);
  const top = tiles.slice(0, BELIEF_DEBUG_TILES);
  const max = top.length ? b[top[0]] : 1;
  return top.map((i) => [tileX(g, i), tileY(g, i), Math.round((0.4 * b[i]) / max * 100) / 100]);
}

// ============================================================================
// 5. Mouse
// ============================================================================
// Each turn:
//   1. Track where the cat can be: one tile if we see it; otherwise every tile
//      that fits the bell (a ring at the heard distance) or the silence (beyond
//      hearing range), that we do not see, and that the cat could have reached
//      from where it could be last turn (2 tiles per turn: sprints).
//   2. From that set, how many turns the cat needs to reach each tile ("cat time").
//      Compared with our own arrival time it gives the "slack" of each tile.
//   3. Dijkstra over tiles where low-slack tiles are expensive: the cheapest
//      route to a cheese / a hole is the safest reasonable one.
//   4. Decide: tunnel / exit / wait (in a hole), deliver or drop (carrying),
//      fetch cheese or retreat (light). A last check never steps next to a seen cat.

function createMouseBrain(ctx) {
  const g = ctx.grid;
  const est = newMouseEstimates();
  const mem = {
    catTiles: null,       // tiles where the cat can be (as of turn catTilesTurn)
    catTilesTurn: 0,
    lastSeenCat: null,    // { x, y, facing, stamina, turn }
    pendingTunnel: null,  // { from, to } right after we ask for a tunnel, to measure its speed
    waited: 0,            // turns waiting in holes or on their doors since our last pickup or real trip (patience, see riskTolerance)
    dropped: null,        // { tile, turn } of the last cheese we dropped (see DROP_COOLDOWN_TURNS)
    committed: false,     // we left because we were fed up with waiting: keep going unless we see the cat
    campedHole: null,     // { hole, catTile, turn }: a hole we left because a cat was parked by its door (see CAMPED_HOLE_TURNS)
    chasedIn: null,       // { hole, turn }: the cat made us leave this hole's door for the hole (see CHASED_IN_TURNS)
    tripTurns: 0,         // turns out of the holes since we last waited (see TRIP_RESET_TURNS)
    catStill: { tile: -1, sightings: 0 }, // the seen cat's tile and how many sightings in a row it has been there
    standoff: { hole: -1, turns: 0, turn: 0, best: FAR }, // turns in a row heading for a hole, no closer than best (see STANDOFF_TURNS)
    blockedHole: null,    // { hole, turn }: a hole given up after a stand-off on the way to it (see STANDOFF_TURNS)
  };

  /** @param {MouseObservation} obs @returns {ActionObject} */
  return function think(obs) {
    const you = obs.you;
    updateMouseEstimates(g, est, mem, obs);
    if (obs.cat) {
      mem.lastSeenCat = { ...obs.cat, turn: obs.turn };
      // Count the sightings on the same tile in a row: a cat that stays put is parked (see PARKED_SIGHTINGS).
      const seenTile = tileIndex(g, obs.cat.x, obs.cat.y);
      const again = seenTile === mem.catStill.tile;
      mem.catStill = { tile: seenTile, sightings: again ? mem.catStill.sightings + 1 : 1 };
    }
    const camped = mem.campedHole;
    if (camped && (obs.turn - camped.turn > CAMPED_HOLE_TURNS || (obs.cat && tileIndex(g, obs.cat.x, obs.cat.y) !== camped.catTile))) {
      mem.campedHole = null;
    }

    if (you.tunneling) {
      return { move: 'STAY', debug: `tunneling to hole ${you.tunneling.to}, ${you.tunneling.turnsLeft} turns left` };
    }

    const inHole = you.inHole !== null && you.inHole !== undefined && g.holes[you.inHole] ? you.inHole : null;
    const here = inHole !== null ? g.holes[inHole].tile : tileIndex(g, you.x, you.y);
    const cat = trackCat(g, est, mem, obs);
    if (you.carrying) mem.waited = 0;
    // Patience survives stepping out and straight back in; a real trip out starts it over (TRIP_RESET_TURNS).
    mem.tripTurns = inHole !== null ? 0 : mem.tripTurns + 1;
    if (mem.tripTurns >= TRIP_RESET_TURNS) mem.waited = 0;
    if (you.carrying || inHole !== null || obs.cat) mem.committed = false;
    // Hiding is not free: 1 cat point per hidingTaxEvery turns. For every such
    // point we pay waiting, accept one more turn of worst-case risk against a
    // cat we only heard or tracked (the worst tile of an uncertain set is rarely
    // where the cat really is). Never against a cat we can see.
    const riskTolerance = cat.quality === 'seen'
      ? 0
      : Math.min(Math.floor(mem.waited / ctx.rules.hidingTaxEvery), MAX_BOLD_SLACK);
    const view = buildMouseView(ctx, est, here, !!you.carrying, cat, riskTolerance);

    const action = inHole !== null
      ? mouseInHole(ctx, est, mem, obs, view, inHole)
      : mouseOutside(ctx, est, obs, view, mem);
    action.debug = `${ctx.clock.cheap ? '[cheap mode] ' : ''}${action.debug} | cat ${describeCat(g, cat)} ${describeMouseEstimates(est)}`;
    if (cat.quality !== 'unknown') {
      for (const t of cat.tiles.slice(0, 15)) (action.debugTiles = action.debugTiles || []).push([tileX(g, t), tileY(g, t), 0.2]);
    } else if (cat.ghost) {
      (action.debugTiles = action.debugTiles || []).push([tileX(g, cat.ghost.tile), tileY(g, cat.ghost.tile), 0.2]);
    }
    return action;
  };
}

// ---- where is the cat?

/**
 * The set of tiles the cat can be on, kept from turn to turn.
 * quality: 'seen' (exact), 'heard' (bell ring this turn), 'tracked' (small set),
 * 'unknown' (too spread out to mean anything: we ignore it and trust the bell
 * to warn us when the cat comes close).
 */
function trackCat(g, est, mem, obs) {
  if (obs.cat) {
    const tile = tileIndex(g, obs.cat.x, obs.cat.y);
    if (tile >= 0) {
      mem.catTiles = [tile];
      mem.catTilesTurn = obs.turn;
      return { quality: 'seen', tiles: [tile], seen: obs.cat, sprints: estimateCatSprints(est, obs.cat.stamina) };
    }
  }

  const me = tileIndex(g, obs.you.x, obs.you.y);
  const visible = visibleMask(g, obs.visible);
  const bell = typeof obs.bell === 'number' ? obs.bell : null;
  const elapsed = Math.max(obs.turn - mem.catTilesTurn, 1);
  const reach = mem.catTiles ? bfs(g, g.catAdj, mem.catTiles, 2 * elapsed) : null;

  const fits = (t, useReach) => {
    if (!isWalkable(g, t) || visible[t]) return false;
    if (useReach && reach && reach[t] > 2 * elapsed) return false;
    if (me < 0) return true;
    const d = euclid(g, me, t);
    if (bell !== null) return Math.abs(d - bell) <= BELL_TOLERANCE;
    // Silence: the cat is beyond the farthest distance we have ever heard it from.
    return est.bellRange === 0 || d > est.bellRange - BELL_TOLERANCE;
  };
  const collect = (useReach) => {
    const out = [];
    for (let t = 0; t < g.size; t++) if (fits(t, useReach)) out.push(t);
    return out;
  };

  // Contradiction (noise, a wrong guess): drop the history and trust this turn alone.
  let tiles = collect(true);
  if (tiles.length === 0) tiles = collect(false);
  mem.catTiles = tiles;
  mem.catTilesTurn = obs.turn;

  const last = mem.lastSeenCat;
  const sprints = last ? estimateCatSprints(est, last.stamina) : DEFAULT_CAT_SPRINTS;
  let quality = 'unknown';
  if (tiles.length > 0 && bell !== null) quality = 'heard';
  else if (tiles.length > 0 && tiles.length <= Math.min(TRACKED_MAX_TILES, TRACKED_MAX_SHARE * g.walkableCount)) quality = 'tracked';

  // No real news: the ghost of the cat where we last saw it (see GHOST_TURNS), unless that tile does not fit
  // what we see and hear now (we would see it there, or hear it).
  let ghost = null;
  if (quality === 'unknown' && last && obs.turn - last.turn <= GHOST_TURNS) {
    const tile = tileIndex(g, last.x, last.y);
    if (tile >= 0 && fits(tile, false)) ghost = { tile, weight: 1 - (obs.turn - last.turn) / GHOST_TURNS };
  }
  // A loud bell means the cat is sprinting at something: assume it has stamina to spare.
  return { quality, tiles, ghost, sprints: obs.bellLoud ? Math.max(sprints, DEFAULT_CAT_SPRINTS) : sprints };
}

function describeCat(g, cat) {
  if (cat.quality === 'seen') return `seen at ${cat.seen.x},${cat.seen.y} facing ${cat.seen.facing}`;
  if (cat.quality === 'unknown') {
    return cat.ghost ? `unknown, ghost at ${tileX(g, cat.ghost.tile)},${tileY(g, cat.ghost.tile)} (${cat.ghost.weight.toFixed(2)})` : 'unknown';
  }
  return `${cat.quality}, ${cat.tiles.length} tiles`;
}

/**
 * Can a seen cat see tile t? Measured live: a cat sees everything in front of it or to its sides
 * (not only a 90-degree cone), up to its vision range (straight-line distance).
 */
function inCatCone(g, cat, t, range) {
  const dx = tileX(g, t) - cat.x;
  const dy = tileY(g, t) - cat.y;
  const step = STEP[cat.facing];
  if (!step) return false;
  const forward = dx * step[0] + dy * step[1];
  return forward >= 0 && Math.hypot(dx, dy) <= range;
}

function slackPenalty(slack) {
  for (let k = 0; k < SLACK_PENALTIES.length; k++) if (slack <= k) return SLACK_PENALTIES[k];
  return 0;
}

/** Turns a cat needs to reach each tile, from a step-distance map and the sprints it has left. */
function catTimesFrom(g, steps, sprints) {
  const times = new Float64Array(g.size);
  for (let t = 0; t < g.size; t++) times[t] = turnsToCover(steps[t], sprints);
  return times;
}

/** Up to `k` tiles spread evenly through `tiles` (which come sorted by index, i.e. row by row). */
function spreadSample(tiles, k) {
  if (tiles.length <= k) return tiles.slice();
  const out = [];
  for (let i = 0; i < k; i++) out.push(tiles[Math.floor(((i + 0.5) * tiles.length) / k)]);
  return out;
}

/** Everything the mouse decisions need this turn: arrival times, slack, and the cheapest routes. */
function buildMouseView(ctx, est, here, carrying, cat, riskTolerance) {
  const g = ctx.grid;
  const catRange = ctx.rules.catVisionRange || CAT_VIEW_GUESS;
  const slow = slowFactor(est, carrying);
  const mouseDist = distanceFrom(g, 'mouse', here);

  // Per hypothesis, the turns the cat needs to reach every tile. A seen cat is one hypothesis.
  // Computed once per turn into plain arrays: this is the hot loop of the whole bot.
  // Cheap mode (game time running out): a single worst-case hypothesis, one BFS from the whole set.
  let hypTimes = [];
  if (cat.quality !== 'unknown') {
    hypTimes = ctx.clock.cheap
      ? [catTimesFrom(g, bfs(g, g.catAdj, cat.tiles), cat.sprints)]
      : spreadSample(cat.tiles, CAT_HYPOTHESES).map((t) => catTimesFrom(g, distanceFrom(g, 'cat', t), cat.sprints));
  }

  // Worst case over the hypotheses: the earliest the cat could be on each tile.
  let catTime = null;
  if (hypTimes.length > 0) {
    catTime = Float64Array.from(hypTimes[0]);
    for (let k = 1; k < hypTimes.length; k++) {
      const times = hypTimes[k];
      for (let t = 0; t < g.size; t++) if (times[t] < catTime[t]) catTime[t] = times[t];
    }
  }

  // Slack: turns the cat needs to reach a tile minus turns we need. Holes are always safe.
  // `turns` defaults to our walking time from here.
  const slackFor = (k, t, turns) => (g.kind[t] === HOLE ? Infinity : hypTimes[k][t] - turns);
  const slackAt = (t) => (catTime === null || g.kind[t] === HOLE ? Infinity : catTime[t] - mouseDist[t] * slow);
  // Costs also count the ghost of a cat we no longer hear, at its fading weight (see GHOST_TURNS). Risks do not:
  // slackFor, slackAt and catTime above only know the hypotheses.
  const ghost = hypTimes.length === 0 ? cat.ghost : null;
  const costTimes = ghost ? [catTimesFrom(g, distanceFrom(g, 'cat', ghost.tile), cat.sprints)] : hypTimes;
  const costWeight = ghost ? ghost.weight : 1;
  /** Average slack penalty over the hypotheses (or the ghost) for being on tile t after `turns` turns. */
  const expectedPenalty = (t, turns) => {
    if (costTimes.length === 0 || g.kind[t] === HOLE) return 0;
    let sum = 0;
    for (let k = 0; k < costTimes.length; k++) sum += slackPenalty(costTimes[k][t] - turns);
    return (costWeight * sum) / costTimes.length;
  };
  const penaltyAt = (t) => expectedPenalty(t, mouseDist[t] * slow)
    + (cat.quality === 'seen' && g.kind[t] !== HOLE && inCatCone(g, cat.seen, t, catRange) ? CONE_PENALTY : 0);
  const stepCost = new Float64Array(g.size);
  for (let t = 0; t < g.size; t++) if (g.mouseAdj[t].length > 0) stepCost[t] = slow + penaltyAt(t);
  const routes = cheapestPaths(g, g.mouseAdj, here, stepCost);
  return {
    here, carrying, slow, mouseDist, catTime, cat, slackAt, routes, riskTolerance,
    hypCount: hypTimes.length, slackFor, expectedPenalty,
  };
}

/**
 * Share of the cat hypotheses under which the cat can be on some tile of `path`
 * before we get there (slack <= -riskTolerance). `turnsAt(t)` is our arrival time.
 */
function routeRisk(view, path, turnsAt) {
  if (view.hypCount === 0) return 0;
  let beaten = 0;
  for (let k = 0; k < view.hypCount; k++) {
    if (path.some((t) => view.slackFor(k, t, turnsAt(t)) <= -view.riskTolerance)) beaten++;
  }
  return beaten / view.hypCount;
}

/**
 * Risk of a fetch including the carry home: the way to the cheese at our light speed, then the way
 * from it into the nearest hole at carrying speed. Live (v8) we dropped 5.2 of our 10.2 pickups a leg:
 * the way there was safe, the way back was not.
 */
function fetchRisk(ctx, view, fetch, carrySlow) {
  const g = ctx.grid;
  const at = new Map(fetch.path.map((t) => [t, view.mouseDist[t] * view.slow]));
  const start = view.mouseDist[fetch.goal] * view.slow;
  walkDownhill(g, g.mouseAdj, ctx.holeDist, fetch.goal, 60).forEach((t, k) => {
    if (!at.has(t)) at.set(t, start + carrySlow * (k + 1));
  });
  return routeRisk(view, [...at.keys()], (t) => at.get(t));
}

/**
 * The cheapest goal (with an optional extra cost per goal) and the path to it.
 * `safe` = few cat hypotheses can beat us anywhere on the way (see routeRisk),
 * where "beat" is softened by riskTolerance when we have decided to be bold.
 */
function bestRoute(view, goals, extraCost) {
  let best = null;
  for (const goal of goals) {
    if (goal === view.here) continue;
    const c = view.routes.cost[goal];
    if (c === Infinity) continue;
    const total = c + (extraCost ? extraCost(goal) : 0);
    if (!best || total < best.total) best = { goal, total };
  }
  if (!best) return null;
  best.path = pathTo(view.routes.prev, view.here, best.goal);
  best.risk = routeRisk(view, best.path, (t) => view.mouseDist[t] * view.slow);
  best.safe = best.risk <= RISK_SHARE_OK;
  return best;
}

/** Would this path be safe if we were light, after spending this turn dropping the cheese? */
function safeIfDropped(view, path) {
  // Light = 1 turn per step; +1 for the turn the drop itself takes. Holes (infinite slack) are always safe.
  return routeRisk(view, path, (t) => view.mouseDist[t] + 1) <= RISK_SHARE_OK;
}

/**
 * The tiles a seen cat can be on at the end of this turn: where it stands, one
 * step away, or two in a straight line if it can afford a sprint. A catch is
 * ending on the same tile, swapping, or being on the tile a sprint crosses, and
 * all of those tiles are in this set. (A diagonal neighbour is not: the cat
 * needs two turns to get there.)
 */
function catReach(g, cat) {
  const from = cat.tiles[0];
  const reach = new Map([[from, 'step']]);
  for (const d of DIRS) {
    const one = neighbor(g, from, d);
    if (!isWalkable(g, one)) continue;
    reach.set(one, 'step');
    const two = neighbor(g, one, d);
    if (cat.sprints > 0 && isWalkable(g, two) && !reach.has(two)) reach.set(two, 'sprint');
  }
  return reach;
}

/**
 * Last check before moving when we see the cat: never end on a tile it can reach
 * this turn (see catReach). If the planned step is unsafe, take the safe option
 * closest to the goal. If none is safe, one only a sprint reaches (it may not
 * sprint), then the one farthest from the cat. The live mice that dodge like this
 * were never caught by our cat in the open; v6 also avoided the diagonal tiles,
 * often found nothing safe and fell back to a tile the cat could sprint to.
 */
function guardStep(g, view, next, goal) {
  if (view.cat.quality !== 'seen') return next;
  const reach = catReach(g, view.cat);
  const unsafe = (t) => g.kind[t] !== HOLE && reach.has(t);
  if (!unsafe(next)) return next;

  const goalDist = goal >= 0 ? distanceFrom(g, 'mouse', goal) : null;
  const options = [view.here, ...g.mouseAdj[view.here]];
  let best = -1;
  for (const t of options) {
    if (unsafe(t)) continue;
    if (best < 0 || (goalDist && goalDist[t] < goalDist[best])) best = t;
  }
  if (best >= 0) return best;
  const catSteps = distanceFrom(g, 'cat', view.cat.tiles[0]);
  const danger = (t) => (reach.get(t) === 'step' ? 1 : 0);
  for (const t of options) {
    if (best < 0 || danger(t) < danger(best) || (danger(t) === danger(best) && catSteps[t] > catSteps[best])) best = t;
  }
  return best;
}

/** No safe route anywhere: step to the neighbour (or stay) that the cat needs longest to reach. */
function escapeStep(ctx, view) {
  const g = ctx.grid;
  let best = view.here;
  let bestTime = -1;
  for (const t of [view.here, ...g.mouseAdj[view.here]]) {
    const time = g.kind[t] === HOLE ? Infinity : view.catTime ? view.catTime[t] : 0;
    if (time > bestTime || (time === bestTime && ctx.holeDist[t] < ctx.holeDist[best])) { best = t; bestTime = time; }
  }
  return best;
}

/** Turn a chosen next tile into an action, with the route drawn for the replay. */
function stepAction(g, view, next, goal, debug, path) {
  const safeNext = guardStep(g, view, next, goal);
  const action = { move: dirBetween(g, view.here, safeNext), debug: safeNext === next ? debug : `${debug} (dodging the cat)` };
  action.debugTiles = [];
  if (goal >= 0) action.debugTiles.push([tileX(g, goal), tileY(g, goal), 1]);
  for (const t of (path || []).slice(0, 20)) action.debugTiles.push([tileX(g, t), tileY(g, t), 0.5]);
  return action;
}

/**
 * Can we wait on this door tile (a hole entrance) this turn instead of inside the hole?
 * Hiding costs a cat point every hidingTaxEvery turns; standing outside costs nothing while
 * the cat is far: no news of it (no bell, so it is beyond hearing), or it needs at least
 * DOOR_SAFE_TURNS (+ margin) to get here. Live (v6, 74 legs) we hid 117 turns a leg, 52 of
 * them with the cat 11+ tiles away.
 */
function doorIsSafe(view, door, margin = 0) {
  return view.catTime === null || view.catTime[door] >= DOOR_SAFE_TURNS + margin;
}

/**
 * A cat parked by our door (it can be there within DOOR_SAFE_TURNS + margin): the hole whose door it needs
 * longest to reach, if that door is still safe to wait on once the tunnel trip is over, else -1.
 * Live (v8): APaggiHitta and Bruno-Meowtel parked 4 steps from our door for 300+ turns while their
 * other holes were free, and we lost those legs 0-24 and 0-20 on hiding tax alone.
 */
function camperEscape(g, est, view, cur, margin = 0) {
  if (view.catTime === null || doorIsSafe(view, g.holes[cur].entrance, margin)) return -1;
  let best = -1;
  let bestSpare = -Infinity;
  g.holes.forEach((h, i) => {
    if (i === cur) return;
    const spare = view.catTime[h.entrance] - tunnelTurns(g, est, cur, i);
    if (spare > bestSpare) { best = i; bestSpare = spare; }
  });
  return bestSpare >= DOOR_SAFE_TURNS ? best : -1;
}

/** The number of the hole on this tile (for debug text). */
function holeNumber(g, tile) {
  return g.holes.findIndex((h) => h.tile === tile);
}

/** The holes we may hide in: all of them but one given up after a stand-off on the way to it (see STANDOFF_TURNS). */
function hidingHoles(g, mem, turn) {
  const blocked = mem.blockedHole && turn - mem.blockedHole.turn <= BLOCKED_HOLE_TURNS ? mem.blockedHole.hole : -1;
  return g.holes.filter((h, i) => i !== blocked).map((h) => h.tile);
}

/**
 * Count the turns in a row we head for the same hole with the cat in sight and get no closer to its door than we
 * already were (`best`), and give that hole up after STANDOFF_TURNS. A run home gets closer every turn and never
 * counts. Live v13, without this, the cat held the door or the way to it, we kept heading for it, and guardStep
 * kept us dodging beside the cat for 350+ turns (0-0 legs).
 */
function noteStandoff(g, view, mem, hole, turn) {
  const dist = view.mouseDist[g.holes[hole].entrance];
  const s = mem.standoff;
  const seen = view.cat.quality === 'seen';
  const stuck = seen && s.hole === hole && s.turn === turn - 1 && dist >= s.best;
  mem.standoff = stuck ? { hole, turns: s.turns + 1, turn, best: s.best } : { hole, turns: seen ? 1 : 0, turn, best: dist };
  if (mem.standoff.turns >= STANDOFF_TURNS) {
    mem.blockedHole = { hole, turn };
    mem.standoff = { hole: -1, turns: 0, turn, best: FAR };
  }
}

function cheeseTiles(g, cheese) {
  return (cheese || []).map((c) => tileOf(g, c)).filter((i) => isWalkable(g, i));
}

/**
 * The cheese worth going for: all of it except one we dropped a moment ago (DROP_COOLDOWN_TURNS)
 * and any a cat we can see is about to reach (PICKUP_CAT_STEPS).
 */
function fetchableCheese(g, obs, mem) {
  const recent = mem.dropped && obs.turn - mem.dropped.turn < DROP_COOLDOWN_TURNS ? mem.dropped.tile : -1;
  const catTile = obs.cat ? tileIndex(g, obs.cat.x, obs.cat.y) : -1;
  const catDist = catTile >= 0 ? distanceFrom(g, 'cat', catTile) : null;
  return cheeseTiles(g, obs.cheese).filter((c) => c !== recent && !(catDist && catDist[c] <= PICKUP_CAT_STEPS));
}

/**
 * Expected value of going for cheese, with risk = share of cat hypotheses that beat us (our P(catch)).
 * Going: lose catchPoints with P, win cheesePoints with 1 - P. Waiting: no catch, but every
 * hidingTaxEvery turns the cat scores 1, and we guess we would wait about as long again as we
 * already have. So go when P * catch <= (1 - P) * cheese + taxAhead, i.e. the share below.
 */
function worthTheRisk(ctx, risk, waited) {
  const r = ctx.rules;
  const taxAhead = waited / r.hidingTaxEvery;
  return risk <= (r.cheesePoints + taxAhead) / (r.cheesePoints + r.catchPoints + taxAhead);
}

function mouseOutside(ctx, est, obs, view, mem) {
  const g = ctx.grid;
  const holeTiles = g.holes.map((h) => h.tile);
  const where = (t) => `${tileX(g, t)},${tileY(g, t)}`;

  if (view.carrying) {
    const home = bestRoute(view, holeTiles);
    if (!home) return stepAction(g, view, escapeStep(ctx, view), -1, 'carrying, no hole reachable: evading');
    // Dropping makes us light (no more heavy turns). On an unsafe way home it is worth it when
    // it makes the way safe, or when we see the cat and it is close: a light mouse can dodge,
    // a carrier cannot (and a catch would cost the cheese anyway). With the cat in sight a
    // heavy turn is also a good moment: we could not move anyway, so the drop is free.
    if (!home.safe) {
      const seen = view.cat.quality === 'seen';
      const catNear = seen && distanceFrom(g, 'cat', view.cat.tiles[0])[view.here] <= DROP_NEAR_CAT;
      const reason = safeIfDropped(view, home.path) ? 'the cat would beat us home'
        : seen && obs.you.heavy ? 'heavy turn with the cat in sight'
          : catNear ? 'cat close, cannot dodge while carrying' : '';
      // A drop takes the whole turn: not on a tile a seen cat can reach this turn (live, 34 of our
      // 144 catches were such drops), unless it is a heavy turn and we could not move anyway.
      const dropTurnSafe = !seen || obs.you.heavy || !catReach(g, view.cat).has(view.here);
      if (reason && dropTurnSafe) {
        mem.dropped = { tile: view.here, turn: obs.turn };
        return { move: 'STAY', drop: true, debug: `dropping cheese: ${reason} (hole ${holeNumber(g, home.goal)})` };
      }
    }
    if (obs.you.heavy) return { move: 'STAY', debug: `heavy turn, heading to hole ${holeNumber(g, home.goal)}` };
    const why = home.safe ? `delivering to hole ${holeNumber(g, home.goal)}` : `racing to hole ${holeNumber(g, home.goal)} (unsafe)`;
    return stepAction(g, view, home.path[0], home.goal, why, home.path);
  }

  // Light: cheese cost = safe route to it + (slowed) walk from it into the nearest hole.
  const carrySlow = slowFactor(est, true);
  const cheese = fetchableCheese(g, obs, mem);
  const fetch = bestRoute(view, cheese, (c) => carrySlow * ctx.holeDist[c]);
  // With the cat in sight, a cheese we could not carry home is not worth fetching (we would drop it).
  if (fetch && view.cat.quality === 'seen') fetch.risk = fetchRisk(ctx, view, fetch, carrySlow);
  // Committed (we left fed up with waiting): turning back now would only buy more tax.
  // On a door tile we are waiting, as in a hole: the same patience applies (see mouseInHole).
  const doorOf = g.holes.findIndex((h) => h.entrance === view.here);
  const fedUp = doorOf >= 0 && mem.waited >= MAX_HIDE_TURNS;
  if (fetch && (worthTheRisk(ctx, fetch.risk, doorOf >= 0 ? mem.waited : 0) || mem.committed || fedUp)) {
    if (doorOf >= 0) {
      mem.committed = fedUp && !worthTheRisk(ctx, fetch.risk, mem.waited);
    }
    const why = `going for cheese at ${where(fetch.goal)}${fetch.risk > 0 ? ` (risk ${fetch.risk.toFixed(2)})` : ''}${mem.committed ? ', committed' : ''}`;
    return stepAction(g, view, fetch.path[0], fetch.goal, why, fetch.path);
  }
  // Not safe (or no cheese): hide. The route already minimises danger, so even
  // an unsafe one is our best bet; guardStep still dodges a cat we can see.
  const why = fetch ? 'cheese unsafe' : 'no cheese';
  if (doorOf >= 0 && doorIsSafe(view, view.here)) {
    mem.waited++;
    mem.tripTurns = 0;
    return { move: 'STAY', debug: `${why}: waiting at the door of hole ${doorOf} (${mem.waited} turns)` };
  }
  // On a door that is no longer safe: the cat is chasing us in (see CHASED_IN_TURNS).
  if (doorOf >= 0) mem.chasedIn = { hole: doorOf, turn: obs.turn };
  const hide = bestRoute(view, hidingHoles(g, mem, obs.turn)) || bestRoute(view, holeTiles);
  if (!hide) return stepAction(g, view, escapeStep(ctx, view), -1, 'no hole reachable: moving away from the cat');
  noteStandoff(g, view, mem, holeNumber(g, hide.goal), obs.turn);
  const gaveUp = mem.blockedHole && obs.turn - mem.blockedHole.turn <= BLOCKED_HOLE_TURNS ? ` (gave hole ${mem.blockedHole.hole} up: stand-off)` : '';
  return stepAction(g, view, hide.path[0], hide.goal, `${why}, hiding in hole ${holeNumber(g, hide.goal)}${hide.safe ? '' : ' (unsafe)'}${gaveUp}`, hide.path);
}

/**
 * Inside a hole: compare leaving from this hole with tunnelling to each other
 * hole. Cost of a hole = tunnel turns + trip from its entrance to the best
 * cheese and on into a hole + danger penalties at the two places where the cat
 * matters most: the entrance (when we step out) and the cheese (when we get
 * there). Waiting costs 1 cat point per 15 turns, a catch costs 3, so we wait
 * when no route is safe enough (see riskTolerance for how patience runs out).
 */
function mouseInHole(ctx, est, mem, obs, view, cur) {
  const g = ctx.grid;
  const cheese = fetchableCheese(g, obs, mem);
  // Waiting is cheaper on the door tile than in here, when the cat is far enough (see doorIsSafe).
  const door = g.holes[cur].entrance;
  const toDoor = dirBetween(g, view.here, door);
  // Just chased off this door: one more turn of margin to step back out, so a cat pacing at the edge of the
  // safe distance does not have us going in and out every turn (and the camper escape sees it as camped).
  const recentlyChased = mem.chasedIn && mem.chasedIn.hole === cur && obs.turn - mem.chasedIn.turn <= CHASED_IN_TURNS;
  const stepOutMargin = recentlyChased ? 1 : 0;
  const canWaitAtDoor = toDoor !== 'STAY' && doorIsSafe(view, door, stepOutMargin);
  if (cheese.length === 0) {
    if (canWaitAtDoor) return { move: toDoor, debug: `no cheese on the floor: waiting at the door of hole ${cur}` };
    return { move: 'STAY', debug: 'in hole, no cheese on the floor: waiting' };
  }

  const carrySlow = slowFactor(est, true);
  const options = g.holes.map((h, i) => {
    if (i !== cur && mem.campedHole && mem.campedHole.hole === i) return { hole: i, travel: 0, cost: Infinity };
    const travel = i === cur ? 0 : tunnelTurns(g, est, cur, i);
    const fromEntrance = distanceFrom(g, 'mouse', h.entrance);
    let trip = Infinity;
    for (const c of cheese) {
      const reachCheese = travel + 1 + fromEntrance[c];
      trip = Math.min(trip, fromEntrance[c] + carrySlow * ctx.holeDist[c] + view.expectedPenalty(c, reachCheese));
    }
    const exitPenalty = view.expectedPenalty(h.entrance, travel + 1);
    return { hole: i, travel, cost: travel + trip + exitPenalty };
  });

  const stay = options[cur];
  let best = stay;
  for (const o of options) if (o.cost < best.cost) best = o;

  if (best.hole !== cur && best.cost + TUNNEL_MIN_GAIN <= stay.cost) {
    mem.pendingTunnel = { from: cur, to: best.hole };
    // Leaving because a parked cat watches this door: remember it, or out of earshot on the other side the
    // costs send us straight back (live v11 vs MorningstarDev, 0-25: the cat sat 2 tiles from our door for
    // 373 turns and we tunnelled between that hole and another 42 times, 335 turns underground).
    const parked = view.cat.quality === 'seen' && mem.catStill.tile === view.cat.tiles[0] && mem.catStill.sightings >= PARKED_SIGHTINGS;
    if (parked && !doorIsSafe(view, door)) mem.campedHole = { hole: cur, catTile: view.cat.tiles[0], turn: obs.turn };
    return {
      move: 'STAY',
      tunnel: best.hole,
      debug: `tunnel to hole ${best.hole} (~${best.travel} turns): cost ${best.cost.toFixed(1)} vs ${stay.cost.toFixed(1)} here`,
    };
  }

  // Leave with the exact test we use outside (a safe route to a cheese), so we
  // do not step out and turn straight back in.
  const fetch = bestRoute(view, cheese, (c) => carrySlow * ctx.holeDist[c]);
  // With the cat in sight, a cheese we could not carry home is not worth fetching (we would drop it).
  if (fetch && view.cat.quality === 'seen') fetch.risk = fetchRisk(ctx, view, fetch, carrySlow);
  // Fed up with waiting: go anyway. Live, a cat that never moved kept every route "risky" for
  // 400 turns (risk 0.83-1.00) and we scored 0 against 25 tax. guardStep still dodges a seen cat.
  const fedUp = mem.waited >= MAX_HIDE_TURNS;
  // ...but not out of the door a cat is parked by, if another hole is free: tunnel there first.
  const away = fedUp ? camperEscape(g, est, view, cur, stepOutMargin) : -1;
  if (away >= 0) {
    mem.pendingTunnel = { from: cur, to: away };
    mem.campedHole = { hole: cur, catTile: view.cat.quality === 'seen' ? view.cat.tiles[0] : -1, turn: obs.turn };
    mem.waited = 0;
    return { move: 'STAY', tunnel: away, debug: `cat parked by our door: tunnel to hole ${away}` };
  }
  if (fetch && (worthTheRisk(ctx, fetch.risk, mem.waited) || fedUp)) {
    const action = stepAction(g, view, fetch.path[0], fetch.goal, `leaving hole ${cur} for cheese at ${tileX(g, fetch.goal)},${tileY(g, fetch.goal)} (risk ${fetch.risk.toFixed(2)})`, fetch.path);
    // guardStep may have kept us inside (cat right at the door): that is a wait, not an exit.
    if (action.move === 'STAY') action.debug = `cat at the door of hole ${cur}: waiting`;
    else {
      mem.committed = fedUp && !worthTheRisk(ctx, fetch.risk, mem.waited);
    }
    return action;
  }
  mem.waited++;
  const risk = fetch ? fetch.risk.toFixed(2) : 'none';
  if (canWaitAtDoor) return { move: toDoor, debug: `no safe route to cheese (risk ${risk}): waiting at the door of hole ${cur}` };
  return { move: 'STAY', debug: `waiting in hole ${cur} (${mem.waited} turns): no safe route to cheese (risk ${risk})` };
}

// ============================================================================
// 6. createBot
// ============================================================================

const VALID_MOVES = ['N', 'S', 'E', 'W', 'STAY'];

/** A millisecond clock: the precise one when the sandbox has it, else Date.now(). */
function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

/** Keep the action inside the rules: a valid move, debug text and tiles within the limits. */
function finishAction(action, rules) {
  if (!action || VALID_MOVES.indexOf(action.move) < 0) return { move: 'STAY', debug: 'invalid action replaced by STAY' };
  if (typeof action.debug === 'string') action.debug = action.debug.slice(0, rules.debugMaxChars);
  if (Array.isArray(action.debugTiles)) {
    action.debugTiles = action.debugTiles
      .filter((t) => Array.isArray(t) && Number.isFinite(t[0]) && Number.isFinite(t[1]) && Number.isFinite(t[2]))
      .slice(0, rules.debugMaxTiles);
  }
  return action;
}

/**
 * @param {Setup} setup
 * @returns {(obs: CatObservation | MouseObservation) => Action}
 */
function createBot(setup) {
  const rules = Object.assign({}, FALLBACK_RULES, setup && setup.rules);
  let think = null;
  let setupError = '';
  // Milliseconds our act calls have used this game (and the last one), and whether we must now think cheaply.
  const clock = { usedMs: 0, lastMs: 0, cheap: false };
  try {
    const grid = makeGrid(setup.map);
    // holeDist: steps from any tile into the nearest hole (used to value cheese and to flee).
    const ctx = { grid, rules, clock, holeDist: bfs(grid, grid.mouseAdj, grid.holes.map((h) => h.tile)) };
    // Warm the cache with the distance maps every turn needs, while we have 500 ms to spare.
    for (const h of grid.holes) distanceFrom(grid, 'mouse', h.entrance);
    think = setup.role === 'cat' ? createCatBrain(ctx) : createMouseBrain(ctx);
  } catch (err) {
    setupError = String(err && err.message);
  }

  return function act(obs) {
    if (!think) return { move: 'STAY', debug: `setup failed: ${setupError}`.slice(0, rules.debugMaxChars) };
    const started = nowMs();
    clock.cheap = clock.usedMs > CHEAP_MODE_SHARE * rules.gameTimeMs || clock.lastMs > SLOW_TURN_SHARE * rules.botTimeMs;
    try {
      return finishAction(think(obs), rules);
    } catch (err) {
      // Never throw: a crash would cost the turn anyway, this way the replay says why.
      return { move: 'STAY', debug: `error, staying: ${err && err.message}`.slice(0, rules.debugMaxChars) };
    } finally {
      clock.lastMs = nowMs() - started;
      clock.usedMs += clock.lastMs;
    }
  };
}

if (typeof module !== 'undefined') module.exports = { createBot };
