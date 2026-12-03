'use strict';
// Paired real-house evaluation: is bot B better than bot A against the players we actually meet?
// Every live leg in the log folder is played again in the simulator, on the same house, from the
// same start (cat, mouse, cheese) and with the same public numbers, once with A and once with B in
// our seat, against the model of that opponent: a mouse model for the legs we played as the cat, a
// cat model for the legs we played as the mouse. Same seeds for A and B, so the comparison is paired.
// Deterministic (v14): the bots read a fixed clock and no wall-clock limit applies (simulate() in
// live-vs-sim.js), so a busy machine cannot change a game and two identical bots compare exactly even.
//
// usage: node scripts/paired-eval.js --a sim/bots/v4.js [--b src/bot.js] [--logs replays/auto]
//          [--seeds N] [--role cat|mouse] [--mice Name=bot,...] [--cats Name=bot,...] [--by-opponent] [--json file]
//   --role           only the legs we played in this role (default: both)
//   --by-opponent    for each role, every opponent (and all of them): live vs sim A, catches, deliveries, hidden turns
//   --version N      only the legs of site version N (from index.json in the log folder; v5 = 6)
//   --opponents a,b  only the legs against players whose name starts with one of these
//   --mice / --cats  live player name prefix = rival bot in sim/bots whose mouse / cat half models it;
//                    players without one get the first entry named "*" (default: agustin-like).
//   --b              omit it to only check the model: sim A next to the live result of each leg.
// Output per role and per match (cat leg + mouse leg): live, sim A, sim B, and B - A with a 95% interval.

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadLiveLegs } = require('./replay-stats.js');
const { simulate } = require('./live-vs-sim.js');

const REPO = path.join(__dirname, '..');
const DEFAULT_MICE = '*=agustin-like';
const DEFAULT_CATS = 'Agustin=agustin-like,Imanol=agustin-like,Bruno=agustin-like,Timothy=timothy-like,APaggi=apaggi-like,*=agustin-like';

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
function ci95(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return 1.96 * Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length);
}
const fmt = (xs) => (xs.length ? `${mean(xs) >= 0 ? '+' : ''}${mean(xs).toFixed(2)} ±${ci95(xs).toFixed(2)}` : '-');

/** "Name=bot,..." -> [[prefix, absolute bot path]] ("*" matches everyone, put it last). */
function parseModels(text) {
  return text.split(',').map((pair) => {
    const [prefix, bot] = pair.split('=');
    return [prefix, bot.endsWith('.js') ? path.resolve(bot) : path.join(REPO, 'sim/bots', `${bot}.js`)];
  });
}
const modelFor = (models, opponent) => (models.find(([p]) => p !== '*' && opponent.startsWith(p)) || models.find(([p]) => p === '*'))[1];
const botPath = (b) => (b.endsWith('.js') ? path.resolve(b) : path.join(REPO, 'sim/bots', `${b}.js`));

/** Plays every leg with A (and B) and returns one row per leg. */
function evaluate({ legs, a, b, mice, cats, seeds }) {
  const rows = [];
  for (const leg of legs) {
    const rival = leg.us === 'cat' ? modelFor(mice, leg.opponent) : modelFor(cats, leg.opponent);
    const row = { leg, live: leg.result.score.cat - leg.result.score.mouse, simA: [], simB: [], statsA: [], statsB: [] };
    if (leg.us === 'mouse') row.live = -row.live;
    for (let seed = 1; seed <= seeds; seed++) {
      const ra = simulate(leg, a, rival, seed);
      row.simA.push(ra.our - ra.their);
      row.statsA.push(ra);
      if (b) {
        const rb = simulate(leg, b, rival, seed);
        row.simB.push(rb.our - rb.their);
        row.statsB.push(rb);
      }
    }
    rows.push(row);
  }
  return rows;
}

/** Live and simulated numbers of a group of legs, from our side. */
function summarize(rows, hasB) {
  const perLeg = (r, key) => mean(r[key]);
  const live = rows.map((r) => r.live);
  const simA = rows.map((r) => perLeg(r, 'simA'));
  const simB = hasB ? rows.map((r) => perLeg(r, 'simB')) : [];
  const paired = hasB ? rows.map((r) => perLeg(r, 'simB') - perLeg(r, 'simA')) : [];
  const stat = (key, f) => mean(rows.map((r) => mean(r[key].map(f))));
  return { n: rows.length, live, simA, simB, paired, stat };
}

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      a: { type: 'string', default: 'v4' },
      b: { type: 'string' },
      logs: { type: 'string', default: 'replays/auto' },
      seeds: { type: 'string', default: '3' },
      mice: { type: 'string', default: DEFAULT_MICE },
      cats: { type: 'string', default: DEFAULT_CATS },
      role: { type: 'string' },
      version: { type: 'string' },
      opponents: { type: 'string' },
      'by-opponent': { type: 'boolean', default: false },
      json: { type: 'string' },
    },
  });
  const dirs = values.logs.split(',').map((d) => path.resolve(REPO, d));
  // Site version of each leg, from the index the replay download writes next to the logs.
  const versionOf = new Map();
  for (const dir of dirs) {
    const index = path.join(dir, 'index.json');
    if (fs.existsSync(index)) for (const e of JSON.parse(fs.readFileSync(index, 'utf8'))) versionOf.set(e.file, e.version);
  }
  const prefixes = values.opponents ? values.opponents.split(',') : null;
  const legs = loadLiveLegs(dirs)
    .filter((l) => !values.role || l.us === values.role)
    .filter((l) => !values.version || versionOf.get(l.file) === Number(values.version))
    .filter((l) => !prefixes || prefixes.some((p) => l.opponent.startsWith(p)));
  const a = botPath(values.a);
  const b = values.b ? botPath(values.b) : null;
  const rows = evaluate({ legs, a, b, mice: parseModels(values.mice), cats: parseModels(values.cats), seeds: Number(values.seeds) });

  const nameA = path.basename(a, '.js');
  const nameB = b ? path.basename(b, '.js') : '';
  console.log(`${legs.length} live legs from ${values.logs}, ${values.seeds} seeds each; points per leg, ours - theirs`);
  console.log(`${'group'.padEnd(26)} | legs | live           | sim ${nameA.padEnd(12)} | ${b ? `sim ${nameB.padEnd(12)} | ${nameB} - ${nameA} (paired)` : ''}`);
  const line = (label, group) => {
    const s = summarize(group, !!b);
    console.log(`${label.padEnd(26)} | ${String(s.n).padStart(4)} | ${fmt(s.live).padEnd(14)} | ${fmt(s.simA).padEnd(16)} | ${b ? `${fmt(s.simB).padEnd(16)} | ${fmt(s.paired)}` : ''}`);
  };
  for (const role of ['cat', 'mouse']) line(`our ${role} legs`, rows.filter((r) => r.leg.us === role));
  // A match is one cat leg + one mouse leg on the same house: pair them up by house.
  const byHouse = new Map();
  for (const r of rows) byHouse.set(r.leg.house, (byHouse.get(r.leg.house) || []).concat(r));
  const matches = [...byHouse.values()].filter((g) => g.length === 2).map((g) => ({
    live: g[0].live + g[1].live,
    simA: g[0].simA.map((x, i) => x + g[1].simA[i]),
    simB: b ? g[0].simB.map((x, i) => x + g[1].simB[i]) : [],
  }));
  line('whole matches (cat+mouse)', matches);

  for (const role of values['by-opponent'] ? ['cat', 'mouse'] : []) {
    const legsOf = rows.filter((x) => x.leg.us === role);
    if (legsOf.length === 0) continue;
    console.log(`\nour ${role} legs by opponent: live | sim A  (catches, deliveries, hidden turns)`);
    const byOpp = new Map();
    for (const r of legsOf) byOpp.set(r.leg.opponent, (byOpp.get(r.leg.opponent) || []).concat(r));
    const groups = [...byOpp].sort((x, y) => mean(x[1].map((r) => r.live)) - mean(y[1].map((r) => r.live)));
    for (const [opp, group] of [['(all)', legsOf], ...groups]) {
      const s = summarize(group, !!b);
      const liveC = mean(group.map((r) => r.leg.result.stats.catches));
      const liveD = mean(group.map((r) => r.leg.result.stats.delivered));
      const liveH = mean(group.map((r) => r.leg.result.stats.hiddenTurns));
      console.log(`  ${opp.padEnd(24)} ${String(group.length).padStart(2)} legs | live ${mean(s.live).toFixed(1).padStart(6)} (c ${liveC.toFixed(1)} d ${liveD.toFixed(1)} h ${liveH.toFixed(0)}) | sim ${mean(s.simA).toFixed(1).padStart(6)} (c ${s.stat('statsA', (x) => x.catches).toFixed(1)} d ${s.stat('statsA', (x) => x.deliveries).toFixed(1)} h ${s.stat('statsA', (x) => x.hidden).toFixed(0)})${b ? ` | B ${mean(s.simB).toFixed(1).padStart(6)} (c ${s.stat('statsB', (x) => x.catches).toFixed(1)} d ${s.stat('statsB', (x) => x.deliveries).toFixed(1)} h ${s.stat('statsB', (x) => x.hidden).toFixed(0)})` : ''}`);
    }
  }
  if (values.json) {
    fs.writeFileSync(values.json, JSON.stringify(rows.map((r) => ({ file: r.leg.file, us: r.leg.us, opponent: r.leg.opponent, live: r.live, simA: r.simA, simB: r.simB }))));
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { evaluate, parseModels };
