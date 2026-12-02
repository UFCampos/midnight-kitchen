// Game engine: plays one leg (one cat bot vs one mouse bot on one house) by the rules in
// docs/RULES.md. Rule details the official page leaves open are documented in
// docs/SIM_ASSUMPTIONS.md; comments marked "ASSUMPTION" point at them.
//
// This is the single source of truth for the rules: the CLI (sim/arena.js, via require) and
// the web simulator (web/, via import) both run this file unchanged.
//
// One turn:
//   1. beginTurn: roll `heavy` for a carrying mouse, hand out last turn's events, build both
//      observations from the same state
//   2. the caller asks both bots for an action: synchronously (runLeg, node:vm bots) or
//      asynchronously (runLegAsync, e.g. Web Workers); each answer is a BotReply
//   3. endTurn: judge both replies (errors, timeouts, time budget, invalid actions -> STAY),
//      then resolve: cat moves, mouse moves, catch / delivery / pickup, scent, hiding tax,
//      cheese respawn. Events produced here reach both bots next turn.

import { createRng, hashSeed } from './rng.mjs';
import { DIR_NAMES, DIRS, Grid, hasLineOfSight, bfsDistances } from './grid.mjs';

/** Public rules, as handed to the bots in setup.rules. Numbers not given by RULES.md are guesses. */
const DEFAULT_RULES = Object.freeze({
  maxTurns: 400,
  catchPoints: 3,
  cheesePoints: 3,
  hidingTaxEvery: 15,
  botTimeMs: 50,
  gameTimeMs: 5000,
  initTimeMs: 500,
  debugMaxChars: 200,
  debugMaxTiles: 400,
});

const MOVES = ['N', 'S', 'E', 'W', 'STAY'];
const STAY = Object.freeze({ move: 'STAY' });
const NO_SCENT = -1;
const TIMEOUT_CODE = 'ERR_SCRIPT_EXECUTION_TIMEOUT'; // thrown by node:vm (see loadBot.js)

const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const now = () => performance.now();

// ---------------------------------------------------------------- vision

/**
 * Tiles the cat sees: everything in front of it or to its sides (forward offset >= 0) within
 * Euclidean catViewRange, plus a disc of radius catNearRange all around (the 8 neighbours).
 * Line of sight is blocked by walls and holes.
 * Measured on 22,800 live turns of our cat (docs/SIM_FIDELITY.md): this model explains every
 * sighting; the 90-degree cone the sim used before missed 987 of them (e.g. facing E, it sees a
 * mouse 8 tiles due north).
 * @returns {number[]} tile keys
 */
function catVisibleKeys(grid, cat, params) {
  const { dx: fx, dy: fy } = DIRS[cat.facing];
  const reach = Math.ceil(Math.max(params.catViewRange, params.catNearRange));
  const near2 = params.catNearRange * params.catNearRange;
  const range2 = params.catViewRange * params.catViewRange;
  const keys = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = cat.x + dx;
      const y = cat.y + dy;
      if (!grid.inBounds(x, y)) continue;
      const forward = dx * fx + dy * fy;
      const inFront = forward >= 0 && dx * dx + dy * dy <= range2;
      const inNear = dx * dx + dy * dy <= near2;
      if ((inFront || inNear) && hasLineOfSight(grid, cat.x, cat.y, x, y)) keys.push(grid.key(x, y));
    }
  }
  return keys;
}

/** Tiles the mouse sees: a disc of radius mouseViewRange, line of sight required. */
function mouseVisibleKeys(grid, mouse, params) {
  const reach = Math.ceil(params.mouseViewRange);
  const range2 = params.mouseViewRange * params.mouseViewRange;
  const keys = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = mouse.x + dx;
      const y = mouse.y + dy;
      if (!grid.inBounds(x, y) || dx * dx + dy * dy > range2) continue;
      if (hasLineOfSight(grid, mouse.x, mouse.y, x, y)) keys.push(grid.key(x, y));
    }
  }
  return keys;
}

// ---------------------------------------------------------------- scent

/**
 * Strength of a scent mark at the start of `turn`, for a mouse that ended turn `leftOn` there.
 * Multiplicative: scentKeep^age, age 0 = the mouse ended last turn there. 2 decimals.
 * Measured live (docs/SIM_FIDELITY.md): our cat's own decay estimate starts near 0.2 on a fresh trail
 * and falls to 0.02 as it ages, which a linear fade cannot do; replaying our cat with x0.85-0.88 per
 * turn and a smell range of 2 reproduces its live decisions best.
 */
function scentStrength(params, leftOn, turn) {
  return round2(params.scentKeep ** (turn - 1 - leftOn));
}

/**
 * What the cat smells at the start of `turn`: [x, y, strength] for tiles within smellRange
 * (Euclidean) whose mark is still above 0. ASSUMPTION: walls don't block smell.
 * @param {Int32Array} scentTurn  per tile key, the last turn the mouse ended there (NO_SCENT if never)
 */
function smellAround(grid, cat, params, scentTurn, turn) {
  const reach = Math.floor(params.smellRange);
  const range2 = params.smellRange * params.smellRange;
  const scent = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) {
      const x = cat.x + dx;
      const y = cat.y + dy;
      if (!grid.inBounds(x, y) || dx * dx + dy * dy > range2) continue;
      const leftOn = scentTurn[grid.key(x, y)];
      if (leftOn === NO_SCENT) continue;
      const strength = scentStrength(params, leftOn, turn);
      if (strength > 0) scent.push([x, y, strength]);
    }
  }
  return scent;
}

// ---------------------------------------------------------------- actions

/**
 * Turns whatever a bot returned into a clean action. Unknown `move` -> invalid (the caller
 * plays STAY). Optional fields of the wrong type or for the other role are ignored.
 * @returns {{ valid: boolean, action: object, debug: string | null, debugTiles: number[][] | null }}
 */
function normalizeAction(raw, role, rules) {
  if (typeof raw === 'string') {
    return MOVES.includes(raw)
      ? { valid: true, action: { move: raw }, debug: null, debugTiles: null }
      : { valid: false, action: STAY, debug: null, debugTiles: null };
  }
  if (!raw || typeof raw !== 'object' || !MOVES.includes(raw.move)) {
    return { valid: false, action: STAY, debug: null, debugTiles: null };
  }
  const action = { move: raw.move };
  if (role === 'cat') {
    if (raw.sprint === true) action.sprint = true;
    if (DIR_NAMES.includes(raw.look)) action.look = raw.look;
  } else {
    if (Number.isInteger(raw.tunnel)) action.tunnel = raw.tunnel;
    if (raw.drop === true) action.drop = true;
  }
  const debug = typeof raw.debug === 'string' ? raw.debug.slice(0, rules.debugMaxChars) : null;
  const debugTiles = Array.isArray(raw.debugTiles)
    ? raw.debugTiles
      .filter((t) => Array.isArray(t) && t.length >= 2 && t.slice(0, 3).every(Number.isFinite))
      .slice(0, rules.debugMaxTiles)
      .map((t) => t.slice(0, 3))
    : null;
  return { valid: true, action, debug, debugTiles };
}

function describeError(err) {
  if (err && typeof err.message === 'string') return err.message;
  try { return String(err); } catch { return 'unprintable error'; }
}

// ---------------------------------------------------------------- the leg

class Leg {
  constructor({ map, params, catCreate, mouseCreate, seed = 1, maxTurns, rules, start, record = true }) {
    this.rules = { ...DEFAULT_RULES, ...rules };
    if (maxTurns !== undefined) this.rules.maxTurns = maxTurns;
    this.map = map;
    this.params = params;
    this.grid = new Grid(map);
    this.rng = createRng(hashSeed('engine', seed));
    this.record = record;
    this.tunnelTurns = tunnelDurations(map.holes, params.tunnelTurnsPerTile);
    this.cheeseTiles = this.listCheeseTiles();

    this.turn = 0;
    this.score = { cat: 0, mouse: 0 };
    this.stats = {
      catches: 0, deliveries: 0, hidingTax: 0, pickups: 0, drops: 0,
      catMs: 0, mouseMs: 0,
      errors: { cat: 0, mouse: 0 }, timeouts: { cat: 0, mouse: 0 }, invalid: { cat: 0, mouse: 0 },
      outOfTime: { cat: false, mouse: false },
      errorMessages: [],
      timeoutCalls: [],   // { role, turn, ms } of the first 20 timeouts: a slow bot or a pause of the whole process?
    };
    this.turns = [];
    this.pendingEvents = [];
    this.cheese = []; // [{ x, y }] lying on the floor
    this.cheeseDue = []; // turn numbers at which a new cheese appears
    this.scentTurn = new Int32Array(map.width * map.height).fill(NO_SCENT);

    this.placeAnimals(start || {});
    if (start && start.cheese) this.cheese = start.cheese.map(([x, y]) => ({ x, y }));
    else for (let i = 0; i < params.cheeseCount; i++) this.spawnCheese();

    // Where everything stood before turn 1, so a replay can show the starting position.
    this.startState = this.snapshot();

    this.catSeat = { role: 'cat', loaded: false, act: null, usedMs: 0, initError: null };
    this.mouseSeat = { role: 'mouse', loaded: false, act: null, usedMs: 0, initError: null };
    if (catCreate) this.createBot(this.catSeat, catCreate);
    if (mouseCreate) this.createBot(this.mouseSeat, mouseCreate);
  }

  // ---- setup

  /**
   * ASSUMPTION: the mouse starts inside a random hole; the cat starts on a random floor tile
   * among the farthest quarter (by walking distance) from that hole's entrance, facing N.
   * `start` overrides either, for tests: { cat: { x, y, facing? }, mouse: { hole } | { x, y } }.
   */
  placeAnimals(start) {
    const { holes } = this.map;
    let mx;
    let my;
    if (start.mouse && start.mouse.x !== undefined) ({ x: mx, y: my } = start.mouse);
    else {
      const hole = holes[start.mouse && start.mouse.hole !== undefined ? start.mouse.hole : this.rng.int(0, holes.length - 1)];
      mx = hole.x;
      my = hole.y;
    }
    this.mouse = {
      x: mx, y: my, carrying: false, inHole: this.grid.holeAt(mx, my), tunneling: null,
      heavy: false, noPickKey: -1, hiddenTurns: 0,
    };

    let cat = start.cat;
    if (!cat) {
      const from = this.mouse.inHole !== null ? holes[this.mouse.inHole].entrance : this.mouse;
      const dist = bfsDistances(this.grid, from.x, from.y, (x, y) => this.grid.isFloor(x, y));
      const reachable = this.cheeseTiles.filter((k) => dist[k] > 0).sort((a, b) => dist[b] - dist[a]);
      const k = reachable[this.rng.int(0, Math.max(0, Math.floor(reachable.length / 4) - 1))];
      cat = { x: k % this.map.width, y: Math.floor(k / this.map.width) };
    }
    this.cat = { x: cat.x, y: cat.y, facing: cat.facing || 'N', stamina: this.params.staminaMax, sprinted: false };
  }

  /** Floor and table tiles that are not hole entrances: where cheese (and the cat) may appear. */
  listCheeseTiles() {
    const entrances = new Set(this.map.holes.map((h) => this.grid.key(h.entrance.x, h.entrance.y)));
    const keys = [];
    for (let y = 0; y < this.map.height; y++) {
      for (let x = 0; x < this.map.width; x++) {
        const k = this.grid.key(x, y);
        if (this.grid.isFloor(x, y) && !entrances.has(k)) keys.push(k);
      }
    }
    return keys;
  }

  /** Positions and cheese right now (used for the replay's starting frame). */
  snapshot() {
    const { cat, mouse } = this;
    return {
      cat: { x: cat.x, y: cat.y, facing: cat.facing, stamina: round2(cat.stamina) },
      mouse: { x: mouse.x, y: mouse.y, carrying: mouse.carrying, inHole: mouse.inHole, tunneling: null },
      cheese: this.cheese.map((c) => [c.x, c.y]),
    };
  }

  /** What `createBot(setup)` receives. Every call returns a fresh copy the bot may mutate. */
  setupFor(role) {
    // The real site also exposes these per-house numbers in rules (seen in replay headers).
    const houseRules = {
      width: this.map.width,
      height: this.map.height,
      catVisionRange: this.params.catViewRange,
      mouseVisionRange: this.params.mouseViewRange,
      catStaminaMax: this.params.staminaMax,
    };
    return { role, map: JSON.parse(JSON.stringify(this.map)), rules: { ...this.rules, ...houseRules } };
  }

  /** Synchronous bots: calls createBot right here and times it. */
  createBot(seat, create) {
    const setup = this.setupFor(seat.role);
    let act = null;
    let error = null;
    const t0 = now();
    try {
      act = create(setup);
      if (typeof act !== 'function') error = 'createBot did not return a function';
    } catch (err) {
      error = describeError(err);
    }
    this.attachBot(seat, { ms: now() - t0, error }, act);
  }

  /**
   * Records how a bot's createBot went: `{ ms, error }` (error is a string or null).
   * A bot that failed or took longer than initTimeMs plays STAY all game.
   * @param {Function} [act] the act function, for bots the engine calls itself (runLeg)
   */
  attachBot(seat, { ms, error }, act = null) {
    seat.initError = error || (ms > this.rules.initTimeMs ? `createBot took ${ms.toFixed(0)} ms` : null);
    seat.loaded = !seat.initError;
    seat.act = seat.loaded ? act : null;
    if (seat.initError) {
      this.stats.errors[seat.role]++;
      this.stats.errorMessages.push(`${seat.role} createBot: ${seat.initError}`);
    }
  }

  // ---- main loop

  isOver() {
    return this.turn >= this.rules.maxTurns;
  }

  /** Plays the whole leg with synchronous bots (passed as catCreate / mouseCreate). */
  run() {
    while (!this.isOver()) {
      const obs = this.beginTurn();
      this.endTurn(this.callSync(this.catSeat, obs.cat), this.callSync(this.mouseSeat, obs.mouse));
    }
    return this.result();
  }

  result() {
    this.stats.turnsPlayed = this.turn;
    return { score: { ...this.score }, stats: this.stats, turns: this.turns, start: this.startState };
  }

  /**
   * First half of a turn: rolls `heavy`, delivers last turn's events and builds both
   * observations from the same state. Returns what each bot receives this turn.
   * @returns {{ cat: object, mouse: object }}
   */
  beginTurn() {
    this.turn++;
    const mouse = this.mouse;
    mouse.heavy = mouse.carrying && this.rng.chance(this.params.heavyChance);
    const events = this.pendingEvents;
    this.pendingEvents = [];
    this.catView = this.observeCat(events);
    this.mouseView = this.observeMouse(events);
    return { cat: this.catView.obs, mouse: this.mouseView.obs };
  }

  /** Whether a bot is asked for an action this turn (not if it failed to load or ran out of time). */
  wantsAction(seat) {
    return seat.loaded && !this.stats.outOfTime[seat.role];
  }

  /**
   * @typedef {Object} BotReply  what one act() call produced, however the bot was run
   * @property {*} raw                 the value act returned (anything; validated in judge)
   * @property {number} ms             how long the call took
   * @property {string | null} error   message of the exception it threw, if any
   * @property {boolean} [timedOut]    the call was interrupted for running too long
   * @property {string[]} [logs]       console.log lines printed during the call
   */

  /** Calls a synchronous bot and wraps the outcome in a BotReply (null when it is not called). */
  callSync(seat, obs) {
    if (!this.wantsAction(seat)) return null;
    let raw;
    let thrown = null;
    const t0 = now();
    try {
      raw = seat.act(obs);
    } catch (err) {
      thrown = err;
    }
    const ms = now() - t0;
    const logs = typeof seat.act.drainLogs === 'function' ? seat.act.drainLogs() : [];
    return {
      raw,
      ms,
      logs,
      timedOut: Boolean(thrown && thrown.code === TIMEOUT_CODE),
      error: thrown ? describeError(thrown) : null,
    };
  }

  /**
   * Second half of a turn: judges both replies, resolves the moves and records the turn.
   * @param {BotReply | null} catReply
   * @param {BotReply | null} mouseReply
   */
  endTurn(catReply, mouseReply) {
    const mouse = this.mouse;
    const catCall = this.judge(this.catSeat, catReply);
    const mouseCall = this.judge(this.mouseSeat, mouseReply);

    const heavy = mouse.heavy;
    const newEvents = this.resolve(catCall.action, mouseCall.action);
    this.pendingEvents = newEvents;

    if (this.record) {
      this.turns.push({
        turn: this.turn,
        cat: { x: this.cat.x, y: this.cat.y, facing: this.cat.facing, stamina: round2(this.cat.stamina) },
        mouse: {
          x: mouse.x, y: mouse.y, carrying: mouse.carrying, inHole: mouse.inHole,
          tunneling: mouse.tunneling && { ...mouse.tunneling },
        },
        cheese: this.cheese.map((c) => [c.x, c.y]),
        score: { ...this.score },
        events: newEvents,
        catAction: catCall.action, mouseAction: mouseCall.action,
        catStatus: catCall.status, mouseStatus: mouseCall.status,
        catError: catCall.error, mouseError: mouseCall.error,
        catDebug: catCall.debug, mouseDebug: mouseCall.debug,
        catDebugTiles: catCall.debugTiles, mouseDebugTiles: mouseCall.debugTiles,
        catLogs: catCall.logs, mouseLogs: mouseCall.logs,
        catSawMouse: this.catView.sawMouse, mouseSawCat: this.mouseView.sawCat,
        bell: this.mouseView.obs.bell, bellLoud: this.mouseView.obs.bellLoud, heavy,
      });
    }
  }

  /**
   * Turns a bot's reply into the action played. Exceptions, timeouts, an exhausted game
   * budget and invalid actions all become STAY.
   * @param {BotReply | null} reply null when the bot was not called (see wantsAction)
   */
  judge(seat, reply) {
    const result = { action: STAY, status: 'ok', error: null, debug: null, debugTiles: null, logs: null };
    if (!seat.loaded) return { ...result, status: 'noBot' };
    if (this.stats.outOfTime[seat.role]) return { ...result, status: 'outOfTime' };

    const { ms, error } = reply;
    seat.usedMs += ms;
    this.stats[`${seat.role}Ms`] += ms;
    if (reply.logs && reply.logs.length) result.logs = reply.logs;

    if (reply.timedOut) return this.timeout(seat, result, ms);
    if (error) {
      this.stats.errors[seat.role]++;
      if (this.stats.errorMessages.length < 20) this.stats.errorMessages.push(`${seat.role} turn ${this.turn}: ${error}`);
      return { ...result, status: 'error', error };
    }
    if (ms > this.rules.botTimeMs) return this.timeout(seat, result, ms);
    if (seat.usedMs > this.rules.gameTimeMs) {
      this.stats.outOfTime[seat.role] = true;
      return { ...result, status: 'outOfTime' };
    }

    const parsed = normalizeAction(reply.raw, seat.role, this.rules);
    if (!parsed.valid) this.stats.invalid[seat.role]++;
    return {
      ...result,
      action: parsed.action,
      status: parsed.valid ? 'ok' : 'invalid',
      debug: parsed.debug,
      debugTiles: parsed.debugTiles,
    };
  }

  timeout(seat, result, ms) {
    this.stats.timeouts[seat.role]++;
    if (this.stats.timeoutCalls.length < 20) this.stats.timeoutCalls.push({ role: seat.role, turn: this.turn, ms: Math.round(ms) });
    if (seat.usedMs > this.rules.gameTimeMs) this.stats.outOfTime[seat.role] = true;
    return { ...result, status: 'timeout' };
  }

  // ---- observations

  isHidden() {
    return this.mouse.inHole !== null || this.mouse.tunneling !== null;
  }

  keysToTiles(keys) {
    const w = this.map.width;
    return keys.map((k) => [k % w, Math.floor(k / w)]);
  }

  commonObs(role) {
    return {
      turn: this.turn,
      maxTurns: this.rules.maxTurns,
      role,
      score: { ...this.score },
    };
  }

  observeCat(events) {
    const { cat, mouse, grid, params } = this;
    const visibleKeys = catVisibleKeys(grid, cat, params);

    // ASSUMPTION: a visible mouse on a table is spotted with tableSpotChance, rolled every turn.
    let seen = null;
    if (!this.isHidden() && visibleKeys.includes(grid.key(mouse.x, mouse.y))) {
      const onTable = grid.tile(mouse.x, mouse.y) === 'T';
      if (!onTable || this.rng.chance(params.tableSpotChance)) {
        seen = { x: mouse.x, y: mouse.y, carrying: mouse.carrying };
      }
    }

    const obs = {
      ...this.commonObs('cat'),
      you: { x: cat.x, y: cat.y, facing: cat.facing, stamina: round2(cat.stamina) },
      mouse: seen,
      visible: this.keysToTiles(visibleKeys),
      scent: this.smell(),
      cheese: this.cheese.map((c) => [c.x, c.y]),
      events: events.map((e) => ({ ...e })),
    };
    return { obs, sawMouse: seen !== null };
  }

  smell() {
    return smellAround(this.grid, this.cat, this.params, this.scentTurn, this.turn);
  }

  observeMouse(events) {
    const { cat, mouse, grid, params } = this;
    const tunneling = mouse.tunneling !== null;
    const visibleKeys = tunneling ? [] : mouseVisibleKeys(grid, mouse, params);
    const sawCat = !tunneling && visibleKeys.includes(grid.key(cat.x, cat.y));

    // bell = Euclidean distance + Gaussian noise (sd bellNoise), heard up to bellRange
    // (+ sprintBellBonus right after a sprint); silent while tunneling, audible inside holes.
    // Measured live: unbiased, sd ~2.75 at every distance (docs/SIM_FIDELITY.md).
    let bell = null;
    if (!tunneling) {
      const distance = Math.hypot(cat.x - mouse.x, cat.y - mouse.y);
      const range = params.bellRange + (cat.sprinted ? params.sprintBellBonus : 0);
      if (distance <= range) {
        bell = round1(Math.max(0, distance + this.rng.normal() * params.bellNoise));
      }
    }

    const obs = {
      ...this.commonObs('mouse'),
      you: {
        x: mouse.x,
        y: mouse.y,
        carrying: mouse.carrying,
        inHole: mouse.inHole,
        tunneling: mouse.tunneling && { ...mouse.tunneling },
        heavy: mouse.heavy,
      },
      cat: sawCat ? { x: cat.x, y: cat.y, facing: cat.facing, stamina: round2(cat.stamina) } : null,
      bell,
      bellLoud: cat.sprinted && bell !== null,
      visible: this.keysToTiles(visibleKeys),
      cheese: this.cheese.map((c) => [c.x, c.y]),
      events: events.map((e) => ({ ...e })),
    };
    return { obs, sawCat };
  }

  // ---- resolution

  resolve(catAction, mouseAction) {
    const events = [];
    const catPath = this.moveCat(catAction);
    const mouseFrom = { x: this.mouse.x, y: this.mouse.y };
    const enteredHole = this.moveMouse(mouseAction, events);
    this.leaveScent();

    const caught = this.isCaught(catPath, mouseFrom);
    if (caught) this.catchMouse(events);
    else if (enteredHole !== null && this.mouse.carrying) this.deliver(enteredHole, events);
    else this.tryPickup(events);

    this.chargeHidingTax(caught, events);
    this.spawnDueCheese(events);
    return events;
  }

  /**
   * Moves the cat and returns every tile it stood on this turn, starting tile first.
   * ASSUMPTIONS: facing follows the requested move even into a wall; `look` is applied last.
   * A sprint needs stamina >= sprintCost, is charged once the first step succeeds, and stops
   * early at a wall. Without enough stamina it is a normal 1-tile move.
   */
  moveCat(action) {
    const { cat, grid, params } = this;
    const path = [{ x: cat.x, y: cat.y }];
    let sprinted = false;
    if (action.move !== 'STAY') {
      const { dx, dy } = DIRS[action.move];
      cat.facing = action.move;
      const sprint = action.sprint === true && cat.stamina >= params.sprintCost;
      for (let step = 0; step < (sprint ? 2 : 1); step++) {
        if (!grid.isFloor(cat.x + dx, cat.y + dy)) break;
        cat.x += dx;
        cat.y += dy;
        path.push({ x: cat.x, y: cat.y });
      }
      if (sprint && path.length > 1) {
        cat.stamina -= params.sprintCost;
        sprinted = true;
      }
    }
    if (action.look) cat.facing = action.look;
    if (!sprinted) cat.stamina = Math.min(params.staminaMax, cat.stamina + params.staminaRegen);
    cat.sprinted = sprinted;
    return path;
  }

  /**
   * Moves the mouse (or advances its tunnel trip). Returns the hole number it walked into
   * this turn, or null.
   */
  moveMouse(action, events) {
    const { mouse, grid, map } = this;

    if (mouse.tunneling) {
      mouse.tunneling.turnsLeft--;
      if (mouse.tunneling.turnsLeft <= 0) {
        const to = mouse.tunneling.to;
        mouse.x = map.holes[to].x;
        mouse.y = map.holes[to].y;
        mouse.inHole = to;
        mouse.tunneling = null;
      }
      return null;
    }

    const wantsTunnel = action.tunnel !== undefined && mouse.inHole !== null
      && action.tunnel >= 0 && action.tunnel < map.holes.length && action.tunnel !== mouse.inHole;
    if (wantsTunnel) {
      // ASSUMPTION: the mouse keeps the departure hole's x,y until it arrives.
      mouse.tunneling = { to: action.tunnel, turnsLeft: this.tunnelTurns[mouse.inHole][action.tunnel] };
      mouse.inHole = null;
      return null;
    }

    // ASSUMPTION: a valid drop uses the whole turn (any move is ignored); a drop that is not
    // allowed (not carrying, in a hole, cheese already on the tile) is ignored and the move happens.
    const canDrop = mouse.carrying && mouse.inHole === null && this.cheeseIndexAt(mouse.x, mouse.y) === -1;
    if (action.drop && canDrop) {
      mouse.carrying = false;
      this.cheese.push({ x: mouse.x, y: mouse.y });
      mouse.noPickKey = grid.key(mouse.x, mouse.y);
      this.stats.drops++;
      events.push({ type: 'dropped', x: mouse.x, y: mouse.y });
      return null;
    }

    if (action.move === 'STAY' || mouse.heavy) return null;
    const { dx, dy } = DIRS[action.move];
    if (!grid.isMouseWalkable(mouse.x + dx, mouse.y + dy)) return null;
    mouse.x += dx;
    mouse.y += dy;
    mouse.noPickKey = -1; // stepped off the drop tile: it may pick that cheese up again later
    mouse.inHole = grid.holeAt(mouse.x, mouse.y);
    return mouse.inHole;
  }

  leaveScent() {
    if (!this.isHidden()) this.scentTurn[this.grid.key(this.mouse.x, this.mouse.y)] = this.turn;
  }

  /** Same tile at the end, or the two swapped tiles. A sprint counts both tiles it crosses. */
  isCaught(catPath, mouseFrom) {
    if (this.isHidden()) return false;
    const { mouse } = this;
    const same = (a, b) => a.x === b.x && a.y === b.y;
    const catTiles = catPath.length > 1 ? catPath.slice(1) : catPath;
    if (catTiles.some((t) => same(t, mouse))) return true;
    for (let i = 0; i + 1 < catPath.length; i++) {
      if (same(catPath[i], mouse) && same(catPath[i + 1], mouseFrom)) return true;
    }
    return false;
  }

  /** ASSUMPTION: the mouse respawns in a uniformly random hole; it is not taxed that turn. */
  catchMouse(events) {
    const { mouse, map } = this;
    const at = { x: mouse.x, y: mouse.y };
    if (mouse.carrying) {
      mouse.carrying = false;
      this.cheeseDue.push(this.turn + this.params.cheeseRespawnDelay);
    }
    const hole = this.rng.int(0, map.holes.length - 1);
    Object.assign(mouse, { x: map.holes[hole].x, y: map.holes[hole].y, inHole: hole, tunneling: null, noPickKey: -1 });
    this.score.cat += this.rules.catchPoints;
    this.stats.catches++;
    events.push({ type: 'caught', x: at.x, y: at.y, respawnHole: hole });
  }

  deliver(hole, events) {
    this.mouse.carrying = false;
    this.score.mouse += this.rules.cheesePoints;
    this.stats.deliveries++;
    this.cheeseDue.push(this.turn + this.params.cheeseRespawnDelay);
    events.push({ type: 'delivered', hole });
  }

  tryPickup(events) {
    const { mouse, grid } = this;
    if (mouse.carrying || this.isHidden() || grid.key(mouse.x, mouse.y) === mouse.noPickKey) return;
    const i = this.cheeseIndexAt(mouse.x, mouse.y);
    if (i === -1) return;
    this.cheese.splice(i, 1);
    mouse.carrying = true;
    this.stats.pickups++;
    events.push({ type: 'pickup', x: mouse.x, y: mouse.y });
  }

  cheeseIndexAt(x, y) {
    return this.cheese.findIndex((c) => c.x === x && c.y === y);
  }

  /** Every hidingTaxEvery turns spent in holes or tunnels (in total) gives the cat a point. */
  chargeHidingTax(caught, events) {
    if (caught || !this.isHidden()) return;
    this.mouse.hiddenTurns++;
    if (this.mouse.hiddenTurns % this.rules.hidingTaxEvery === 0) {
      this.score.cat += 1;
      this.stats.hidingTax++;
      events.push({ type: 'hidingTax' });
    }
  }

  spawnDueCheese(events) {
    const due = this.cheeseDue.filter((t) => t <= this.turn);
    this.cheeseDue = this.cheeseDue.filter((t) => t > this.turn);
    for (let i = 0; i < due.length; i++) {
      if (this.spawnCheese()) events.push({ type: 'cheeseSpawned' });
    }
  }

  /**
   * ASSUMPTION: new cheese appears on a random floor/table tile that is not a hole entrance,
   * not under the cat or the mouse and not already holding cheese.
   */
  spawnCheese() {
    const { grid, cat, mouse } = this;
    const taken = new Set(this.cheese.map((c) => grid.key(c.x, c.y)));
    taken.add(grid.key(cat.x, cat.y));
    taken.add(grid.key(mouse.x, mouse.y));
    const free = this.cheeseTiles.filter((k) => !taken.has(k));
    if (free.length === 0) return false;
    const k = this.rng.pick(free);
    this.cheese.push({ x: k % this.map.width, y: Math.floor(k / this.map.width) });
    return true;
  }
}

/**
 * Tunnel trip length between every pair of holes: ceil(Manhattan distance * turnsPerTile), at least 1.
 * Measured live: Manhattan fits 54 of 56 houses, Euclidean only 8 (docs/SIM_FIDELITY.md).
 */
function tunnelDurations(holes, turnsPerTile) {
  return holes.map((a) => holes.map((b) => Math.max(1, Math.ceil((Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * turnsPerTile))));
}

/**
 * Plays one leg with synchronous bots.
 * @param {{ map: object, params: object, catCreate: Function, mouseCreate: Function, seed?: number,
 *           maxTurns?: number, rules?: object, start?: object, record?: boolean }} options
 * @returns {{ score: { cat: number, mouse: number }, stats: object, turns: object[], start: object }}
 */
function runLeg(options) {
  return new Leg(options).run();
}

/**
 * @typedef {Object} AsyncBot  a bot that answers through promises (e.g. one running in a Web Worker)
 * @property {(setup: object) => Promise<{ ms: number, error: string | null }>} init  runs createBot
 * @property {(obs: object, budgetMs: number) => Promise<BotReply>} act
 *   budgetMs = game time the bot has left. A bot that cannot be interrupted may be abandoned
 *   once it runs past that: it then replies { timedOut: true, ms: <time waited> }.
 */

/**
 * Plays one leg with asynchronous bots. Same rules, same random rolls and the same order of
 * bookkeeping as runLeg, so the same bots and seeds give the same game.
 * @param {object} options as runLeg, but catBot / mouseBot (AsyncBot) instead of the create functions
 * @param {(turn: number, leg: Leg) => (void | Promise<void>)} [options.onTurn] called after every turn
 */
async function runLegAsync({ catBot, mouseBot, onTurn, ...options }) {
  const leg = new Leg(options);
  const [catInit, mouseInit] = await Promise.all([
    catBot.init(leg.setupFor('cat')),
    mouseBot.init(leg.setupFor('mouse')),
  ]);
  leg.attachBot(leg.catSeat, catInit);
  leg.attachBot(leg.mouseSeat, mouseInit);

  const ask = (bot, seat, obs) => (leg.wantsAction(seat) ? bot.act(obs, leg.rules.gameTimeMs - seat.usedMs) : null);
  while (!leg.isOver()) {
    const obs = leg.beginTurn();
    const [catReply, mouseReply] = await Promise.all([
      ask(catBot, leg.catSeat, obs.cat),
      ask(mouseBot, leg.mouseSeat, obs.mouse),
    ]);
    leg.endTurn(catReply, mouseReply);
    if (onTurn) await onTurn(leg.turn, leg);
  }
  return leg.result();
}

export {
  DEFAULT_RULES, NO_SCENT, runLeg, runLegAsync, Leg, normalizeAction,
  catVisibleKeys, mouseVisibleKeys, scentStrength, smellAround, tunnelDurations,
};
