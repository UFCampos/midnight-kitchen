'use strict';
// Does the simulator rank our versions the way the live games did? Live, v2's mouse did better than
// v3's, but each version met different houses and opponents. To separate "which version" from
// "which games", every live leg our v2 or v3 mouse played is played again in the simulator by BOTH
// versions, on the same house, from the same start, against the model of that opponent (or a
// generic strong cat for players we have no model of).
//
// usage: node scripts/ordering-check.js [--a v2] [--b v3] [--seeds N] [--fallback agustin-like] [--all]
//   --a, --b  versions (v1|v2|v3) or bot files; --all: every live leg our mouse played, whatever the version
//
// Output: mouse points per leg (ours - theirs) in a 2x2 table: houses each version played live
// (rows) x version simulated (columns), with the live result of each row next to it.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadLiveLegs } = require('./replay-stats.js');
const { simulate } = require('./live-vs-sim.js');

const REPO = path.join(__dirname, '..');
const MODELS = [['Agustin', 'agustin-like'], ['Imanol', 'agustin-like'], ['Bruno', 'agustin-like'],
  ['Timothy', 'timothy-like'], ['APaggi', 'apaggi-like']];

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const ci95 = (xs) => {
  const m = mean(xs);
  return 1.96 * Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length);
};

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      a: { type: 'string', default: 'v2' },
      b: { type: 'string', default: 'v3' },
      seeds: { type: 'string', default: '3' },
      fallback: { type: 'string', default: 'agustin-like' },
      all: { type: 'boolean', default: false },
    },
  });
  const versions = JSON.parse(fs.readFileSync(path.join(REPO, 'replays/versions.json'), 'utf8'));
  const legs = loadLiveLegs([path.join(REPO, 'replays/live'), path.join(REPO, 'replays/live-v3')])
    .filter((l) => l.us === 'mouse' && (values.all || [values.a, values.b].includes(versions[l.house])));
  const bot = (v) => (v.endsWith('.js') ? path.resolve(v) : path.join(REPO, 'sim/bots', `${v}.js`));

  const cells = {}; // `${playedBy} ${simulated}` -> [ours - theirs per leg]
  const live = {};
  for (const leg of legs) {
    const playedBy = values.all ? 'all' : versions[leg.house];
    const model = (MODELS.find(([p]) => leg.opponent.startsWith(p)) || [null, values.fallback])[1];
    (live[playedBy] = live[playedBy] || []).push(leg.result.score.mouse - leg.result.score.cat);
    for (const v of [values.a, values.b]) {
      const diffs = [];
      for (let seed = 1; seed <= Number(values.seeds); seed++) {
        const r = simulate(leg, bot(v), path.join(REPO, 'sim/bots', `${model}.js`), seed);
        diffs.push(r.our - r.their);
      }
      (cells[`${playedBy} ${v}`] = cells[`${playedBy} ${v}`] || []).push(mean(diffs));
    }
  }
  const fmt = (xs) => `${mean(xs) >= 0 ? '+' : ''}${mean(xs).toFixed(1)} ±${ci95(xs).toFixed(1)}`;
  console.log(`mouse points per leg (ours - theirs); rows: houses each version played live; ${values.seeds} seeds per leg`);
  const name = (v) => path.basename(v, '.js');
  console.log(`${'houses played by'.padEnd(18)} | legs | live           | sim ${name(values.a).padEnd(10)} | sim ${name(values.b).padEnd(10)} | sim ${name(values.b)} - ${name(values.a)} (paired)`);
  for (const playedBy of values.all ? ['all'] : [values.a, values.b]) {
    const a = cells[`${playedBy} ${values.a}`];
    const b = cells[`${playedBy} ${values.b}`];
    const paired = b.map((x, i) => x - a[i]);
    console.log(`${playedBy.padEnd(18)} | ${String(live[playedBy].length).padStart(4)} | ${fmt(live[playedBy]).padEnd(14)} | ${fmt(a).padEnd(14)} | ${fmt(b).padEnd(14)} | ${fmt(paired)}`);
  }
}

if (require.main === module) main(process.argv.slice(2));
