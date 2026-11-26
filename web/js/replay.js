// Replays: the JSON a match is saved as, and the reconstruction of every frame the viewer shows.
//
// A replay only stores what the engine records per turn (positions at the END of each turn,
// actions, debug output, events). The viewer shows each turn as the bots saw it, at the START
// of the turn: frame t = the state before turn t was resolved, plus what both bots decided
// in turn t. Frame maxTurns + 1 is the final position. What the bots could see and smell is
// not stored; it is recomputed here with the engine's own functions, so it is exactly what
// their observations contained (test/web.test.js checks this).
//
// Replays of real games (meow.tel turn logs, see turnlog.js) have no hidden house parameters
// (house.params is null): sight is then approximated from the public vision ranges in their
// rules, and scent, smell and the bell are not shown.
//
// Pure module: no DOM, runs in the browser and in Node.

import { Grid } from '../../sim/grid.mjs';
import { catVisibleKeys, mouseVisibleKeys, scentStrength, smellAround, NO_SCENT } from '../../sim/engine.mjs';

export const REPLAY_FORMAT = 'midnight-kitchen-replay';
export const REPLAY_VERSION = 1;

/**
 * @typedef {Object} Replay
 * @property {string} format          REPLAY_FORMAT
 * @property {number} version         REPLAY_VERSION
 * @property {string} createdAt       ISO date
 * @property {'simulator' | 'meowtel'} source   who played it
 * @property {{ seed: number|null, index: number|null, kind: string, map: object, params: object|null }} house
 *   params: the simulator's hidden house parameters; null for real games
 * @property {object} rules           the rules the bots were given (setup.rules)
 * @property {ReplayLeg[]} legs       one or two legs
 *
 * @typedef {Object} ReplayLeg
 * @property {number} leg             1 or 2 (also picks the bots' random seeds)
 * @property {{ name: string }} cat   who played the cat
 * @property {{ name: string }} mouse who played the mouse
 * @property {{ cat: number, mouse: number }} score
 * @property {object} stats           engine stats for the leg
 * @property {object} start           positions and cheese before turn 1
 * @property {object[]} turns         engine turn records
 */

/** Builds a replay from a house (sim/match.mjs makeHouse) and played legs. */
export function makeReplay({ house, seed, rules, legs }) {
  return {
    format: REPLAY_FORMAT,
    version: REPLAY_VERSION,
    createdAt: new Date().toISOString(),
    source: 'simulator',
    house: { seed, index: house.index, kind: house.kind, map: house.map, params: house.params },
    rules,
    legs: legs.map(({ leg, cat, mouse, result }) => ({
      leg, cat, mouse, score: result.score, stats: result.stats, start: result.start, turns: result.turns,
    })),
  };
}

/**
 * Checks that an imported object looks like a replay we can show.
 * @returns {string | null} what is wrong, or null when it is fine
 */
export function replayProblem(data) {
  if (!data || typeof data !== 'object') return 'not a JSON object';
  if (data.format !== REPLAY_FORMAT) return `not a Midnight Kitchen replay (format "${data.format}")`;
  if (data.version !== REPLAY_VERSION) return `unsupported replay version ${data.version}`;
  const map = data.house && data.house.map;
  if (!map || !Array.isArray(map.rows) || !Array.isArray(map.holes)) return 'the replay has no map';
  if (!data.house.params && data.source !== 'meowtel') return 'the replay has no house parameters';
  if (!Array.isArray(data.legs) || data.legs.length === 0) return 'the replay has no legs';
  for (const leg of data.legs) {
    if (!leg.start || !Array.isArray(leg.turns) || leg.turns.length === 0) return `leg ${leg.leg} has no turns`;
  }
  return null;
}

/** Event types the viewer lists and marks on the timeline, in display order. */
export const EVENT_TYPES = ['caught', 'delivered', 'pickup', 'dropped', 'hidingTax', 'cheeseSpawned'];

/** A short human description of an engine event. */
export function describeEvent(e) {
  switch (e.type) {
    case 'caught': return `caught at ${e.x},${e.y} (mouse back in hole ${e.respawnHole})`;
    case 'pickup': return `picked up cheese at ${e.x},${e.y}`;
    case 'dropped': return `dropped cheese at ${e.x},${e.y}`;
    case 'delivered': return `delivered cheese into hole ${e.hole}`;
    case 'cheeseSpawned': return 'new cheese appeared';
    case 'hidingTax': return 'hiding tax: cat +1';
    default: return e.type;
  }
}

/**
 * @typedef {Object} Frame  what the viewer draws for one turn
 * @property {number} turn          1..maxTurns, or maxTurns + 1 for the final position
 * @property {boolean} isFinal
 * @property {{ x: number, y: number, facing: string, stamina: number }} cat
 * @property {{ x: number, y: number, carrying: boolean, inHole: number|null, tunneling: object|null }} mouse
 * @property {number[][]} cheese     [x, y] on the floor
 * @property {{ cat: number, mouse: number }} score  before this turn
 * @property {object | null} record  the engine record of this turn (actions, debug, outcome events)
 * @property {object[]} received     events the bots received this turn (= the previous turn's)
 * @property {Set<number>} catVisible    tile keys the cat sees
 * @property {Set<number>} mouseVisible  tile keys the mouse sees (empty in a tunnel)
 * @property {number[][]} scent      [x, y, strength] of every scent mark (God view)
 * @property {number[][]} smelled    [x, y, strength] the cat smells this turn (its observation)
 * @property {boolean} catSeesMouse  the cat's observation included the mouse
 * @property {boolean} mouseSeesCat  the mouse's observation included the cat
 * @property {number} tunnelProgress 0..1 along the current tunnel trip (0 when not tunneling)
 * @property {boolean} catSprinted   the cat sprinted last turn (the bell carries farther this turn)
 * @property {string} mouseFacing    the mouse's last move direction, for drawing it
 */

/**
 * The cat's all-around sight radius, used only for real games whose logs don't give it.
 * A guess, like the ranges in sim/params.mjs.
 */
export const APPROX_CAT_NEAR_RANGE = 1.5;

/** Vision ranges of a real game, from the public numbers in its log's rules. */
function approximateVision(rules) {
  return {
    catViewRange: rules.catVisionRange ?? 6,
    catNearRange: APPROX_CAT_NEAR_RANGE,
    mouseViewRange: rules.mouseVisionRange ?? 4,
  };
}

/** Precomputes what is needed to build any frame of one leg quickly, in any order. */
export class LegView {
  /** @param {Replay} replay @param {number} legIndex index into replay.legs */
  constructor(replay, legIndex) {
    this.replay = replay;
    this.leg = replay.legs[legIndex];
    this.map = replay.house.map;
    this.params = replay.house.params;
    /** Simulator games are exact; real games only approximate sight and know no scent. */
    this.exact = Boolean(this.params);
    this.vision = this.params || approximateVision(replay.rules || {});
    this.grid = new Grid(this.map);
    this.turns = this.leg.turns;
    this.lastFrame = this.turns.length + 1;
    this.events = this.listEvents();
  }

  /** Every event of the leg, tagged with the turn in which it happened. */
  listEvents() {
    const out = [];
    for (const record of this.turns) {
      for (const event of record.events) out.push({ turn: record.turn, ...event });
    }
    return out;
  }

  /** The engine record at the END of turn t (t = 0 means the starting position). */
  stateAfter(t) {
    return t === 0 ? { ...this.leg.start, score: { cat: 0, mouse: 0 } } : this.turns[t - 1];
  }

  /** @param {number} turn 1..lastFrame @returns {Frame} */
  frame(turn) {
    const t = Math.min(Math.max(1, Math.round(turn)), this.lastFrame);
    const before = this.stateAfter(t - 1);
    const cat = { ...before.cat };
    const mouse = { ...before.mouse };
    const tunneling = Boolean(mouse.tunneling);
    const hidden = tunneling || mouse.inHole !== null;
    const record = this.turns[t - 1] || null;
    const scentTurn = this.exact ? this.scentMarksAt(t) : null;
    const catVisible = new Set(catVisibleKeys(this.grid, cat, this.vision));
    const mouseVisible = new Set(tunneling ? [] : mouseVisibleKeys(this.grid, mouse, this.vision));
    // Simulator games record what each bot saw; for real games it is estimated from sight alone.
    const exactSight = this.exact && record;
    return {
      turn: t,
      isFinal: t === this.lastFrame,
      cat,
      mouse,
      cheese: before.cheese,
      score: before.score,
      record,
      received: t >= 2 ? this.turns[t - 2].events : [],
      catVisible,
      mouseVisible,
      catSeesMouse: exactSight ? record.catSawMouse : !hidden && catVisible.has(this.grid.key(mouse.x, mouse.y)),
      mouseSeesCat: exactSight ? record.mouseSawCat : mouseVisible.has(this.grid.key(cat.x, cat.y)),
      tunnelProgress: tunneling ? this.tunnelProgress(t) : 0,
      scent: scentTurn ? this.allScent(scentTurn, t) : [],
      smelled: scentTurn ? smellAround(this.grid, cat, this.params, scentTurn, t) : [],
      catSprinted: t >= 2 && this.turns[t - 2].catAction.sprint === true,
      mouseFacing: this.lastMouseMove(t),
    };
  }

  /**
   * How far along its tunnel the mouse is at the start of turn t. A trip of D turns is
   * recorded as turnsLeft D, D-1, ..., 1 at the end of each of its turns.
   */
  tunnelProgress(t) {
    let s = t - 1;
    while (s > 1 && this.turns[s - 2].mouse.tunneling) s--;
    const total = this.stateAfter(s).mouse.tunneling.turnsLeft;
    const left = this.stateAfter(t - 1).mouse.tunneling.turnsLeft;
    return 1 - left / (total + 1);
  }

  /** Direction of the mouse's latest move before turn t (looking back a few turns), 'E' if none. */
  lastMouseMove(t) {
    for (let s = t - 1; s >= Math.max(1, t - 12); s--) {
      const move = this.turns[s - 1].mouseAction.move;
      if (move !== 'STAY') return move;
    }
    return 'E';
  }

  /**
   * Rebuilds the engine's scent map as it was at the start of turn t: for every tile, the last
   * turn (before t) the mouse ended on it while outside holes. A mark keeps scentKeep of its
   * strength per turn and is gone once it rounds to 0 (below 0.005), so only that window is replayed.
   */
  scentMarksAt(t) {
    const marks = new Int32Array(this.map.width * this.map.height).fill(NO_SCENT);
    const window = Math.ceil(Math.log(0.005) / Math.log(this.params.scentKeep)) + 1;
    for (let s = Math.max(1, t - window); s <= t - 1; s++) {
      const spot = this.scentSpot(this.turns[s - 1]);
      if (spot) marks[this.grid.key(spot.x, spot.y)] = s;
    }
    return marks;
  }

  /**
   * Where the mouse left scent at the end of a turn, or null. The engine marks the tile the
   * mouse moved to before checking for a catch, so on a catch the mark is at the catch tile
   * (the record already shows the mouse back in a hole).
   */
  scentSpot(record) {
    const caught = record.events.find((e) => e.type === 'caught');
    if (caught) return { x: caught.x, y: caught.y };
    const hidden = record.mouse.inHole !== null || record.mouse.tunneling;
    return hidden ? null : record.mouse;
  }

  allScent(marks, t) {
    const out = [];
    for (let k = 0; k < marks.length; k++) {
      if (marks[k] === NO_SCENT) continue;
      const strength = scentStrength(this.params, marks[k], t);
      if (strength > 0) out.push([k % this.map.width, Math.floor(k / this.map.width), strength]);
    }
    return out;
  }
}
