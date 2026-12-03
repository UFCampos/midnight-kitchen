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
// usage: node scripts/loop-replay.js [--a sim/bots/v11.js] [--b src/bot.js] [--seeds 16] [--logs replays/auto]
//                                     [--legs <house>-<cat player>,...]
//   --legs  live legs where we were the mouse, as the start of their file name (house id and cat player);
//           default: the three legs the model reproduces (MorningstarDev, BSantiagoBurke, lucianoagomez)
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

/** Plays the rest of the leg from `start` with `mouseFile` as the mouse against the parked cat. */
function replay(leg, start, park, mouseFile, seed) {
  const hole = leg.map.holes.find((h) => h.x === start.mouse.x && h.y === start.mouse.y) || leg.map.holes[0];
  const result = runLeg({
    map: leg.map,
    params: paramsFor(leg, seed),
    rules: { ...leg.rules, maxTurns: leg.rules.maxTurns - start.turn },
    seed,
    start: { cat: { x: park[0], y: park[1], facing: 'S' }, mouse: { x: hole.x, y: hole.y }, cheese: start.cheese },
    catCreate: parkedCat(park),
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
    },
  });
  const seeds = Number(values.seeds);
  if (!Number.isInteger(seeds) || seeds < 2) throw new Error(`--seeds must be an integer >= 2, got "${values.seeds}"`);
  const dir = path.resolve(REPO, values.logs);
  const files = fs.readdirSync(dir);
  const [botA, botB] = [path.resolve(values.a), path.resolve(values.b)];

  console.log(`Parked-cat loop replay, ${seeds} seeds a leg. A = ${values.a}, B = ${values.b}`);
  console.log('Mouse points minus cat points over the replayed turns (mean hidden turns):');
  const allDiffs = [];
  for (const prefix of values.legs.split(',')) {
    const file = files.find((f) => f.startsWith(`${prefix}-vs-`) && f.endsWith('.jsonl'));
    if (!file) throw new Error(`no live leg ${prefix}-vs-*.jsonl in ${values.logs}`);
    const leg = loadLiveLeg(dir, file);
    if (leg.us !== 'mouse') throw new Error(`${file}: we were the ${leg.us}; the replay needs a leg we played as the mouse`);
    const start = loopStart(leg);
    if (!start) throw new Error(`${file}: our mouse never tunnelled on cost with the cat in sight`);
    const park = mostHeldTile(leg);

    const runsA = [];
    const runsB = [];
    for (let seed = 1; seed <= seeds; seed++) {
      runsA.push(replay(leg, start, park, botA, seed));
      runsB.push(replay(leg, start, park, botB, seed));
    }
    const diffs = runsB.map((r, i) => r.points - runsA[i].points);
    allDiffs.push(...diffs);
    const live = leg.result;
    console.log(`  ${leg.opponent} (${file}): from turn ${start.turn}, cat parked on ${park.join(',')}`);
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

module.exports = { parkedCat, loopStart, mostHeldTile };
