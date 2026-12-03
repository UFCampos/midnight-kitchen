'use strict';
// Parked-cat loop replay: the opponent model behind v12's targeted fix (docs/EXPERIMENTS.md, section "v12").
//
// Some live cats sit still near a hole's door for hundreds of turns. Against them v11's mouse tunnelled back and
// forth between two holes, paying the hiding tax all the way: from the far hole the cat is out of earshot, so the
// near hole looks the cheapest again. This script restarts such a live leg at the turn the loop began (the first
// cost-based tunnel our mouse decided with the cat in sight): our mouse in that hole, the live cheese, and a cat
// parked on the tile the live cat held the most, turning on the spot to look around. Bot A and bot B play the rest
// of the leg as the mouse with the same seeds, and the script prints B - A. The model reproduces a live leg when
// A = v11 loops again there (most of the replay hidden), as it did live.
//
// v13 added a second cat model, `--cat guard` (see guardCat): cats that guard a spot near the cheese and rush the
// door of the hole our mouse shows up in, then walk back to their spot. They are never seen twice on the same tile,
// so v12's parked-cat memory does not arm, and v12 loops between two holes against them (benser22, Mikecostello407).
//
// v14 added `--cat doorguard` (see doorGuardCat): cats that hold the door of the hole our mouse heads for, or the
// way to it, dodging beside it for hundreds of turns (v13: 0-0 legs against Agustin-Meowtel, Imanol-Meowtel,
// Timothy...). That mode restarts a leg at its first stand-off (see standoffStart) instead of at a tunnel.
//
// usage: node scripts/loop-replay.js [--a sim/bots/v11.js] [--b src/bot.js] [--seeds 16] [--logs replays/auto]
//                                     [--legs <house>-<cat player>,...] [--cat parked|guard|doorguard]
//   --legs  live legs where we were the mouse, as the start of their file name (house id and cat player);
//           default: the three legs the parked model reproduces (MorningstarDev, BSantiagoBurke, lucianoagomez)
//   --cat   the cat model: parked (default, v12), guard (v13) or doorguard (v14)
// Points are mouse points minus cat points over the replayed turns; hidden = turns in a hole or a tunnel.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadLiveLeg } = require('./replay-stats.js');
const { paramsFor } = require('./live-vs-sim.js');
const { loadBot } = require('../sim/loadBot.js');
const { runLeg } = require('../sim/engine.mjs');

const REPO = path.join(__dirname, '..');
const DEFAULT_LEGS = 'd6a4c97a57fa-MorningstarDev,0f4199eb4675-BSantiagoBurke,d6fc72348bdc-lucianoagomez';
// Our mouse's debug text when it tunnels because another hole costs less (src/bot.js, mouse logic).
const COST_TUNNEL = /^tunnel to hole \d+ \(~\d+ turns\): cost/;
const STEPS = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const LOOKS = ['N', 'E', 'S', 'W'];

// ------------------------------------------------------------------ the model

/**
 * The cat model: walks to `tile` by a shortest path, then stays there for good, turning a quarter each turn to
 * look around (so a mouse that peeks out of the nearby door keeps seeing it, and keeps being seen).
 */
function parkedCat([parkX, parkY]) {
  return function createBot(setup) {
    const { width, height, rows } = setup.map;
    // Floor and tables are walkable (sim/grid.mjs); walls and holes are not.
    const walkable = (x, y) => x >= 0 && y >= 0 && x < width && y < height && (rows[y][x] === '.' || rows[y][x] === 'T');
    // Steps to the parking tile from every tile, breadth-first from it.
    const steps = new Map([[`${parkX},${parkY}`, 0]]);
    const queue = [[parkX, parkY]];
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i];
      for (const [dx, dy] of Object.values(STEPS)) {
        const key = `${x + dx},${y + dy}`;
        if (walkable(x + dx, y + dy) && !steps.has(key)) {
          steps.set(key, steps.get(`${x},${y}`) + 1);
          queue.push([x + dx, y + dy]);
        }
      }
    }
    let turnsParked = 0;
    return function act(obs) {
      const here = steps.get(`${obs.you.x},${obs.you.y}`);
      if (here === 0) return { move: 'STAY', look: LOOKS[turnsParked++ % LOOKS.length] };
      for (const [move, [dx, dy]] of Object.entries(STEPS)) {
        if (steps.get(`${obs.you.x + dx},${obs.you.y + dy}`) === here - 1) return { move };
      }
      return { move: 'STAY' };
    };
  };
}

/** Steps from every walkable tile to (x, y), breadth-first (floor and tables only, like the cat). */
function stepsTo(map, [toX, toY]) {
  const { width, height, rows } = map;
  const walkable = (x, y) => x >= 0 && y >= 0 && x < width && y < height && (rows[y][x] === '.' || rows[y][x] === 'T');
  const steps = new Map([[`${toX},${toY}`, 0]]);
  const queue = [[toX, toY]];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of Object.values(STEPS)) {
      const key = `${x + dx},${y + dy}`;
      if (walkable(x + dx, y + dy) && !steps.has(key)) {
        steps.set(key, steps.get(`${x},${y}`) + 1);
        queue.push([x + dx, y + dy]);
      }
    }
  }
  return steps;
}

// How long the guard cat waits where it last saw the mouse before walking back to its post. Live v12: benser22's
// cat went back to its post 10-13 turns after our mouse vanished into a hole, Mikecostello407's after 12-16.
const GUARD_WAIT_TURNS = 12;

/**
 * The guard cat model (v13), for the cats behind v12's worst tunnel loops (benser22, Mikecostello407): it holds
 * a post near the cheese, turning on the spot to look around; when it sees the mouse it rushes at it (sprinting
 * when the next two steps go straight); when the mouse vanishes it waits on the tile where it last saw it, then
 * walks back to its post. From a far hole the mouse cannot hear it, and v12 tunnels back to the door it was
 * rushed at.
 */
/** One step (or a straight sprint) down a distance map (see stepsTo), or null when already there. */
function stepDown(steps, you, canSprint) {
  const here = steps.get(`${you.x},${you.y}`);
  if (!(here > 0)) return null;
  for (const [move, [dx, dy]] of Object.entries(STEPS)) {
    if (steps.get(`${you.x + dx},${you.y + dy}`) !== here - 1) continue;
    const straight = steps.get(`${you.x + 2 * dx},${you.y + 2 * dy}`) === here - 2;
    return { move, sprint: canSprint && straight };
  }
  return null;
}

function guardCat(post) {
  return function createBot(setup) {
    const toPost = stepsTo(setup.map, post);
    let lastSeen = null; // { x, y, turn }
    let turnsLooking = 0;
    return function act(obs) {
      if (obs.mouse) lastSeen = { x: obs.mouse.x, y: obs.mouse.y, turn: obs.turn };
      const chasing = lastSeen && obs.turn - lastSeen.turn <= GUARD_WAIT_TURNS;
      // Rush: sprint at a mouse in sight; walk to where it vanished (a sprint there would only waste stamina).
      const step = chasing
        ? stepDown(stepsTo(setup.map, [lastSeen.x, lastSeen.y]), obs.you, !!obs.mouse && obs.you.stamina > 0)
        : stepDown(toPost, obs.you, false);
      return step || { move: 'STAY', look: LOOKS[turnsLooking++ % LOOKS.length] };
    };
  };
}

/** The tile the live cat held the most away from the doors (2+ steps from every entrance): its guard post. */
function guardPost(leg) {
  const nearDoor = (x, y) => leg.map.holes.some((h) => Math.abs(h.entrance.x - x) + Math.abs(h.entrance.y - y) <= 2);
  const turnsOn = new Map();
  for (const t of leg.turns) {
    if (nearDoor(t.cat.x, t.cat.y)) continue;
    const key = `${t.cat.x},${t.cat.y}`;
    turnsOn.set(key, (turnsOn.get(key) || 0) + 1);
  }
  if (turnsOn.size === 0) return mostHeldTile(leg);
  const [key] = [...turnsOn].sort((a, b) => b[1] - a[1])[0];
  return key.split(',').map(Number);
}

// The door guard goes after a mouse this close (cat steps), like Timothy's cat (timothy-like.js), but never ends a
// turn more than DOOR_LEASH steps from the door it holds (live: Agustin-Meowtel's cat cycled through 7,1 -> 9,1 ->
// 8,1 -> 7,1 around the door 7,1 for 370 turns; Timothy's between the door 18,1 and 18,2).
const SHADOW_STEPS = 3;
const DOOR_LEASH = 2;
// A stand-off: our mouse dodging a cat in sight on its way to a hole, without getting 2+ tiles away, this long.
const STANDOFF_TURNS = 20;
const DODGING = /hiding in hole \d+ \(unsafe\)|dodging the cat/;

/**
 * The door guard cat model (v14), for the cats behind v13's stand-offs (Agustin-Meowtel, Imanol-Meowtel, Timothy,
 * Gon159x, LordPock, MaxiLevy: 0-0 legs where our mouse dodged beside them for 350+ turns). It holds the tile the
 * live cat held most during the stand-off (by the door of the hole our mouse wanted, or on the way to it: Imanol's
 * sat 6 steps from that door, across the corridor to it), looking around. It goes after a mouse it sees within
 * SHADOW_STEPS, ending each turn as close to it as it can without leaving the door's leash (DOOR_LEASH; a post
 * outside the leash means it stays put), and walks back to its post otherwise.
 */
function doorGuardCat(post, door) {
  return function createBot(setup) {
    const toPost = stepsTo(setup.map, post);
    const toDoor = stepsTo(setup.map, door);
    let turnsLooking = 0;
    return function act(obs) {
      const { x, y, stamina } = obs.you;
      if (obs.mouse) {
        const toMouse = stepsTo(setup.map, [obs.mouse.x, obs.mouse.y]);
        if (toMouse.get(`${x},${y}`) <= SHADOW_STEPS) {
          // The move (stay, step, straight sprint) that ends closest to the mouse while staying on the door's leash.
          let best = { move: 'STAY', dist: toMouse.get(`${x},${y}`) };
          for (const [move, [dx, dy]] of Object.entries(STEPS)) {
            for (const k of stamina > 0 ? [1, 2] : [1]) {
              const end = `${x + k * dx},${y + k * dy}`;
              if (!(toDoor.get(end) <= DOOR_LEASH) || (k === 2 && toDoor.get(`${x + dx},${y + dy}`) === undefined)) continue;
              if (toMouse.get(end) < best.dist) best = { move, sprint: k === 2, dist: toMouse.get(end) };
            }
          }
          return best.sprint ? { move: best.move, sprint: true } : { move: best.move };
        }
      }
      return stepDown(toPost, obs.you, false) || { move: 'STAY', look: LOOKS[turnsLooking++ % LOOKS.length] };
    };
  };
}

/**
 * Where the first stand-off of a leg began: { state, post }, the turn record before it and the tile the live cat
 * held most during it (null if there was none). A stand-off is STANDOFF_TURNS turns of our mouse dodging a cat in
 * sight on its way to a hole (our debug text) without getting 3+ tiles from where it started.
 */
function standoffStart(leg) {
  let from = -1;
  for (let i = 1; i < leg.turns.length; i++) {
    const before = leg.turns[i - 1];
    const now = leg.turns[i];
    const debug = (now.debug && now.debug.mouse) || '';
    const dodging = DODGING.test(debug) && debug.includes('cat seen') && !before.mouse.tunnel;
    const anchor = from >= 0 ? leg.turns[from].mouse : before.mouse;
    if (!dodging || Math.abs(now.mouse.x - anchor.x) + Math.abs(now.mouse.y - anchor.y) > 2) {
      from = -1;
      continue;
    }
    if (from < 0) from = i - 1;
    if (i - from >= STANDOFF_TURNS) {
      const turnsOn = new Map();
      for (const t of leg.turns.slice(from, from + 50)) turnsOn.set(`${t.cat.x},${t.cat.y}`, (turnsOn.get(`${t.cat.x},${t.cat.y}`) || 0) + 1);
      const post = [...turnsOn].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
      return { state: leg.turns[from], post, door: wantedDoor(leg, from, i, post) };
    }
  }
  return null;
}

/** The door of the hole our mouse was heading for in turns from..to (the one our debug names most), as [x, y]. */
function wantedDoor(leg, from, to, post) {
  const named = new Map();
  for (const t of leg.turns.slice(from + 1, to + 1)) {
    const m = ((t.debug && t.debug.mouse) || '').match(/hiding in hole (d+)/);
    if (m) named.set(m[1], (named.get(m[1]) || 0) + 1);
  }
  const nearest = () => leg.map.holes.reduce((a, h) => (Math.abs(h.entrance.x - post[0]) + Math.abs(h.entrance.y - post[1])
    < Math.abs(a.entrance.x - post[0]) + Math.abs(a.entrance.y - post[1]) ? h : a));
  const hole = named.size ? leg.map.holes[Number([...named].sort((p, q) => q[1] - p[1])[0][0])] : nearest();
  return [hole.entrance.x, hole.entrance.y];
}

/** The turn record where the loop began: the first cost-based tunnel our mouse decided with the cat in sight. */
function loopStart(leg) {
  return leg.turns.find((t) => {
    const debug = (t.debug && t.debug.mouse) || '';
    return COST_TUNNEL.test(debug) && debug.includes('cat seen');
  });
}

/** The tile the live cat stood on for the most turns: where it parked. */
function mostHeldTile(leg) {
  const turnsOn = new Map();
  for (const t of leg.turns) {
    const key = `${t.cat.x},${t.cat.y}`;
    turnsOn.set(key, (turnsOn.get(key) || 0) + 1);
  }
  const [key] = [...turnsOn].sort((a, b) => b[1] - a[1])[0];
  return key.split(',').map(Number);
}

/**
 * The cat model for a leg: `parked` (v12) starts on the live cat's most-held tile and stays there; `guard` (v13)
 * starts where the live cat stood at the loop start and guards the post it held most away from the doors.
 */
function catModel(kind, leg, start) {
  if (kind === 'guard') {
    const post = guardPost(leg);
    return { tile: post, from: [start.cat.x, start.cat.y], create: guardCat(post), describe: `guard cat posted on ${post.join(',')}` };
  }
  if (kind !== 'parked') throw new Error(`--cat must be parked, guard or doorguard, got "${kind}"`);
  const park = mostHeldTile(leg);
  return { tile: park, from: park, create: parkedCat(park), describe: `cat parked on ${park.join(',')}` };
}

/**
 * Where a leg's replay starts and the cat model to play it: `doorguard` (v14) at the first stand-off, the others at
 * the first cost-based tunnel with the cat in sight.
 */
function setUp(kind, leg) {
  if (kind === 'doorguard') {
    const standoff = standoffStart(leg);
    if (!standoff) throw new Error(`${leg.file}: no stand-off of ${STANDOFF_TURNS}+ turns`);
    const { state, post, door } = standoff;
    const model = { tile: post, from: [state.cat.x, state.cat.y], create: doorGuardCat(post, door), describe: `door guard posted on ${post.join(',')} by the door ${door.join(',')}` };
    return { start: state, model };
  }
  const start = loopStart(leg);
  if (!start) throw new Error(`${leg.file}: our mouse never tunnelled on cost with the cat in sight`);
  return { start, model: catModel(kind, leg, start) };
}

/** Plays the rest of the leg from `start` with `mouseFile` as the mouse against the model cat. */
function replay(leg, start, model, mouseFile, seed) {
  // The mouse starts in the hole it was in, or on its live tile (a stand-off happens outside the holes).
  const hole = leg.map.holes.find((h) => h.x === start.mouse.x && h.y === start.mouse.y);
  const result = runLeg({
    map: leg.map,
    params: paramsFor(leg, seed),
    rules: { ...leg.rules, maxTurns: leg.rules.maxTurns - start.turn },
    seed,
    start: { cat: { x: model.from[0], y: model.from[1], facing: 'S' }, mouse: hole ? { x: hole.x, y: hole.y } : { x: start.mouse.x, y: start.mouse.y }, cheese: start.cheese },
    catCreate: model.create,
    mouseCreate: loadBot(mouseFile, { seed, hardTimeout: false }),
  });
  return {
    points: result.score.mouse - result.score.cat,
    hidden: result.turns.filter((t) => t.mouse.inHole !== null || t.mouse.tunneling).length,
  };
}

// ------------------------------------------------------------------ CLI

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function ci95(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return 1.96 * Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length);
}
const signed = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
const withCi = (xs) => `${signed(mean(xs))} ±${ci95(xs).toFixed(2)}`;
const summary = (runs) => `${signed(mean(runs.map((r) => r.points)))} (${mean(runs.map((r) => r.hidden)).toFixed(0)} hidden)`;

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      a: { type: 'string', default: 'sim/bots/v11.js' },
      b: { type: 'string', default: 'src/bot.js' },
      seeds: { type: 'string', default: '16' },
      logs: { type: 'string', default: 'replays/auto' },
      legs: { type: 'string', default: DEFAULT_LEGS },
      cat: { type: 'string', default: 'parked' },
    },
  });
  const seeds = Number(values.seeds);
  if (!Number.isInteger(seeds) || seeds < 2) throw new Error(`--seeds must be an integer >= 2, got "${values.seeds}"`);
  const dir = path.resolve(REPO, values.logs);
  const files = fs.readdirSync(dir);
  const [botA, botB] = [path.resolve(values.a), path.resolve(values.b)];

  console.log(`Loop replay (${values.cat} cat), ${seeds} seeds a leg. A = ${values.a}, B = ${values.b}`);
  console.log('Mouse points minus cat points over the replayed turns (mean hidden turns):');
  const allDiffs = [];
  for (const prefix of values.legs.split(',')) {
    const file = files.find((f) => f.startsWith(`${prefix}-vs-`) && f.endsWith('.jsonl'));
    if (!file) throw new Error(`no live leg ${prefix}-vs-*.jsonl in ${values.logs}`);
    const leg = loadLiveLeg(dir, file);
    if (leg.us !== 'mouse') throw new Error(`${file}: we were the ${leg.us}; the replay needs a leg we played as the mouse`);
    const { start, model } = setUp(values.cat, leg);

    const runsA = [];
    const runsB = [];
    for (let seed = 1; seed <= seeds; seed++) {
      runsA.push(replay(leg, start, model, botA, seed));
      runsB.push(replay(leg, start, model, botB, seed));
    }
    const diffs = runsB.map((r, i) => r.points - runsA[i].points);
    allDiffs.push(...diffs);
    const live = leg.result;
    console.log(`  ${leg.opponent} (${file}): from turn ${start.turn}, ${model.describe}`);
    console.log(`    live ${live.score.mouse}-${live.score.cat} (${live.stats.hiddenTurns} hidden in the whole leg) | `
      + `A ${summary(runsA)} | B ${summary(runsB)} | B - A ${withCi(diffs)}`);
  }
  console.log(`All legs: B - A ${withCi(allDiffs)} over ${allDiffs.length} games`);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`loop-replay: ${err.message}`);
    process.exitCode = 1;
  }
}

module.exports = { parkedCat, guardCat, doorGuardCat, loopStart, standoffStart, mostHeldTile, guardPost };
