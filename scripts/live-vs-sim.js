'use strict';
// Validate rival models on the real houses: every live leg against a modelled opponent is played
// again in the simulator, on the same map, from the same start (cat, mouse, cheese), with the same
// public numbers (vision ranges, cat stamina), by the version of our bot that played it live
// (replays/versions.json) against the model. If the model is faithful, the simulated legs look like
// the live ones (points, deliveries, catches, hidden turns).
//
// usage: node scripts/live-vs-sim.js [--models Agustin=agustin-like,Timothy=timothy-like,...]
//                                     [--seeds N] [--bot vN|file] [--json file]
//   --models  live opponent name prefix = rival bot in sim/bots (both of its roles are used)
//   --bot     play this bot instead of the version that played live (to compare versions)

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadLiveLegs } = require('./replay-stats.js');
const { loadBot } = require('../sim/loadBot.js');
const { runLeg } = require('../sim/engine.mjs');
const { sampleParams } = require('../sim/params.mjs');
const { createRng, hashSeed } = require('../sim/rng.mjs');

const REPO = path.join(__dirname, '..');
const DEFAULT_MODELS = 'Agustin=agustin-like,Imanol=agustin-like,Bruno=agustin-like,Timothy=timothy-like,APaggi=apaggi-like';

/** Hidden parameters for a real house: the measured ranges, with the numbers the log does tell. */
function paramsFor(leg, seed) {
  const params = sampleParams(createRng(hashSeed('live-params', leg.house, seed)), leg.kind);
  params.catViewRange = leg.rules.catVisionRange;
  params.mouseViewRange = leg.rules.mouseVisionRange;
  params.staminaMax = leg.rules.catStaminaMax;
  params.sprintCost = Math.round(params.staminaMax / 5);
  params.cheeseCount = leg.turns[0].cheese.length;
  return params;
}

/** Our points, theirs, and the mouse's numbers for one leg (live or simulated), from our side. */
function outcome(us, score, stats, hidden) {
  return {
    our: us === 'cat' ? score.cat : score.mouse,
    their: us === 'cat' ? score.mouse : score.cat,
    deliveries: stats.deliveries ?? stats.delivered,
    catches: stats.catches,
    hidden,
  };
}

// Time limits for simulate(): far above anything a bot needs, so that the real clock never decides a turn.
const NO_WALL_CLOCK = { botTimeMs: 60000, gameTimeMs: 6000000, initTimeMs: 60000 };

function simulate(leg, ourFile, rivalFile, seed) {
  const s = leg.turns[0];
  // Same decisions whatever the machine is doing, so that paired comparisons only measure the bots (v14: our bot
  // against an identical copy of itself did not come out even). The bots read a deterministic clock (some budget
  // their own time), and the engine's wall-clock limits are lifted: a call slowed by a busy machine would be played
  // as STAY. Speed is what `npm run check` and the arena measure.
  const ourCreate = loadBot(ourFile, { seed: hashSeed(seed, 'us'), hardTimeout: false, fixedClock: true });
  const rivalCreate = loadBot(rivalFile, { seed: hashSeed(seed, 'rival'), hardTimeout: false, fixedClock: true });
  const r = runLeg({
    map: leg.map,
    params: paramsFor(leg, seed),
    rules: { ...leg.rules, ...NO_WALL_CLOCK },
    seed: hashSeed('live-leg', leg.house, seed),
    start: { cat: { x: s.cat.x, y: s.cat.y, facing: s.cat.facing }, mouse: { x: s.mouse.x, y: s.mouse.y }, cheese: s.cheese },
    catCreate: leg.us === 'cat' ? ourCreate : rivalCreate,
    mouseCreate: leg.us === 'cat' ? rivalCreate : ourCreate,
  });
  const hidden = r.turns.filter((t) => t.mouse.inHole !== null || t.mouse.tunneling).length;
  return outcome(leg.us, r.score, r.stats, hidden);
}

const mean = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      models: { type: 'string', default: DEFAULT_MODELS },
      seeds: { type: 'string', default: '4' },
      bot: { type: 'string' },
      json: { type: 'string' },
    },
  });
  const models = values.models.split(',').map((m) => m.split('='));
  const versions = JSON.parse(fs.readFileSync(path.join(REPO, 'replays/versions.json'), 'utf8'));
  const legs = loadLiveLegs([path.join(REPO, 'replays/live'), path.join(REPO, 'replays/live-v3')]);
  const groups = new Map(); // "Agustin mouse" -> { live: [], sim: [] }
  for (const leg of legs) {
    const model = models.find(([prefix]) => leg.opponent.startsWith(prefix));
    if (!model) continue;
    const version = values.bot || versions[leg.house];
    const ourFile = version.endsWith('.js') ? path.resolve(version) : path.join(REPO, 'sim/bots', `${version}.js`);
    const rivalFile = path.join(REPO, 'sim/bots', `${model[1]}.js`);
    const g = groups.get(`${model[0]} vs our ${leg.us}`) || { live: [], sim: [] };
    const hidden = leg.turns.slice(1).filter((t) => t.mouse.tunnel || leg.map.rows[t.mouse.y][t.mouse.x] === 'H').length;
    g.live.push(outcome(leg.us, leg.result.score, leg.result.stats, hidden));
    for (let seed = 1; seed <= Number(values.seeds); seed++) g.sim.push(simulate(leg, ourFile, rivalFile, seed));
    groups.set(`${model[0]} vs our ${leg.us}`, g);
  }
  const fmt = (xs) => `${mean(xs, (x) => x.our).toFixed(1)}-${mean(xs, (x) => x.their).toFixed(1)}  deliv ${mean(xs, (x) => x.deliveries).toFixed(1)}  caught ${mean(xs, (x) => x.catches).toFixed(1)}  hidden ${mean(xs, (x) => x.hidden).toFixed(0)}`;
  console.log('group (live legs)                 | live: us-them, mouse numbers            | sim (same houses)');
  const out = {};
  for (const [k, g] of [...groups].sort()) {
    console.log(`${(k + ` (${g.live.length})`).padEnd(33)} | ${fmt(g.live).padEnd(48)} | ${fmt(g.sim)}`);
    out[k] = { live: g.live, sim: g.sim };
  }
  if (values.json) fs.writeFileSync(values.json, JSON.stringify(out));
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { paramsFor, simulate };
